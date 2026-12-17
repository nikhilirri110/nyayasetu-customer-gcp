// The lawyer workflow's clock, inside the engine loop (no new service):
// mailbox and calendar syncs that are due, queued jobs, briefs whose time has
// come and deadline reminders. Everything is claimed with a lease (a short
// "lease_until" written before the work starts), so a crash or a second engine
// never runs the same thing twice at once, and a dead lease is picked up again.
import { db } from '../pb.js';
import { config } from '../config.js';
import { connectorsConfigured, type Connector } from './connector.js';
import { CAL_EVERY_MS, MAIL_EVERY_MS, syncCalendarFor, syncMail } from './sync.js';
import { runJob, type Job } from './jobs.js';
import { writeBrief } from './brief.js';
import { sendReminders } from './reminders.js';
import { dispatchPush } from './push-dispatch.js';
import { firmRecord, firmLive, flagOn } from './flags.js';
import { nextRun, validTz } from './time.js';
import { engineDeps, expireExports, purgeDue, runExport } from './exit.js';
import { dueCauselist } from './causelist.js';
import { sweepStuckConversations } from '../conversation.js';
import { dueJourney } from './journey.js';
import { dueHearingPushes } from './hearing-update.js';
import { ensureMorningBriefs } from './ns-defaults.js';

const pbTime = (d: Date) => d.toISOString().replace('T', ' ');
const LEASE_MS = 10 * 60_000;
const running = new Set<string>();
const leased = new Map<string, string>(); // connector and job ids this engine holds a lease on
let stopped = false;
let lastReminders = 0;
let busy = false;
let exporting = false;
let lastExits = 0;
let purging = false;
let pushing = false;
let lastStuck = 0;

/** Claim a record: write a lease if nobody holds a live one. Returns false when someone else has it. */
async function claim(collection: string, id: string, extra: Record<string, unknown> = {}): Promise<boolean> {
  const pb = await db();
  const cur = await pb.collection(collection).getOne<any>(id, { fields: 'lease_until' }).catch(() => null);
  if (!cur) return false;
  if (cur.lease_until && Date.parse(String(cur.lease_until).replace(' ', 'T')) > Date.now()) return false;
  await pb.collection(collection).update(id, { lease_until: new Date(Date.now() + LEASE_MS).toISOString(), ...extra });
  return true;
}

async function dueConnectors() {
  if (!connectorsConfigured()) return;
  const pb = await db();
  const now = pbTime(new Date());
  const rows = await pb.collection('connectors').getFullList<Connector>({ filter: `status = "active" && (next_mail_sync <= "${now}" || next_cal_sync <= "${now}") && (lease_until = "" || lease_until < "${now}")`, batch: 200 });
  for (const c of rows) {
    if (running.has(c.id)) continue;
    const firm = await firmRecord(c.firm);
    if (!firmLive(firm)) continue;
    const mail = (c.features || []).includes('mail') && flagOn(firm, 'email_triage') && c.next_mail_sync <= now;
    const cal = ((c.features || []).includes('calendar') || (c.features || []).includes('calendar_write')) && flagOn(firm, 'calendar') && c.next_cal_sync <= now;
    if (!mail && !cal) {
      // Switched off for the firm: look again in an hour.
      const later = new Date(Date.now() + 3600_000).toISOString();
      await pb.collection('connectors').update(c.id, { ...(c.next_mail_sync <= now ? { next_mail_sync: later } : {}), ...(c.next_cal_sync <= now ? { next_cal_sync: later } : {}) }).catch(() => {});
      continue;
    }
    if (!(await claim('connectors', c.id))) continue;
    running.add(c.id);
    leased.set(c.id, 'connectors');
    void (async () => {
      try {
        if (mail) await syncMail(c);
        if (cal) await syncCalendarFor(c);
      } finally {
        running.delete(c.id);
        leased.delete(c.id);
        await pb.collection('connectors').update(c.id, { lease_until: '' }).catch(() => {});
      }
    })();
  }
}

/**
 * One pass over the queue at a time. /kick runs this outside the tick's busy
 * guard, so a second caller while a pass is running only marks "again": the
 * running pass looks once more when it is done (a job queued after its query
 * is not missed) instead of racing it for the same rows.
 */
let jobsPass: Promise<void> | null = null;
let jobsAgain = false;
async function dueJobs(): Promise<void> {
  if (jobsPass) { jobsAgain = true; return jobsPass; }
  jobsPass = (async () => {
    try {
      do { jobsAgain = false; await dueJobsPass(); } while (jobsAgain && !stopped);
    } finally { jobsPass = null; jobsAgain = false; }
  })();
  return jobsPass;
}

async function dueJobsPass() {
  const pb = await db();
  const now = pbTime(new Date());
  const jobs = await pb.collection('lisa_jobs').getFullList<Job & { status: string; lease_until: string }>({ filter: `(status = "queued" && (lease_until = "" || lease_until < "${now}")) || (status = "running" && lease_until < "${now}")`, sort: 'created', batch: 50 });
  for (const j of jobs.slice(0, Math.max(1, config.concurrency))) {
    if (running.has(j.id)) continue;
    if ((j.attempts || 0) >= 3) { await pb.collection('lisa_jobs').update(j.id, { status: 'failed', error: 'Gave up after 3 attempts', lease_until: '' }); continue; }
    // Marked before the awaited claim (a read, then a write): nothing else in this process may start the same job meanwhile.
    running.add(j.id);
    let claimed = false;
    try { claimed = await claim('lisa_jobs', j.id, { status: 'running', attempts: (j.attempts || 0) + 1 }); } finally { if (!claimed) running.delete(j.id); }
    if (!claimed) continue;
    leased.set(j.id, 'lisa_jobs');
    void runJob({ ...j, attempts: (j.attempts || 0) + 1 }).finally(() => { running.delete(j.id); leased.delete(j.id); });
  }
}

async function dueSchedules() {
  const pb = await db();
  const now = new Date();
  const rows = await pb.collection('schedules').getFullList<any>({ filter: `enabled = true && (kind = "brief_morning" || kind = "brief_evening") && next_run != "" && next_run <= "${pbTime(now)}" && (lease_until = "" || lease_until < "${pbTime(now)}")`, batch: 200 });
  for (const s of rows) {
    if (running.has(s.id)) continue;
    const firm = await firmRecord(s.firm);
    const tz = validTz(s.tz);
    const next = nextRun(s.at || (s.kind === 'brief_evening' ? '19:00' : '07:30'), tz, s.weekdays, now).toISOString();
    if (!firmLive(firm) || !flagOn(firm, 'daily_brief')) { await pb.collection('schedules').update(s.id, { next_run: next }); continue; }
    // A brief more than 3 hours late (engine was down) is skipped, not sent at the wrong time of day.
    const late = now.getTime() - Date.parse(String(s.next_run).replace(' ', 'T')) > 3 * 3600_000;
    if (!(await claim('schedules', s.id, { next_run: next }))) continue;
    if (late) { await pb.collection('schedules').update(s.id, { lease_until: '' }); continue; }
    running.add(s.id);
    void (async () => {
      try {
        const user = await pb.collection('users').getOne<any>(s.user, { fields: 'id,firm,name,email,role,timezone,disabled' });
        if (!user.disabled) await writeBrief({ ...user, timezone: tz }, s.kind === 'brief_evening' ? 'evening' : 'morning', { channels: s.channels || ['app'] });
        await pb.collection('schedules').update(s.id, { last_run: new Date().toISOString(), lease_until: '' });
      } catch (err: any) {
        console.warn('[brief] failed:', String(err?.message || err).slice(0, 200));
        await pb.collection('schedules').update(s.id, { lease_until: '' }).catch(() => {});
      } finally { running.delete(s.id); }
    })();
  }
}

/** Exports (data_exports): one at a time per engine, so a firm-sized zip never competes with another for disk and memory. */
async function dueExports() {
  if (exporting) return;
  const pb = await db();
  const now = pbTime(new Date());
  const rows = await pb.collection('data_exports').getFullList<any>({ filter: `(status = "queued" && (lease_until = "" || lease_until < "${now}")) || (status = "running" && lease_until < "${now}")`, sort: 'created', batch: 20 });
  for (const x of rows) {
    if ((x.attempts || 0) >= 3) { await pb.collection('data_exports').update(x.id, { status: 'failed', error: 'The export could not be built. Try again, or contact CouncilGPT.', lease_until: '' }); continue; }
    if (!(await claim('data_exports', x.id, { status: 'running', attempts: (x.attempts || 0) + 1 }))) continue;
    exporting = true;
    leased.set(x.id, 'data_exports');
    void (async () => {
      try { await runExport(await engineDeps(), x); } finally { exporting = false; leased.delete(x.id); }
    })();
    return;
  }
}

/** Every 10 minutes: expired downloads lose their file, and deleted matters and offboarded firms past their date are purged. */
async function dueExits() {
  if (purging || Date.now() - lastExits < 10 * 60_000) return;
  lastExits = Date.now();
  purging = true;
  // A firm purge can take a while: it runs beside the tick, not inside it.
  void (async () => {
    try {
      const deps = await engineDeps();
      const expired = await expireExports(deps);
      const r = await purgeDue(deps);
      if (expired || r.matters || r.firms || r.held) console.log(`[exit] ${expired} export(s) expired, ${r.matters} matter(s) and ${r.firms} firm(s) purged, ${r.held} held`);
    } catch (err: any) {
      console.warn('[exit] purge clock failed:', String(err?.message || err).slice(0, 200));
    } finally { purging = false; }
  })();
}

/** Every tick: phone notices for approvals, replies, judgments, leads and web tasks. Runs beside the tick (sending can be slow), one pass at a time. */
async function duePush() {
  if (pushing) return;
  pushing = true;
  void (async () => {
    try {
      const n = await dispatchPush();
      if (n) console.log(`[push] ${n} notice(s) sent`);
    } catch (err: any) {
      console.warn('[push] pass failed:', String(err?.message || err).slice(0, 200));
    } finally { pushing = false; }
  })();
}

/** India site: the High Court cause lists (17:00 to 23:00 and 07:00 IST). Each read runs beside the tick. */
async function dueCauselists() {
  dueCauselist();
}

/** The case journey: a backfill once per start, then every 10 minutes for matters that changed. Beside the tick. */
async function dueJourneys() {
  void dueJourney().catch((err) => console.warn('[journey] pass failed:', String(err?.message || err).slice(0, 200)));
}

/** Evening "how did it go?" (18:30 local), the 09:00 reminder and the cause-list "Is this you?" push. Beside the tick. */
async function dueHearingUpdates() {
  void dueHearingPushes().catch((err) => console.warn('[hearing-update] pass failed:', String(err?.message || err).slice(0, 200)));
}

/** Every 5 minutes: conversations left recording or processing (a dead phone, a restart) are marked failed with Try again. */
async function dueStuckConversations() {
  if (Date.now() - lastStuck < 5 * 60_000) return;
  lastStuck = Date.now();
  const n = await sweepStuckConversations();
  if (n) console.log(`[conversations] ${n} stuck conversation(s) marked for Try again`);
}

async function dueReminders() {
  if (Date.now() - lastReminders < 15 * 60_000) return;
  lastReminders = Date.now();
  const n = await sendReminders();
  if (n) console.log(`[reminders] sent ${n}`);
}

let lastDefaults = 0;
/** Nyaya Setu: every 10 minutes, new lawyers get the 6:30 morning summary. */
async function dueNsDefaults() {
  if (process.env.NS_ROLE !== 'instance' || Date.now() - lastDefaults < 10 * 60_000) return;
  lastDefaults = Date.now();
  const n = await ensureMorningBriefs();
  if (n) console.log(`[nyayasetu] morning summary turned on for ${n} lawyer(s)`);
}

export async function workflowTick() {
  if (busy || stopped) return;
  busy = true;
  try {
    const r = await Promise.allSettled([dueConnectors(), dueJobs(), dueSchedules(), dueReminders(), dueExports(), dueExits(), duePush(), dueCauselists(), dueStuckConversations(), dueJourneys(), dueHearingUpdates(), dueNsDefaults()]);
    for (const x of r) if (x.status === 'rejected') console.warn('[workflow] tick part failed:', String((x.reason as any)?.message || x.reason).slice(0, 200));
  } finally {
    busy = false;
  }
}

/**
 * POST /kick (a job was just queued): claim queued jobs now, even while a
 * slower part of the tick (a mailbox sync, a cause-list read) is still running.
 */
export async function kickJobs() {
  if (stopped) return;
  await dueJobs().catch((err) => console.warn('[workflow] kick failed:', String(err?.message || err).slice(0, 200)));
}

/** Shutdown: claim nothing new, and release the leases held here so the next engine picks the work up at once. */
export async function stopWorkflow() {
  stopped = true;
  if (!leased.size) return;
  const pb = await db();
  await Promise.all([...leased].map(([id, collection]) => pb.collection(collection).update(id, { lease_until: '' }).catch(() => {})));
}

export const WORKFLOW_TICK_MS =Number(process.env.WORKFLOW_TICK_MS || 15_000);
export { MAIL_EVERY_MS, CAL_EVERY_MS };
