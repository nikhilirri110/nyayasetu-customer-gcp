// Deadline reminders (LAWYER-WORKFLOW-PLAN.md Phase 2): an email 3 days and 1
// day before each open hearing and filing deadline, to the matter's team
// members who turned reminders on (Settings, Brief and reminders). Each
// reminder is sent once (deadlines.reminders_sent). Dates still unconfirmed
// say so. Firms with the Daily brief switch only.
import { db } from '../pb.js';
import { terms } from '../country.js';
import { firmRecord, firmLive, flagOn } from './flags.js';
import { appUrl, htmlFrom, sendMail } from './notify.js';
import { validTz } from './time.js';
import { buildPayload, sendPush } from './push.js';
import { matterRef, showMatter } from './push-dispatch.js';
import { dateUnconfirmed } from './brief.js';

const pbTime = (d: Date) => d.toISOString().replace('T', ' ');

/** Which reminder is due for a deadline now: 't3', 't1' or none (each once). */
export function reminderDue(due: Date, now: Date, sent: string[]): 't3' | 't1' | null {
  const hours = (due.getTime() - now.getTime()) / 3600_000;
  if (hours <= 0) return null;
  if (hours <= 24 && !sent.includes('t1')) return 't1';
  if (hours <= 72 && hours > 24 && !sent.includes('t3')) return 't3';
  return null;
}

/** The due date as the lawyer reads it. All-day deadlines (stored at 12:00Z) are a date only, in UTC so the day never shifts. */
export function whenText(due: Date, allDay: boolean, tz: string): string {
  return allDay
    ? due.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })
    : due.toLocaleString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export async function sendReminders(now = new Date()): Promise<number> {
  const pb = await db();
  const subs = await pb.collection('schedules').getFullList<any>({ filter: 'kind = "deadline_reminders" && enabled = true', fields: 'user,firm', batch: 1000 });
  if (!subs.length) return 0;
  const wanted = new Set(subs.map((s) => s.user));
  const rows = await pb.collection('deadlines').getFullList<any>({
    filter: `status = "open" && (kind = "hearing" || kind = "filing") && due > "${pbTime(now)}" && due <= "${pbTime(new Date(now.getTime() + 72 * 3600_000))}"`,
    expand: 'matter', fields: 'id,title,due,all_day,kind,court,origin,verified_by,reminders_sent,matter,expand.matter.id,expand.matter.name,expand.matter.number,expand.matter.firm,expand.matter.team,expand.matter.walled_users,expand.matter.status', batch: 500,
  });
  let sent = 0;
  for (const d of rows) {
    const m = d.expand?.matter;
    if (!m || m.status === 'archived' || m.status === 'deleted') continue;
    const firm = await firmRecord(m.firm);
    if (!firmLive(firm) || !flagOn(firm, 'daily_brief')) continue;
    const done: string[] = Array.isArray(d.reminders_sent) ? d.reminders_sent : [];
    const which = reminderDue(new Date(String(d.due).replace(' ', 'T')), now, done);
    if (!which) continue;
    const people = (m.team || []).filter((u: string) => wanted.has(u) && !(m.walled_users || []).includes(u));
    const users = await usersById(people);
    // Delivery is recorded per person ("t1:<user>") right after each send, so a
    // failed send is tried again on the next pass while the reminder is still due,
    // and a crash repeats at most one email. When everyone has it, the marks fold into "t1".
    let failed = false;
    for (const u of users) {
      if (u.disabled || !u.email || done.includes(`${which}:${u.id}`)) continue;
      const tz = validTz(u.timezone);
      const when = whenText(new Date(String(d.due).replace(' ', 'T')), !!d.all_day, tz);
      const lead = which === 't1' ? 'Tomorrow' : 'In 3 days';
      const what = d.kind === 'hearing' ? 'Hearing' : 'Filing deadline';
      const unconfirmed = dateUnconfirmed(d) ? ' This date was taken from a document or email and is not yet confirmed by a lawyer.' : '';
      const href = `${appUrl()}/matters/${m.id}`;
      const r = await sendMail({ address: u.email, name: u.name }, `${lead}: ${what}, ${m.name}`.slice(0, 280),
        `${what}: ${d.title}\n${terms().Matter}: ${m.name}\nWhen: ${when}${d.court ? `\nCourt: ${d.court}` : ''}${unconfirmed ? `\n${unconfirmed.trim()}` : ''}\n\n${href}`,
        htmlFrom(`${lead}: ${what}`, [{ text: d.title }, { text: `${terms().Matter}: ${m.name}`, href }, { text: `When: ${when}` }, ...(d.court ? [{ text: `Court: ${d.court}` }] : []), ...(unconfirmed ? [{ text: unconfirmed.trim() }] : [])], 'Sent by Nyaya Setu because you turned on deadline reminders. Change it in Settings, Brief and reminders.'));
      if (r === 'sent') {
        sent++;
        // Off the pass's path: a slow FCM must not hold up the next email or the workflow tick.
        void sendPush([u.id], 'deadline', `${d.id}:${which}`, buildPayload('deadline', { matter: m.id, record: d.id }, { matterRef: matterRef(m), showMatter: showMatter(firm), detail: which }))
          .catch((e: any) => console.warn('[reminders] phone notice failed:', String(e?.message || e).slice(0, 160)));
      }
      if (r === 'failed') { failed = true; continue; }
      done.push(`${which}:${u.id}`);
      await pb.collection('deadlines').update(d.id, { reminders_sent: done });
    }
    if (!failed) await pb.collection('deadlines').update(d.id, { reminders_sent: [...done.filter((x) => !x.startsWith(`${which}:`)), which] });
  }
  return sent;
}

/** Users by id, 50 to a query (PocketBase limits how long a filter can be). */
async function usersById(ids: string[]): Promise<any[]> {
  const pb = await db();
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    out.push(...await pb.collection('users').getFullList<any>({ filter: ids.slice(i, i + 50).map((id) => pb.filter('id = {:id}', { id })).join(' || '), fields: 'id,name,email,timezone,disabled' }));
  }
  return out;
}
