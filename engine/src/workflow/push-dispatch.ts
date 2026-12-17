// Finds what the phone app should be told about and hands it to sendPush
// (push.ts). Each pass looks back 15 minutes per source; push_log makes a notice
// go out once per person, so scanning the same rows every tick is harmless.
// Deadline reminders are pushed from reminders.ts, beside their email.
import { db } from '../pb.js';
import { firmRecord, firmLive } from './flags.js';
import { buildPayload, sendPush, type PushDetail, type PushKind } from './push.js';
import { closingFollowupPush } from './closing-nudges.js';

const WINDOW_MS = 15 * 60_000;
const CHUNK = 50; // PocketBase filters die past ~3.5k characters
const pbTime = (d: Date) => d.toISOString().replace('T', ' ');

/** The matter's short reference for a firm that allows it: its number, else its name cut to 40 characters. */
export function matterRef(m: { number?: string; name?: string } | null | undefined): string {
  const number = String(m?.number || '').trim();
  return number || String(m?.name || '').trim().slice(0, 40);
}

export const showMatter = (firm: any) => firm?.push_show_matter === true;

/** Records by id, 50 to a query. */
async function byId(collection: string, ids: string[], fields: string): Promise<Map<string, any>> {
  const pb = await db();
  const unique = [...new Set(ids.filter(Boolean))];
  const out = new Map<string, any>();
  for (let i = 0; i < unique.length; i += CHUNK) {
    const slice = unique.slice(i, i + CHUNK);
    const params: Record<string, unknown> = {};
    slice.forEach((id, n) => { params[`i${n}`] = id; });
    const rows = await pb.collection(collection).getFullList<any>({ filter: pb.filter(slice.map((_, n) => `id = {:i${n}}`).join(' || '), params), fields });
    for (const r of rows) out.set(r.id, r);
  }
  return out;
}

async function recent(collection: string, filter: string, now: Date): Promise<any[]> {
  const pb = await db();
  return pb.collection(collection).getFullList<any>({ filter: `${filter} && updated >= "${pbTime(new Date(now.getTime() - WINDOW_MS))}"`, batch: 500 });
}

const open = (m: any) => !!m && m.status !== 'archived' && m.status !== 'deleted';
/** The matter's team, minus anyone walled off it. */
const team = (m: any): string[] => (m.team || []).filter((u: string) => !(m.walled_users || []).includes(u));

// Notices already handled in this process, so a tick does not ask push_log about every
// row in the 15-minute window again. A notice that reached everyone it concerns is
// remembered for the whole window; one that reached fewer (a colleague with no phone, a
// failed send) is looked at again after a minute, so a late-registered phone or a send
// that failed still gets it. push_log stays the source of truth across processes.
const DONE_MS = 20 * 60_000;
const RETRY_MS = 60_000;
const handled = new Map<string, number>();

/** For tests: forget what this process has already handled. */
export function resetPushDispatchCache() { handled.clear(); lastPurge = 0; }

// push_log only has to remember a notice for as long as its record can still turn up
// in a pass (15 minutes); 30 days is kept for support questions. Once an hour.
const KEEP_MS = 30 * 24 * 3600_000;
const PURGE_EVERY_MS = 3600_000;
const PURGE_MAX = 1000;
let lastPurge = 0;

async function purgeLog(): Promise<void> {
  if (Date.now() - lastPurge < PURGE_EVERY_MS) return;
  lastPurge = Date.now();
  const pb = await db();
  const cutoff = pbTime(new Date(Date.now() - KEEP_MS));
  const old = await pb.collection('push_log').getList<any>(1, PURGE_MAX, { filter: pb.filter('sent < {:c}', { c: cutoff }), fields: 'id', sort: 'sent' });
  for (const r of old.items) { try { await pb.collection('push_log').delete(r.id); } catch { /* already gone */ } }
}

/** Sends one notice per record to the people it concerns. Returns users reached. */
async function notify(kind: PushKind, ref: string, users: string[], record: string, matter: any | null, firm: any, detail?: PushDetail): Promise<number> {
  if (!users.length) return 0;
  const key = `${kind}:${ref}`;
  if ((handled.get(key) ?? 0) > Date.now()) return 0;
  const payload = buildPayload(kind, { matter: matter?.id, record }, { matterRef: matterRef(matter), showMatter: showMatter(firm), detail });
  const reached = await sendPush(users, kind, ref, payload);
  handled.set(key, Date.now() + (reached >= new Set(users).size ? DONE_MS : RETRY_MS));
  return reached;
}

const MATTER_FIELDS = 'id,name,number,firm,team,walled_users,status';

async function approvals(now: Date): Promise<number> {
  const rows = await recent('approvals', 'status = "pending"', now);
  if (!rows.length) return 0;
  const matters = await byId('matters', rows.map((r) => r.matter), MATTER_FIELDS);
  const needPartners = rows.filter((r) => r.required_role === 'partner');
  const people = needPartners.length ? await byId('users', [...matters.values()].flatMap(team), 'id,role,disabled') : new Map<string, any>();
  let n = 0;
  for (const a of rows) {
    const m = matters.get(a.matter);
    if (!open(m)) continue;
    const firm = await firmRecord(m.firm);
    if (!firmLive(firm)) continue;
    const to = a.required_role === 'partner' ? team(m).filter((u) => people.get(u)?.role === 'partner' && !people.get(u)?.disabled) : team(m);
    n += await notify('approval', a.id, to, a.id, m, firm);
  }
  return n;
}

async function replies(now: Date): Promise<number> {
  const rows = await recent('messages', 'role = "lisa" && (status = "complete" || status = "failed")', now);
  if (!rows.length) return 0;
  const matters = await byId('matters', rows.map((r) => r.matter), MATTER_FIELDS);
  let n = 0;
  for (const msg of rows) {
    const m = matters.get(msg.matter);
    if (!open(m) || !msg.user || !team(m).includes(msg.user)) continue;
    const firm = await firmRecord(m.firm);
    if (!firmLive(firm)) continue;
    n += await notify('lisa_reply', msg.id, [msg.user], msg.id, m, firm, msg.status === 'failed' ? 'failed' : undefined);
  }
  return n;
}

async function planSteps(now: Date): Promise<number> {
  const rows = await recent('plan_steps', '(status = "waiting_judgment" || status = "blocked")', now);
  if (!rows.length) return 0;
  const matters = await byId('matters', rows.map((r) => r.matter), MATTER_FIELDS);
  let n = 0;
  for (const s of rows) {
    const m = matters.get(s.matter);
    if (!open(m)) continue;
    const firm = await firmRecord(m.firm);
    if (!firmLive(firm)) continue;
    n += await notify('plan_step', `${s.id}:${s.status}`, team(m), s.id, m, firm, s.status === 'blocked' ? 'blocked' : undefined);
  }
  return n;
}

async function leads(now: Date): Promise<number> {
  const rows = await recent('inbox_items', 'queue = "leads" && status = "new"', now);
  let n = 0;
  for (const item of rows) {
    if (!item.user) continue;
    const firm = await firmRecord(item.firm);
    if (!firmLive(firm)) continue;
    n += await notify('lead', item.id, [item.user], item.id, null, firm);
  }
  return n;
}

async function browserQuestions(now: Date): Promise<number> {
  const rows = await recent('browser_tasks', 'status = "waiting"', now);
  if (!rows.length) return 0;
  const matters = await byId('matters', rows.map((r) => r.matter), MATTER_FIELDS);
  let n = 0;
  for (const t of rows) {
    if (!t.user) continue;
    if (t.ask?.kind === 'ack') continue; // an acknowledgement request: its own ack_needed push (browse-ack.ts)
    const m = t.matter ? matters.get(t.matter) : null;
    if (t.matter && (!open(m) || !team(m).includes(t.user))) continue;
    const firm = await firmRecord(t.firm);
    if (!firmLive(firm)) continue;
    n += await notify('browser', `${t.id}:${t.updated}`, [t.user], t.id, m, firm);
  }
  return n;
}

/** A listening conversation Nyaya Setu has finished (roles, matter, gaps): tell the lawyer who recorded it. */
async function conversationsReady(now: Date): Promise<number> {
  const rows = await recent('conversations', 'status = "ready" && mode != ""', now);
  if (!rows.length) return 0;
  const matters = await byId('matters', rows.map((r) => r.matter), MATTER_FIELDS);
  let n = 0;
  for (const c of rows) {
    if (!c.started_by) continue;
    const m = c.matter ? matters.get(c.matter) : null;
    if (c.matter && (!open(m) || !team(m).includes(c.started_by))) continue;
    const firm = await firmRecord(c.firm);
    if (!firmLive(firm)) continue;
    n += await notify('conversation_ready', c.id, [c.started_by], c.id, m, firm);
  }
  return n;
}

/**
 * A call Nyaya Setu made to a client is over: tell the advocate who asked for it. A
 * call they cancelled themselves (status cancelled, or an older row closed as failed
 * with "Cancelled by ...") is not news.
 * One notice per outcome of each round (a retry round has a new scheduled_for).
 */
async function clientCalls(now: Date): Promise<number> {
  const rows = await recent('client_calls', '(status = "completed" || status = "no_answer" || status = "failed")', now);
  if (!rows.length) return 0;
  const matters = await byId('matters', rows.map((r) => r.matter), MATTER_FIELDS);
  let n = 0;
  for (const c of rows) {
    if (!c.requested_by || String(c.summary || '').startsWith('Cancelled')) continue;
    const m = matters.get(c.matter);
    if (!open(m) || !team(m).includes(c.requested_by)) continue;
    const firm = await firmRecord(m.firm);
    if (!firmLive(firm)) continue;
    n += await notify('client_call', `${c.id}:${c.status}:${c.scheduled_for || ''}`, [c.requested_by], c.id, m, firm, c.status === 'completed' ? undefined : 'unreached');
  }
  return n;
}

/** One pass over everything that may need a notice. Returns the number of people reached. Never throws. */
export async function dispatchPush(now = new Date()): Promise<number> {
  if (!process.env.FCM_PROJECT_ID || !process.env.FCM_SERVICE_ACCOUNT_JSON) return 0;
  for (const [key, until] of handled) if (until <= Date.now()) handled.delete(key);
  let total = 0;
  const sources = [
    ['approvals', approvals], ['replies', replies], ['plan steps', planSteps], ['leads', leads],
    ['web tasks', browserQuestions], ['conversations', conversationsReady], ['client calls', clientCalls],
    ['closing', closingFollowupPush],
  ] as const;
  for (const [name, source] of sources) {
    try { total += await source(now); }
    catch (e: any) { console.warn(`[push] ${name} pass failed:`, String(e?.message || e).slice(0, 160)); }
  }
  try { await purgeLog(); }
  catch (e: any) { console.warn('[push] push_log purge failed:', String(e?.message || e).slice(0, 160)); }
  return total;
}
