// The case journey (round 2 spec 5), derived from the records the matter
// already has: when it was opened, conversations and intake, client calls,
// every hearing (from the cause list or typed in) and its outcome, deadlines
// set, hearing notes, closing and reopening, and "possibly adjourned" when a
// listed item is no longer in the final cause list. Each event is written once:
// its `dedupe` key is unique per matter (the app writes the same keys, see
// lib/os/journey.ts), and an event the advocate edited or dismissed is never
// written again. The only change made to an existing event: a "possibly
// adjourned" suggestion is dismissed when the item is back on the list.
//
// Runs as a one-time backfill for every matter when the engine starts, then
// every 10 minutes for matters whose records changed, and on demand as the
// journey_backfill job. All of it is idempotent.
import { db } from '../pb.js';
import { terms } from '../country.js';
import { firmLive } from './flags.js';
import { localDate } from './time.js';

const IST = 'Asia/Kolkata';
const CHUNK = 50;
const pbTime = (d: Date) => d.toISOString().replace('T', ' ');
const day = (d: unknown) => String(d || '').slice(0, 10);
const arr = <T = string>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export type EventKind = 'opened' | 'intake' | 'conversation' | 'client_call' | 'filing' | 'hearing_listed' | 'hearing_outcome' | 'next_date' | 'adjourned_suggested' | 'order' | 'judgment' | 'deadline_set' | 'closed' | 'reopened' | 'note' | 'portal' | 'other';
export interface DerivedEvent {
  kind: EventKind; date: string; title: string; detail: string;
  source: 'lawyer' | 'causelist' | 'court_site' | 'lisa' | 'system'; status: 'confirmed' | 'suggested';
  actor?: string; refs: Record<string, string>; data: Record<string, unknown>; dedupe: string;
}

export interface JourneyInput {
  matter: { id: string; firm: string; number?: string; created: string; outcome?: any };
  audits: { id: string; type: string; created: string; actor?: string }[];
  conversations: { id: string; mode?: string; status: string; created: string; summary?: string; started_by?: string }[];
  clientCalls: { id: string; status: string; created: string; updated?: string; summary?: string; requested_by?: string }[];
  deadlines: { id: string; kind: string; title: string; due: string; status: string; origin?: string; verified_by?: string; verified_at?: string; confirmed?: boolean; court?: string; court_hall?: string; item_no?: string; bench?: string[] | null; outcome?: string[] | null; created: string; updated_by?: string }[];
  hearingNotes: { id: string; held_on?: string; created: string; user?: string; extracted?: any }[];
  items: { id: string; date: string; removed_at?: string; court_hall?: string; item_no?: string; case_number?: string }[];
  /** Existing journey rows (any status). */
  existing: { id: string; dedupe: string; status: string; source?: string; refs?: any; history?: any }[];
  /** hearing_notes ids a rich note already stands for (matter_notes.hearing_note). */
  linkedHearingNotes?: string[];
}

const OUTCOMES: Record<string, string> = {
  adjourned: 'Adjourned', part_heard: 'Heard (part-heard)', reserved: 'Reserved for orders', interim_granted: 'Interim order granted', interim_refused: 'Interim order refused',
  notice_issued: 'Notice issued', counter_filed: 'Counter / reply filed', final_hearing: 'Listed for final hearing', disposed: 'Disposed / judgment', not_reached: 'Not reached', other: 'Other',
};
export const outcomesText = (ids: string[] | null | undefined) => (ids || []).map((i) => OUTCOMES[i] || i).join(', ');
const hall = (h?: string) => String(h || '').replace(/^COURT NO\.\s*/i, 'Court Hall ');
const firstLine = (s?: string) => String(s || '').split('\n').map((x) => x.trim()).find(Boolean) || '';
const shortDate = (d: string) => new Date(`${day(d)}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** A date someone has to check: from a document, an email, a note or Nyaya Setu's calculation, not yet confirmed. */
const unconfirmed = (d: JourneyInput['deadlines'][number]) => d.origin === 'closing' ? d.confirmed !== true : ['extracted', 'email', 'hearing_note'].includes(d.origin || '') && !d.verified_by;
const sourceOf = (origin?: string): DerivedEvent['source'] => origin === 'causelist' ? 'causelist' : ['extracted', 'email', 'hearing_note', 'closing'].includes(origin || '') ? 'lisa' : origin === 'calendar' ? 'system' : 'lawyer';

/** Every event the records imply, and the suggestions to withdraw. Pure. */
export function deriveEvents(x: JourneyInput): { events: DerivedEvent[]; withdraw: string[] } {
  const out: DerivedEvent[] = [];
  const add = (e: Omit<DerivedEvent, 'detail' | 'refs' | 'data'> & Partial<Pick<DerivedEvent, 'detail' | 'refs' | 'data'>>) => out.push({ refs: {}, data: {}, ...e, title: e.title.slice(0, 200), detail: (e.detail || '').slice(0, 2000) });
  const m = x.matter;

  const opened = x.audits.find((a) => a.type === 'matter.opened');
  add({ kind: 'opened', date: opened?.created || m.created, title: `${terms().Matter} opened`, detail: m.number ? `${terms().Matter} ${m.number}` : '', source: 'system', status: 'confirmed', actor: opened?.actor, dedupe: 'opened' });
  for (const a of x.audits) {
    if (a.type === 'matter.closed') add({ kind: 'closed', date: a.created, title: `${terms().Matter} closed`, source: 'lawyer', status: 'confirmed', actor: a.actor, dedupe: `audit:${a.id}` });
    if (a.type === 'matter.reopened') add({ kind: 'reopened', date: a.created, title: `${terms().Matter} reopened`, source: 'lawyer', status: 'confirmed', actor: a.actor, dedupe: `audit:${a.id}` });
  }

  for (const c of x.conversations) {
    if (!c.mode || !['ready', 'filed'].includes(c.status)) continue;
    const intake = c.mode === 'interactive';
    add({ kind: intake ? 'intake' : 'conversation', date: c.created, title: intake ? 'Intake conversation' : 'Conversation recorded', detail: firstLine(c.summary), source: 'system', status: 'confirmed', actor: c.started_by, refs: { conversation: c.id }, dedupe: `conversation:${c.id}` });
  }

  for (const c of x.clientCalls) {
    if (c.status !== 'completed' && c.status !== 'no_answer') continue;
    add({ kind: 'client_call', date: c.updated || c.created, title: c.status === 'completed' ? 'Client call: answered' : 'Client call: not reached', detail: String(c.summary || '').startsWith('Cancelled') ? '' : firstLine(c.summary), source: 'lisa', status: 'confirmed', actor: c.requested_by, refs: { client_call: c.id }, dedupe: `client_call:${c.id}` });
  }

  const hearings = x.deadlines.filter((d) => d.kind === 'hearing' && d.status !== 'waived');
  for (const d of hearings) {
    const listed = d.origin === 'causelist';
    const where = [hall(d.court_hall), d.item_no ? `item ${d.item_no}` : ''].filter(Boolean).join(', ');
    add({
      kind: 'hearing_listed', date: d.due, title: listed ? `Listed${where ? `: ${where}` : ''}` : `Hearing${where ? `: ${where}` : `: ${d.title}`}`,
      detail: listed ? d.court || '' : [d.title, d.court].filter(Boolean).join(', '), source: sourceOf(d.origin), status: unconfirmed(d) ? 'suggested' : 'confirmed',
      refs: { deadline: d.id }, data: { court_hall: d.court_hall || '', item_no: d.item_no || '', bench: arr(d.bench), court: d.court || '' }, dedupe: `hearing:${d.id}`,
    });
    const outcome = arr(d.outcome);
    if (outcome.length) add({ kind: 'hearing_outcome', date: d.due, title: outcomesText(outcome), source: 'lawyer', status: 'confirmed', actor: d.updated_by, refs: { deadline: d.id }, data: { outcomes: outcome }, dedupe: `outcome:${d.id}` });
  }
  for (const d of x.deadlines) {
    if (d.kind === 'hearing' || d.status === 'waived') continue;
    // A next hearing set from a hearing update has its own event (next_date:<id>); every other deadline is "set".
    add({ kind: 'deadline_set', date: d.created, title: `Deadline set: ${d.title}`, detail: `Due ${shortDate(d.due)}`, source: sourceOf(d.origin), status: unconfirmed(d) ? 'suggested' : 'confirmed', refs: { deadline: d.id }, data: { due: day(d.due), kind: d.kind }, dedupe: `deadline:${d.id}` });
  }

  const linked = new Set([...(x.linkedHearingNotes || []), ...x.existing.map((e) => e.refs?.hearing_note).filter(Boolean)]);
  for (const n of x.hearingNotes) {
    if (linked.has(n.id)) continue;
    const outcome = firstLine(n.extracted?.outcome);
    add({ kind: 'hearing_outcome', date: n.held_on || n.created, title: `Hearing notes${outcome ? `: ${outcome}` : ''}`, source: 'lawyer', status: 'confirmed', actor: n.user, refs: { hearing_note: n.id }, dedupe: `hearing_note:${n.id}` });
  }

  // "Possibly adjourned": every listing of the matter on a date dropped from the final list, and no outcome recorded.
  const withdraw: string[] = [];
  const byDate = new Map<string, JourneyInput['items']>();
  for (const it of x.items) byDate.set(day(it.date), [...(byDate.get(day(it.date)) || []), it]);
  for (const [date, list] of byDate) {
    const key = `adjourned:${date}`;
    const gone = list.every((it) => !!it.removed_at);
    const hearing = hearings.find((d) => day(d.due) === date && (d.origin === 'causelist' || !d.origin)) || hearings.find((d) => day(d.due) === date);
    if (!gone) { withdraw.push(key); continue; }
    if (hearing && arr(hearing.outcome).length) continue;
    const first = list[0];
    const sameDay = localDate(new Date(String(first.removed_at).replace(' ', 'T')), IST) === date;
    add({
      kind: 'adjourned_suggested', date, title: sameDay ? "Not in today's final list: possibly adjourned. Confirm?" : `Not in the final list for ${shortDate(date)}: possibly adjourned. Confirm?`,
      detail: 'Nyaya Setu read the court list again and this case was not in it. Confirm, or record what happened.', source: 'causelist', status: 'suggested',
      refs: { causelist_item: first.id, ...(hearing ? { deadline: hearing.id } : {}) }, data: { court_hall: first.court_hall || '', item_no: first.item_no || '', case_number: first.case_number || '' }, dedupe: key,
    });
  }

  const o = m.outcome;
  if (o && typeof o === 'object' && /^\d{4}-\d{2}-\d{2}/.test(String(o.decided_on || ''))) {
    const result: Record<string, string> = { won: 'won', lost: 'lost', partly_won: 'partly won', neither: 'neither won nor lost' };
    add({ kind: 'judgment', date: day(o.decided_on), title: `Judgment${o.result ? `: ${result[o.result] || o.result}` : ''}`, detail: String(o.summary || '').slice(0, 400), source: 'lawyer', status: 'confirmed', actor: o.recorded_by, data: { disposal: o.disposal || '', result: o.result || '' }, dedupe: `judgment:${day(o.decided_on)}` });
  }
  return { events: out, withdraw };
}

// ── PocketBase ──────────────────────────────────────────────────────────────

async function rows(collection: string, filter: string, fields?: string): Promise<any[]> {
  const pb = await db();
  return pb.collection(collection).getFullList<any>({ filter, ...(fields ? { fields } : {}), batch: 1000 });
}

export async function loadJourneyInput(matterId: string): Promise<JourneyInput | null> {
  const pb = await db();
  const m = await pb.collection('matters').getOne<any>(matterId).catch(() => null);
  if (!m || m.status === 'deleted') return null;
  const by = pb.filter('matter = {:m}', { m: m.id });
  const [audits, conversations, clientCalls, deadlines, hearingNotes, items, existing, notes] = await Promise.all([
    rows('events', `${by} && (type = "matter.opened" || type = "matter.closed" || type = "matter.reopened")`, 'id,type,created,actor'),
    rows('conversations', `${by} && mode != ""`, 'id,mode,status,created,summary,started_by').catch(() => []),
    rows('client_calls', by, 'id,status,created,updated,summary,requested_by').catch(() => []),
    rows('deadlines', by),
    rows('hearing_notes', by, 'id,held_on,created,user,extracted').catch(() => []),
    rows('causelist_items', by, 'id,date,removed_at,court_hall,item_no,case_number').catch(() => []),
    rows('matter_events', by, 'id,dedupe,status,source,refs,history'),
    rows('matter_notes', `${by} && hearing_note != ""`, 'id,hearing_note').catch(() => []),
  ]);
  return { matter: m, audits, conversations, clientCalls, deadlines, hearingNotes, items, existing, linkedHearingNotes: notes.map((n) => n.hearing_note) };
}

const pbDate = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d} 12:00:00.000Z` : d);

/** Write what the records imply and is not yet on the journey. Returns how many events were created and withdrawn. */
export async function syncJourney(matterId: string): Promise<{ created: number; withdrawn: number }> {
  const input = await loadJourneyInput(matterId);
  if (!input) return { created: 0, withdrawn: 0 };
  const pb = await db();
  const have = new Map(input.existing.map((e) => [e.dedupe, e]));
  const { events, withdraw } = deriveEvents(input);
  let created = 0, withdrawn = 0;
  for (const e of events) {
    const cur: any = have.get(e.dedupe);
    if (cur) {
      // A date someone confirmed since (a deadline verified, a computed date confirmed): its untouched suggestion follows.
      if (e.status === 'confirmed' && cur.status === 'suggested' && !arr(cur.history).length && !e.dedupe.startsWith('adjourned:')) {
        await pb.collection('matter_events').update(cur.id, { status: 'confirmed' }).catch(() => {});
      }
      continue;
    }
    try {
      const row = await pb.collection('matter_events').create({ firm: input.matter.firm, matter: input.matter.id, ...e, date: pbDate(e.date), actor: e.actor || '', history: [] });
      have.set(e.dedupe, row as any);
      created++;
    } catch { /* the unique (matter, dedupe) index: another pass wrote it */ }
  }
  for (const key of withdraw) {
    const cur: any = have.get(key);
    if (!cur || cur.status !== 'suggested' || cur.source !== 'causelist') continue;
    const full: any = await pb.collection('matter_events').getOne(cur.id).catch(() => null);
    if (!full) continue;
    const history = [...arr(full.history), { at: new Date().toISOString(), by: '', before: { date: full.date, title: full.title, detail: full.detail, data: full.data || null, status: full.status } }];
    await pb.collection('matter_events').update(cur.id, { status: 'dismissed', detail: 'Back on the court list: Nyaya Setu withdrew this suggestion.', history });
    withdrawn++;
  }
  return { created, withdrawn };
}

/** Every open matter of every live firm (or one firm): the one-time backfill, safe to run again. */
export async function backfillJourneys(opts: { firm?: string } = {}): Promise<{ matters: number; created: number }> {
  const pb = await db();
  const firms = opts.firm ? [await pb.collection('firms').getOne<any>(opts.firm).catch(() => null)].filter(Boolean) : await pb.collection('firms').getFullList<any>({ fields: 'id,status', batch: 500 });
  let matters = 0, created = 0;
  for (const f of firms) {
    if (!firmLive(f)) continue;
    const ms = await pb.collection('matters').getFullList<any>({ filter: pb.filter('firm = {:f} && status != "deleted"', { f: f.id }), fields: 'id', batch: 1000 });
    for (const m of ms) {
      try { created += (await syncJourney(m.id)).created; matters++; }
      catch (e: any) { console.warn(`[journey] ${m.id} failed:`, String(e?.message || e).slice(0, 160)); }
    }
  }
  return { matters, created };
}

/** Matters whose journey sources changed since `since`. */
export async function changedMatters(since: Date): Promise<string[]> {
  const t = pbTime(since);
  const ids = new Set<string>();
  const pick = async (collection: string, extra = '') => {
    const list = await rows(collection, `updated >= "${t}" && matter != ""${extra}`, 'matter').catch(() => []);
    for (const r of list) if (r.matter) ids.add(r.matter);
  };
  await Promise.all([
    pick('deadlines'), pick('conversations'), pick('client_calls'), pick('hearing_notes'), pick('causelist_items'),
    pick('events', ' && (type = "matter.opened" || type = "matter.closed" || type = "matter.reopened")'),
  ]);
  for (const m of await rows('matters', `updated >= "${t}" && status != "deleted"`, 'id').catch(() => [])) ids.add(m.id);
  return [...ids];
}

// ── The clock ───────────────────────────────────────────────────────────────

const EVERY_MS = 10 * 60_000;
const OVERLAP_MS = 5 * 60_000;
let backfilled = false;
let lastPass = 0;
let running = false;

/** For tests. */
export function resetJourneyClock() { backfilled = false; lastPass = 0; running = false; }

/** Called every workflow tick: the backfill once per engine start, then changed matters every 10 minutes. */
export async function dueJourney(now = new Date()): Promise<void> {
  if (running) return;
  if (backfilled && now.getTime() - lastPass < EVERY_MS) return;
  running = true;
  const since = new Date((lastPass || now.getTime()) - EVERY_MS - OVERLAP_MS);
  try {
    if (!backfilled) {
      const r = await backfillJourneys();
      backfilled = true;
      if (r.created) console.log(`[journey] backfill: ${r.created} event(s) over ${r.matters} matter(s)`);
    } else {
      let n = 0;
      const pb = await db();
      const firmOf = new Map<string, boolean>();
      for (const id of await changedMatters(since)) {
        const m = await pb.collection('matters').getOne<any>(id, { fields: 'id,firm' }).catch(() => null);
        if (!m) continue;
        if (!firmOf.has(m.firm)) firmOf.set(m.firm, firmLive(await pb.collection('firms').getOne<any>(m.firm, { fields: 'id,status' }).catch(() => null)));
        if (!firmOf.get(m.firm)) continue;
        n += (await syncJourney(id).catch(() => ({ created: 0 }))).created;
      }
      if (n) console.log(`[journey] ${n} new event(s)`);
    }
    lastPass = now.getTime();
  } finally { running = false; }
}
