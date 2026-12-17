// "How did it go today?" (round 2 spec 6) and "Is this you?" (spec 4), by push.
//
//  - Evening: from 18:30 in each person's own time zone (India: IST), one push
//    per advocate per day for the hearings they had that day with no outcome
//    recorded: "How did <matter> go today? Add the next date." for one,
//    "2 hearings today: add what happened" for several. A hearing is a
//    deadline of kind hearing on that date on a matter whose team they are on
//    (not walled); cause-list listings on a matter are such hearings.
//  - Morning: from 09:00 the next day, one reminder if any of those hearings
//    still has no outcome. Quiet after that (Today keeps its card).
//  - Cause list: in the evening window, one push per person per day when new
//    "Is this you?" suggestions wait for them ("3 cause-list entries may be yours").
//
// push_log makes each notice go out once per person (kind, ref); the refs carry
// the local date, so it is once per day. Payloads stay content-free (kind and
// link, the matter's reference only where the firm allows it).
import { db } from '../pb.js';
import { COUNTRY } from '../country.js';
import { firmLive } from './flags.js';
import { buildPayload, sendPush, type PushPayload } from './push.js';
import { matterRef, showMatter } from './push-dispatch.js';
import { localDate, localParts, validTz } from './time.js';
import { appUrl, htmlFrom, sendMail } from './notify.js';

export const EVENING_AT = 18 * 60 + 30;
export const MORNING_AT = 9 * 60;
const EVENING_END = 24 * 60;
const MORNING_END = 12 * 60;
const CONFIRM_END = 22 * 60 + 30;
const CHUNK = 50;
const pbTime = (d: Date) => d.toISOString().replace('T', ' ');
const day = (d: unknown) => String(d || '').slice(0, 10);
const arr = <T = string>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const prevDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86400_000).toISOString().slice(0, 10);

export interface HearingLite { id: string; matter: string; due: string; all_day?: boolean; status: string; outcome?: string[] | null }
export interface MatterLite { id: string; firm: string; name?: string; number?: string; team: string[]; walled_users: string[]; status: string }
export interface PersonLite { id: string; timezone?: string; disabled?: boolean }
export interface Notice { user: string; ref: string; matter?: string; record: string; count: number; detail: 'evening' | 'morning'; firm: string }

/** Whether a firm gets these notices: the India site, or a firm that turned cause lists on. */
export const firmWants = (f: any) => firmLive(f) && (COUNTRY.code === 'IN' || f?.settings?.causelist === true);

/** The local date of a hearing for someone in `tz`: all-day hearings (stored at 12:00Z) are their date. */
export const hearingDay = (h: HearingLite, tz: string) => (h.all_day || /12:00:00/.test(String(h.due)) ? day(h.due) : localDate(new Date(String(h.due).replace(' ', 'T')), tz));

/**
 * Who is told what now (pure). For each person on the team of a hearing's
 * matter: the evening notice for today's hearings from 18:30 local, or the
 * morning reminder for yesterday's from 09:00 local (until noon).
 */
export function planHearingNotices(now: Date, hearings: HearingLite[], matters: Map<string, MatterLite>, people: Map<string, PersonLite>, firms: Map<string, any>): Notice[] {
  const per = new Map<string, { evening: HearingLite[]; morning: HearingLite[]; firm: string; today: string; yesterday: string }>();
  for (const h of hearings) {
    if (h.status !== 'open' || arr(h.outcome).length) continue;
    const m = matters.get(h.matter);
    if (!m || ['archived', 'deleted', 'closed'].includes(m.status) || !firmWants(firms.get(m.firm))) continue;
    for (const u of m.team || []) {
      if ((m.walled_users || []).includes(u)) continue;
      const p = people.get(u);
      if (!p || p.disabled) continue;
      const tz = validTz(p.timezone);
      const lp = localParts(now, tz);
      const mins = lp.hh * 60 + lp.mm;
      const today = localDate(now, tz);
      const yesterday = prevDay(today);
      const d = hearingDay(h, tz);
      const slot = per.get(u) || { evening: [], morning: [], firm: m.firm, today, yesterday };
      if (d === today && mins >= EVENING_AT && mins < EVENING_END) slot.evening.push(h);
      if (d === yesterday && mins >= MORNING_AT && mins < MORNING_END) slot.morning.push(h);
      per.set(u, slot);
    }
  }
  const out: Notice[] = [];
  for (const [user, s] of per) {
    for (const [detail, list, date] of [['evening', s.evening, s.today], ['morning', s.morning, s.yesterday]] as const) {
      const unique = [...new Map(list.map((h) => [h.id, h])).values()].sort((a, b) => String(a.due).localeCompare(String(b.due)));
      if (!unique.length) continue;
      const one = unique.length === 1 ? unique[0] : null;
      out.push({ user, firm: s.firm, detail, ref: `hearing_update:${detail}:${date}`, count: unique.length, record: one ? one.id : `hearings:${date}`, ...(one ? { matter: one.matter } : {}) });
    }
  }
  return out;
}

export function noticePayload(n: Notice, matter: MatterLite | undefined, firm: any): PushPayload {
  return buildPayload('hearing_update', { matter: n.matter, record: n.record }, { matterRef: matterRef(matter), showMatter: showMatter(firm), detail: n.detail, count: n.count });
}

// ── PocketBase ──────────────────────────────────────────────────────────────

async function byIds(collection: string, ids: string[], fields: string): Promise<Map<string, any>> {
  const pb = await db();
  const unique = [...new Set(ids.filter(Boolean))];
  const out = new Map<string, any>();
  for (let i = 0; i < unique.length; i += CHUNK) {
    const slice = unique.slice(i, i + CHUNK);
    const params: Record<string, unknown> = {};
    slice.forEach((id, n) => { params[`i${n}`] = id; });
    for (const r of await pb.collection(collection).getFullList<any>({ filter: pb.filter(slice.map((_, n) => `id = {:i${n}}`).join(' || '), params), fields })) out.set(r.id, r);
  }
  return out;
}

export interface HearingDeps {
  push: (users: string[], kind: 'hearing_update' | 'causelist_confirm', ref: string, payload: PushPayload) => Promise<number>;
  /** Nyaya Setu: the web has no phone push, so the evening question also goes by email. */
  mail?: (to: { address: string; name?: string }, subject: string, text: string, html: string) => Promise<string>;
}
const defaultDeps: HearingDeps = { push: (u, k, r, p) => sendPush(u, k, r, p), mail: sendMail };

const EMAIL_KIND = 'hearing_update_email';

/** Once per person per notice (push_log), only on a Nyaya Setu instance. */
async function emailNotice(notice: Notice, payload: PushPayload, matter: any, mail: NonNullable<HearingDeps['mail']>): Promise<boolean> {
  if (process.env.NS_ROLE !== 'instance') return false;
  const pb = await db();
  const ref = String(notice.ref).slice(0, 100);
  const done = await pb.collection('push_log').getFullList<any>({ filter: pb.filter('user = {:u} && kind = {:k} && ref = {:r}', { u: notice.user, k: EMAIL_KIND, r: ref }) });
  if (done.length) return false;
  const u = await pb.collection('users').getOne<any>(notice.user, { fields: 'id,email,name,disabled' }).catch(() => null);
  if (!u?.email || u.disabled) return false;
  const link = `${appUrl()}${payload.data?.link || '/today'}`;
  const which = notice.count > 1 ? `${notice.count} of your cases were listed` : `${matter?.name || 'Your case'}${matter?.number ? ` (${matter.number})` : ''} was listed`;
  const when = notice.detail === 'morning' ? 'yesterday' : 'today';
  const subject = notice.count > 1 ? `What happened in court ${when}? ${notice.count} cases` : `What happened in court ${when}? ${matter?.name || ''}`.trim();
  const lines = [`${which} ${when}. Record the outcome and the next date so the case calendar stays right.`, link];
  const res = await mail({ address: u.email, name: u.name }, subject.slice(0, 200), lines.join('\n\n'), htmlFrom(subject, [{ text: lines[0] }, { text: notice.count > 1 ? 'Record the outcomes' : 'Record what happened', href: link }], 'Sent by Nyaya Setu after a hearing on your case.'));
  if (res !== 'sent') return false;
  await pb.collection('push_log').create({ user: notice.user, kind: EMAIL_KIND, ref, sent: new Date().toISOString() }).catch(() => {});
  return true;
}

// Notices this process already tried, so a tick does not ask push_log again for each one (push_log stays the truth).
const tried = new Map<string, number>();
const RETRY_MS = 30 * 60_000;
export function resetHearingPushCache() { tried.clear(); lastPass = 0; }
const fresh = (key: string, now: Date) => (tried.get(key) ?? 0) > now.getTime();

/** The evening and morning hearing notices due now. Returns people reached. */
export async function sendHearingNotices(now = new Date(), deps: HearingDeps = defaultDeps): Promise<number> {
  const pb = await db();
  // Hearings from the start of yesterday to the end of today, anywhere in the world: a 3-day window covers every zone.
  const from = new Date(now.getTime() - 2 * 86400_000), to = new Date(now.getTime() + 86400_000);
  const hearings: HearingLite[] = (await pb.collection('deadlines').getFullList<any>({
    filter: pb.filter('kind = "hearing" && status = "open" && due >= {:a} && due < {:b}', { a: pbTime(from), b: pbTime(to) }),
    fields: 'id,matter,due,all_day,status,outcome', batch: 1000,
  })).filter((h) => !arr(h.outcome).length);
  if (!hearings.length) return 0;
  const matters = await byIds('matters', hearings.map((h) => h.matter), 'id,firm,name,number,team,walled_users,status');
  const firms = await byIds('firms', [...matters.values()].map((m) => m.firm), 'id,status,settings,push_show_matter');
  const people = await byIds('users', [...matters.values()].flatMap((m) => arr(m.team)), 'id,timezone,disabled');
  let n = 0;
  for (const notice of planHearingNotices(now, hearings, matters as Map<string, MatterLite>, people, firms)) {
    const key = `${notice.user}:${notice.ref}`;
    if (fresh(key, now)) continue;
    const payload = noticePayload(notice, notice.matter ? matters.get(notice.matter) : undefined, firms.get(notice.firm));
    const reached = await deps.push([notice.user], 'hearing_update', notice.ref, payload);
    const emailed = deps.mail ? await emailNotice(notice, payload, notice.matter ? matters.get(notice.matter) : undefined, deps.mail).catch(() => false) : false;
    tried.set(key, now.getTime() + (reached || emailed ? 26 * 3600_000 : RETRY_MS));
    n += reached || (emailed ? 1 : 0);
  }
  return n;
}

/** "3 cause-list entries may be yours": once per person per evening, for suggestions from the last day. */
export async function sendConfirmNotices(now = new Date(), deps: HearingDeps = defaultDeps): Promise<number> {
  const pb = await db();
  const istToday = localDate(now, 'Asia/Kolkata');
  const rows = await pb.collection('causelist_items').getFullList<any>({
    filter: pb.filter('updated >= {:s} && date >= {:d} && suggest != "[]" && suggest != "null" && suggest != ""', { s: pbTime(new Date(now.getTime() - 86400_000)), d: `${prevDay(istToday)} 00:00:00.000Z` }),
    fields: 'id,firm,date,suggest,confirm_state', batch: 1000,
  });
  const per = new Map<string, { firm: string; items: Set<string> }>();
  for (const r of rows) {
    for (const s of arr<{ user: string }>(r.suggest)) {
      if (!s?.user || (r.confirm_state && r.confirm_state[s.user])) continue;
      const cur = per.get(s.user) || { firm: r.firm, items: new Set<string>() };
      cur.items.add(r.id);
      per.set(s.user, cur);
    }
  }
  if (!per.size) return 0;
  const people = await byIds('users', [...per.keys()], 'id,timezone,disabled');
  const firms = await byIds('firms', [...per.values()].map((p) => p.firm), 'id,status,settings');
  let n = 0;
  for (const [user, p] of per) {
    const person = people.get(user);
    if (!person || person.disabled || !firmWants(firms.get(p.firm))) continue;
    const tz = validTz(person.timezone);
    const lp = localParts(now, tz);
    const mins = lp.hh * 60 + lp.mm;
    if (mins < EVENING_AT || mins >= CONFIRM_END) continue;
    const ref = `causelist_confirm:${localDate(now, tz)}`;
    const key = `${user}:${ref}`;
    if (fresh(key, now)) continue;
    const reached = await deps.push([user], 'causelist_confirm', ref, buildPayload('causelist_confirm', { record: ref }, { showMatter: false, count: p.items.size }));
    tried.set(key, now.getTime() + (reached ? 26 * 3600_000 : RETRY_MS));
    n += reached;
  }
  return n;
}

let lastPass = 0;
let running = false;

/** Called every workflow tick; one pass a minute at most. Never throws. */
export async function dueHearingPushes(now = new Date(), deps: HearingDeps = defaultDeps): Promise<number> {
  if (!process.env.FCM_PROJECT_ID || !process.env.FCM_SERVICE_ACCOUNT_JSON) return 0;
  if (running || now.getTime() - lastPass < 60_000) return 0;
  running = true;
  lastPass = now.getTime();
  for (const [k, until] of tried) if (until <= now.getTime()) tried.delete(k);
  let n = 0;
  try {
    try { n += await sendHearingNotices(now, deps); } catch (e: any) { console.warn('[hearing-update] hearing notices failed:', String(e?.message || e).slice(0, 160)); }
    try { n += await sendConfirmNotices(now, deps); } catch (e: any) { console.warn('[hearing-update] cause-list notices failed:', String(e?.message || e).slice(0, 160)); }
    if (n) console.log(`[hearing-update] ${n} notice(s) sent`);
  } finally { running = false; }
  return n;
}
