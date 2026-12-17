// Cause lists on the India site (spec 2.4): the Telangana and Andhra Pradesh
// High Court daily lists, read on the engine's workflow clock.
//
//  - Evening: from 17:00 IST, every 30 minutes until 23:00, look for the next
//    listed date's list; once it is read in full (every hall), stop for the
//    night. A partial read (some halls failed after a second try) is stored
//    and the clock keeps looking, but reads only the halls still missing (each
//    retried at most 3 times; then the night's look ends).
//  - Morning: at 07:00 IST read today's list again (changes, supplementary
//    lists); retried every 30 minutes until 10:00 until a full read.
//  - Every read is a causelist_runs row (ok, failed or captcha; halls_failed
//    says an ok read was partial). A captcha or a block is not retried by the
//    server: the web shows "Refresh cause list".
//
// Items that name a firm's matter (by normalised case number) or one of its
// advocates become causelist_items. A person is matched for certain by a
// printed name they gave or confirmed (`users`); a name that only looks like
// theirs is a suggestion (`suggest`, "Is this you?", round 2 spec 4) that never
// counts as theirs until they say yes, and a printed name they said is not
// them never matches again. Each listed
// matter gets one hearing (deadlines, origin causelist, verified, with court
// hall, item number and bench) that later reads update instead of duplicating.
// An item missing from a later read of a hall is flagged, never deleted. People
// are told by push: "3 of your matters are listed tomorrow", or "The cause list
// changed" when the morning list differs.
import { db } from '../pb.js';
import { COUNTRY, terms } from '../country.js';
import { BlockedError, COURT_CODES, PROVIDERS, fetchCourtDay, matchPerson, normaliseCaseNumber, type CauseListItem, type CourtCode, type CourtProvider } from '../causelist/index.js';
import type { CourtDay, CourtDayResume, RunStatus } from '../causelist/index.js';
import { localDate, localParts, zonedInstant } from './time.js';
import { buildPayload, sendPush } from './push.js';
import { firmLive } from './flags.js';
import { causelistsOn } from '../license.js';
import { remoteProvider } from '../causelist/remote.js';

export const IST = 'Asia/Kolkata';
export const POLL_MS = 30 * 60_000;
const EVENING = [17 * 60, 23 * 60];
const MORNING = [7 * 60, 10 * 60];

/** An item that a later read of its hall no longer lists: `removed_at` is set and the hearing text says so. */
export const REMOVED_PREFIX = 'Not in the latest list';
export const isRemoved = (row: { hearing?: string; removed_at?: string }) => !!row.removed_at || String(row.hearing || '').startsWith(REMOVED_PREFIX);

export const COURT_LABEL: Record<CourtCode, string> = { TSHC: 'Telangana High Court', APHC: 'Andhra Pradesh High Court' };

// ── Schedule (pure) ─────────────────────────────────────────────────────────

export interface CourtClock { lastAttemptAt: number | null; nextFoundOn: string | null; morningDoneOn: string | null }
export type Phase = 'evening' | 'morning';

/** What a court's clock should do now, in IST: look for the next list, refresh today's, or nothing. */
export function causelistPhase(now: Date, clock: CourtClock): Phase | null {
  const p = localParts(now, IST);
  const mins = p.hh * 60 + p.mm;
  const today = localDate(now, IST);
  const rested = clock.lastAttemptAt == null || now.getTime() - clock.lastAttemptAt >= POLL_MS;
  if (mins >= EVENING[0] && mins < EVENING[1]) return clock.nextFoundOn !== today && rested ? 'evening' : null;
  if (mins >= MORNING[0] && mins < MORNING[1]) return clock.morningDoneOn !== today && rested ? 'morning' : null;
  return null;
}

/** The first published date after today, or null when tomorrow's list is not out yet. */
export function nextListedDate(dates: string[], today: string): string | null {
  return [...dates].filter((d) => d > today).sort()[0] || null;
}

/** "today", "tomorrow" or "on Monday", for a listed date seen from today (both YYYY-MM-DD). */
export function dayWord(date: string, today: string): string {
  if (date === today) return 'today';
  const next = new Date(Date.parse(`${today}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  if (date === next) return 'tomorrow';
  return `on ${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })}`;
}

/** Start and end (exclusive) of a date in IST, as instants. */
export function istDay(date: string): { start: Date; end: Date } {
  const [y, m, d] = date.split('-').map(Number);
  const start = zonedInstant(y, m, d, 0, 0, IST);
  return { start, end: new Date(start.getTime() + 86400_000) };
}

// ── Store (PocketBase in production, memory in tests) ───────────────────────

/** `causelist_names`: names the firm appears under on lists beyond its own people (senior counsel and the like). */
export interface FirmLite { id: string; push_show_matter?: boolean; causelist_names?: string[] }
export interface MatterLite { id: string; name: string; number: string; team: string[]; walled_users: string[]; court_code: string; case_numbers: string[] }
/** `confirmed` / `rejected`: printed names the person said are (not) them. */
export interface PersonLite { id: string; causelist_names: string[]; confirmed?: string[]; rejected?: string[] }
export interface Suggestion { user: string; printed: string; score: number }
export interface ItemRow {
  id?: string; firm: string; date: string; court_code: CourtCode; court_hall: string; item_no: string; case_number: string;
  bench: string[]; heading: string; section: string; petitioner: string; respondent: string; pet_advocates: string[]; res_advocates: string[];
  hearing: string; matter: string; users: string[]; source_sha256: string; fetched_at: string;
  /** When a later read no longer listed it; empty while listed. */
  removed_at?: string;
  /** Fuzzy name matches awaiting an answer; `users` holds only certain matches. */
  suggest?: Suggestion[];
  /** Answers given for this item (the confirm route writes them; ingest keeps them). */
  confirm_state?: Record<string, string>;
}
export interface HearingRow {
  id?: string; matter: string; title: string; due: string; kind: 'hearing'; status: string; all_day?: boolean; origin: string;
  verified_by?: string; verified_at?: string; court: string; court_hall: string; item_no: string; bench: string[]; note: string; created_by_lisa?: boolean;
}
export interface RunRow { court_code: CourtCode; date: string; status: RunStatus; items: number; error: string; fetched_at: string; halls_failed?: number }

export interface CauselistStore {
  /** Firms that use cause lists: every live firm on the India site, else those that turned it on. */
  firms(): Promise<FirmLite[]>;
  /** Open matters that have case numbers. */
  matters(firm: string): Promise<MatterLite[]>;
  /** Active people with at least one cause-list name (given or confirmed). */
  people(firm: string): Promise<PersonLite[]>;
  /** Active partners: who a firm-level name is attributed to when the matter is not known. */
  partners(firm: string): Promise<string[]>;
  items(firm: string, court: CourtCode, date: string): Promise<ItemRow[]>;
  saveItem(row: ItemRow): Promise<void>;
  /** Open hearings of these matters on this date (IST). */
  hearings(matters: string[], date: string): Promise<HearingRow[]>;
  saveHearing(row: HearingRow): Promise<void>;
  recordRun(run: RunRow): Promise<void>;
  /** Whether an ok run exists: for exactly `date`, or for a date after `after`; read at or after `since`; `complete`: every hall read. */
  okRun(court: CourtCode, q: { date?: string; after?: string; since?: Date; complete?: boolean }): Promise<boolean>;
}

export interface Deps {
  store: CauselistStore;
  providers: Record<CourtCode, CourtProvider>;
  push: (users: string[], kind: 'causelist', ref: string, payload: ReturnType<typeof buildPayload>) => Promise<number>;
}

// ── Ingest: items, hearings, removed flags, notices ─────────────────────────

const team = (m: MatterLite | undefined) => (m ? (m.team || []).filter((u) => !(m.walled_users || []).includes(u)) : []);
const rowKey = (r: { court_hall: string; item_no: string; case_number: string }) => `${r.court_hall}|${r.item_no}|${r.case_number}`;
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, '')) || 0;
const byPlace = (a: ItemRow, b: ItemRow) => num(a.court_hall) - num(b.court_hall) || num(a.item_no) - num(b.item_no);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const CONTENT: (keyof ItemRow)[] = ['bench', 'heading', 'section', 'petitioner', 'respondent', 'pet_advocates', 'res_advocates', 'hearing', 'matter'];
const sameSuggest = (a: Suggestion[] | undefined, b: Suggestion[] | undefined) => same([...(a || [])].sort((x, y) => x.user.localeCompare(y.user)), [...(b || [])].sort((x, y) => x.user.localeCompare(y.user)));
const YES = new Set(['me', 'my_case', 'added']);

function itemRow(firm: string, it: CauseListItem, matter: string, users: string[], fetchedAt: string, suggest: Suggestion[] = [], answers: Record<string, string> = {}): ItemRow {
  return {
    firm, date: it.date, court_code: it.court, court_hall: it.courtHall, item_no: it.itemNo, case_number: it.caseNumber,
    bench: it.bench, heading: it.heading, section: it.section, petitioner: it.petitioner.slice(0, 2000), respondent: it.respondent.slice(0, 2000),
    pet_advocates: it.petAdvocates, res_advocates: it.resAdvocates, hearing: it.hearing.slice(0, 2000), matter, users: [...users].sort(),
    source_sha256: it.sourceSha256, fetched_at: fetchedAt, removed_at: '',
    suggest: [...suggest].sort((a, b) => a.user.localeCompare(b.user)), confirm_state: answers,
  };
}

const sentence = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** The hearing as the matter shows it. One per matter and date; the first listing (by hall and item) leads. */
function hearingFields(day: { court: CourtCode; date: string; fetchedAt: string }, rows: ItemRow[]) {
  const [lead, ...more] = [...rows].sort(byPlace);
  const also = more.length ? ` Also listed: ${more.map((r) => `${r.case_number} in ${r.court_hall}, item ${r.item_no}`).join('; ')}.` : '';
  return {
    lead,
    title: `Listed for hearing${lead.section ? ` (${sentence(lead.section)})` : ''}`.slice(0, 480),
    court: `${COURT_LABEL[day.court]}, ${lead.court_hall}`,
    court_hall: lead.court_hall, item_no: lead.item_no, bench: lead.bench,
    note: `${lead.case_number}, ${[lead.heading, lead.section].filter(Boolean).join(', ')}. ${lead.hearing}${also}`.slice(0, 1990),
  };
}

export interface IngestResult { firms: number; items: number; created: number; updated: number; removed: number; hearings: number; notified: number }

/**
 * `opts.newHalls`: halls read in full for the first time on this date by a retry (an earlier pass could not
 * read them). What is first found in those halls is a listing, not a change, whatever `mode` says.
 */
export async function ingest(deps: Deps, day: CourtDay, mode: 'listed' | 'changed', today: string, opts: { newHalls?: string[] } = {}): Promise<IngestResult> {
  const { store } = deps;
  const out: IngestResult = { firms: 0, items: 0, created: 0, updated: 0, removed: 0, hearings: 0, notified: 0 };
  for (const firm of await store.firms()) {
    out.firms++;
    const matters = await store.matters(firm.id);
    const byId = new Map(matters.map((m) => [m.id, m]));
    const index = new Map<string, MatterLite[]>();
    for (const m of matters) {
      if (m.court_code && m.court_code !== day.court) continue;
      for (const raw of m.case_numbers || []) {
        const k = normaliseCaseNumber(raw);
        if (k) index.set(k, [...(index.get(k) || []), m]);
      }
    }
    const people = await store.people(firm.id);
    const firmNames = (firm.causelist_names || []).filter(Boolean);
    let partners: string[] | null = null;
    const existing = await store.items(firm.id, day.court, day.date);
    const prev = new Map(existing.map((r) => [rowKey(r), r]));
    const live = new Map<string, ItemRow>();
    const touched = new Set<string>();
    const firstListed: ItemRow[] = [];
    const newHalls = new Set(mode === 'changed' ? opts.newHalls || [] : []);
    const touchChanged = (r: ItemRow) => { r.users.forEach((u) => touched.add(u)); team(byId.get(r.matter)).forEach((u) => touched.add(u)); };
    const touch = (r: ItemRow) => { if (newHalls.has(r.court_hall)) firstListed.push(r); else touchChanged(r); };

    for (const it of day.items) {
      const key = normaliseCaseNumber(it.caseNumber);
      const m = key ? index.get(key)?.[0] : undefined;
      const old = prev.get(rowKey({ court_hall: it.courtHall, item_no: it.itemNo, case_number: it.caseNumber }));
      const answers: Record<string, string> = { ...(old?.confirm_state || {}) };
      const walled = (u: string) => !!m && (m.walled_users || []).includes(u);
      const advocates = [...it.petAdvocates, ...it.resAdvocates];
      const named: string[] = [];
      const fuzzy: Suggestion[] = [];
      for (const p of people) {
        if (walled(p.id)) continue;
        const hit = matchPerson({ names: p.causelist_names, confirmed: p.confirmed, rejected: p.rejected }, advocates);
        if (hit?.certain) named.push(p.id);
        else if (hit) fuzzy.push({ user: p.id, printed: hit.printed, score: hit.score });
      }
      // A firm-level name (senior counsel) belongs to the matter's team when the matter is known, else to the partners.
      if (firmNames.length) {
        // Senior counsel names a firm admin entered are certain when printed exactly; near ones are suggestions.
        const hit = matchPerson({ names: firmNames, confirmed: firmNames }, advocates);
        if (hit?.certain) {
          if (m) named.push(...team(m));
          else { partners ||= await store.partners(firm.id); named.push(...partners); }
        } else if (hit && !m) {
          partners ||= await store.partners(firm.id);
          for (const u of partners) fuzzy.push({ user: u, printed: hit.printed, score: hit.score });
        }
      }
      // What people already answered for this item stands: yes is certain, no is never asked again.
      for (const [u, a] of Object.entries(answers)) if (YES.has(a) && !walled(u)) named.push(u);
      const no = new Set(Object.entries(answers).filter(([, a]) => a === 'not_me').map(([u]) => u));
      const users = [...new Set(named)].filter((u) => !no.has(u));
      const onTeam = new Set(team(m));
      const suggest: Suggestion[] = [];
      for (const f of fuzzy) {
        if (users.includes(f.user) || onTeam.has(f.user) || no.has(f.user) || answers[f.user] || suggest.some((x) => x.user === f.user)) continue;
        suggest.push(f);
      }
      // A row already stored stays (an answered "not me" must not read as "no longer listed").
      if (!m && !users.length && !suggest.length && !old) continue;
      const row = itemRow(firm.id, it, m?.id || '', users, day.fetchedAt, suggest, answers);
      const k = rowKey(row);
      if (live.has(k)) continue;
      live.set(k, row);
      if (!old) { await store.saveItem(row); out.created++; touch(row); continue; }
      row.id = old.id;
      const changed = CONTENT.some((f) => !same(old[f], row[f])) || !same([...(old.users || [])].sort(), row.users) || !sameSuggest(old.suggest, row.suggest);
      if (changed) {
        await store.saveItem(row);
        out.updated++;
        // A new hearing line or bench matters to the lawyer; a fresh copy of the same list does not.
        if (!same(old.bench, row.bench) || isRemoved(old) || old.matter !== row.matter) touch(row);
      } else {
        row.fetched_at = old.fetched_at;
      }
    }
    out.items += live.size;

    const gone: ItemRow[] = [];
    for (const old of existing) {
      if (live.has(rowKey(old)) || isRemoved(old) || !day.hallsOk.includes(old.court_hall)) continue;
      const at = new Date(day.fetchedAt).toLocaleTimeString('en-IN', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: false });
      const flagged = { ...old, hearing: `${REMOVED_PREFIX} (read at ${at} IST). Check the court's list. Was: ${old.hearing}`.slice(0, 2000), fetched_at: day.fetchedAt, removed_at: day.fetchedAt };
      await store.saveItem(flagged);
      gone.push(flagged);
      out.removed++;
      touchChanged(flagged);
    }

    // Hearings: one per listed matter; a matter that is no longer listed keeps its hearing, flagged.
    const perMatter = new Map<string, ItemRow[]>();
    for (const r of live.values()) if (r.matter) perMatter.set(r.matter, [...(perMatter.get(r.matter) || []), r]);
    const dropped = [...new Set(gone.map((r) => r.matter).filter((m) => m && !perMatter.has(m)))];
    const ids = [...perMatter.keys(), ...dropped];
    const hearings = ids.length ? await store.hearings(ids, day.date) : [];
    for (const [matter, rows] of perMatter) {
      const f = hearingFields(day, rows);
      const mine = hearings.filter((h) => h.matter === matter);
      const h = mine.find((x) => x.origin === 'causelist') || mine[0];
      if (!h) {
        await store.saveHearing({
          matter, title: f.title, due: `${day.date} 12:00:00.000Z`, all_day: true, kind: 'hearing', status: 'open', origin: 'causelist', verified_at: day.fetchedAt,
          court: f.court, court_hall: f.court_hall, item_no: f.item_no, bench: f.bench, note: f.note, created_by_lisa: true,
        });
        out.hearings++;
        continue;
      }
      const verified = !!(h.verified_by || h.verified_at);
      const next: HearingRow = {
        ...h, court_hall: f.court_hall, item_no: f.item_no, bench: f.bench,
        court: h.origin === 'causelist' || !h.court ? f.court : h.court,
        note: h.origin === 'causelist' || !h.note ? f.note : h.note,
        ...(verified ? {} : { origin: 'causelist', verified_at: day.fetchedAt }),
      };
      if (['court_hall', 'item_no', 'bench', 'court', 'note', 'origin', 'verified_at'].some((k) => !same((h as any)[k], (next as any)[k]))) {
        await store.saveHearing(next);
        out.hearings++;
      }
    }
    for (const matter of dropped) {
      for (const h of hearings.filter((x) => x.matter === matter && x.origin === 'causelist' && !x.note.startsWith(REMOVED_PREFIX))) {
        await store.saveHearing({ ...h, note: `${REMOVED_PREFIX}: this ${terms().matter} was not in the court's list when Nyaya Setu read it again. Check the court's list before you go. ${h.note}`.slice(0, 1990) });
        out.hearings++;
      }
    }

    out.notified += await notify(deps, firm, day, mode, today, [...live.values()], byId, touched);
    if (firstListed.length) out.notified += await notify(deps, firm, day, 'listed', today, firstListed, byId, touched);
  }
  return out;
}

/** "3 of your matters are listed tomorrow" once per person and date; "The cause list changed" once per date to those it changed for. */
async function notify(deps: Deps, firm: FirmLite, day: CourtDay, mode: 'listed' | 'changed', today: string, rows: ItemRow[], byId: Map<string, MatterLite>, touched: Set<string>): Promise<number> {
  const record = `${day.court}:${day.date}`;
  const when = dayWord(day.date, today);
  if (mode === 'changed') {
    const users = [...touched];
    if (!users.length) return 0;
    return deps.push(users, 'causelist', `changed:${record}`, buildPayload('causelist', { record }, { showMatter: false, detail: 'changed', day: when }));
  }
  const count = new Map<string, Set<string>>();
  const add = (u: string, what: string) => count.set(u, new Set([...(count.get(u) || []), what]));
  for (const r of rows) {
    if (r.matter) team(byId.get(r.matter)).forEach((u) => add(u, `m:${r.matter}`));
    else r.users.forEach((u) => add(u, `i:${r.case_number}`));
  }
  let n = 0;
  for (const [u, set] of count) {
    n += await deps.push([u], 'causelist', `listed:${record}`, buildPayload('causelist', { record }, { showMatter: false, detail: 'listed', count: set.size, day: when }));
  }
  return n;
}

// ── One court, one date ─────────────────────────────────────────────────────

export interface RunSummary { court_code: CourtCode; date: string; status: RunStatus | 'not_published'; items: number; error: string; site: string; matched?: number; halls_failed?: number; gave_up?: boolean }

const short = (e: unknown) => String((e as any)?.message || e).slice(0, 500);

/**
 * What the evening (or morning) loop already holds for a court's date, so a later pass
 * reads only the halls still missing instead of the whole court again. In memory:
 * a restart reads everything once more. A manual refresh always reads everything.
 */
interface WindowRead extends CourtDayResume { date: string; phase: Phase }
const windows = new Map<CourtCode, WindowRead>();

/**
 * Reads one court's list for a date and stores what concerns each firm. With no
 * date, the evening looks for the next published date and the morning for
 * today's; null when there is none yet (or no sitting today). `resume`: a pass
 * of the clock's window, which reads only the halls an earlier pass missed.
 */
export async function runCourt(deps: Deps, court: CourtCode, want: { date?: string; phase: Phase; resume?: boolean }, now = new Date()): Promise<RunSummary | null> {
  const p = deps.providers[court];
  const today = localDate(now, IST);
  let date = want.date || null;
  if (!date) {
    let dates: string[];
    try { dates = await p.listDates(); } catch (e: any) {
      const status: RunStatus = e instanceof BlockedError ? 'captcha' : 'failed';
      await deps.store.recordRun({ court_code: court, date: today, status, items: 0, error: `Dates: ${short(e)}`, fetched_at: new Date().toISOString() });
      return { court_code: court, date: today, status, items: 0, error: short(e), site: p.site };
    }
    date = want.phase === 'evening' ? nextListedDate(dates, today) : dates.includes(today) ? today : null;
    if (!date) return null;
  }
  const held = want.resume ? windows.get(court) : undefined;
  const resume = held && held.date === date && held.phase === want.phase ? held : undefined;
  const prior = await deps.store.okRun(court, { date });
  const day = await fetchCourtDay(p, date, resume);
  const hallsFailed = day.hallsFailed || 0;
  await deps.store.recordRun({ court_code: court, date, status: day.status, items: day.items.length, error: day.error, fetched_at: day.fetchedAt, halls_failed: hallsFailed });
  if (want.resume && (day.status === 'ok' || hallsFailed > 0)) windows.set(court, { date, phase: want.phase, items: day.items, hallsOk: day.hallsOk, failures: day.failures || {} });
  let matched = 0;
  if (day.status !== 'captcha' && day.hallsOk.length) {
    // On a retry, what the missing halls list for the first time is a listing, not a change.
    const newHalls = resume ? (day.hallsRead || []) : [];
    matched = (await ingest(deps, day, prior ? 'changed' : 'listed', today, { newHalls })).items;
  }
  return { court_code: court, date, status: day.status, items: day.items.length, error: day.error, site: p.site, matched, halls_failed: hallsFailed, gave_up: !!day.gaveUp };
}

// ── The clock (engine workflow tick) and the manual refresh ─────────────────

const clocks: Record<CourtCode, CourtClock> = {
  TSHC: { lastAttemptAt: null, nextFoundOn: null, morningDoneOn: null },
  APHC: { lastAttemptAt: null, nextFoundOn: null, morningDoneOn: null },
};
const inflight = new Map<CourtCode, Promise<RunSummary | null>>();

/** For tests. */
export function resetCauselistClock() {
  for (const c of COURT_CODES) clocks[c] = { lastAttemptAt: null, nextFoundOn: null, morningDoneOn: null };
  inflight.clear();
  windows.clear();
}

/** Called every workflow tick; starts at most one read per court and never waits for it. */
export function dueCauselist(now = new Date(), deps: Deps = defaultDeps()): Promise<void>[] {
  const started: Promise<void>[] = [];
  for (const court of COURT_CODES) {
    if (inflight.has(court)) continue;
    const clock = clocks[court];
    const phase = causelistPhase(now, clock);
    if (!phase) continue;
    clock.lastAttemptAt = now.getTime();
    const today = localDate(now, IST);
    const task = (async (): Promise<RunSummary | null> => {
      if (!(await deps.store.firms()).length) return null;
      // A restart must not read a list again that is already in (the clock lives in memory).
      if (phase === 'evening' && await deps.store.okRun(court, { after: today, complete: true })) { clock.nextFoundOn = today; return null; }
      const [y, m, d] = today.split('-').map(Number);
      const seven = zonedInstant(y, m, d, 7, 0, IST);
      if (phase === 'morning' && await deps.store.okRun(court, { date: today, since: seven, complete: true })) { clock.morningDoneOn = today; return null; }
      const r = await runCourt(deps, court, { phase, resume: true }, now);
      // Only a full read ends the window: a partial one is kept and its missing halls are read again in 30 minutes,
      // unless every missing hall has used up its retries (then there is nothing left to try tonight).
      const full = r?.gave_up === true || (r?.status === 'ok' && !r.halls_failed);
      if (phase === 'evening' && full) clock.nextFoundOn = today;
      if (phase === 'morning' && (!r || full)) clock.morningDoneOn = today;
      if (r) console.log(`[causelist] ${court} ${r.date}: ${r.status}, ${r.items} item(s), ${r.matched || 0} for firms${r.error ? `; ${r.error.slice(0, 160)}` : ''}`);
      return r;
    })();
    inflight.set(court, task);
    started.push(task.then(() => {}, (e) => { console.warn(`[causelist] ${court} failed:`, short(e).slice(0, 200)); }).finally(() => { if (inflight.get(court) === task) inflight.delete(court); }));
  }
  return started;
}

/**
 * "Refresh cause list" (POST /api/os/causelist/refresh): both courts now, for a
 * date or, with none, the next list in the evening and today's list otherwise.
 * A read already running is joined, not repeated.
 */
/** Nyaya Setu firms read through the shared reader (CAUSELIST_SOURCE_URL); elsewhere the courts directly. */
export function courtProviders(source = process.env.CAUSELIST_SOURCE_URL || ''): Record<CourtCode, CourtProvider> {
  if (!source) return PROVIDERS;
  return { TSHC: remoteProvider('TSHC', source), APHC: remoteProvider('APHC', source) };
}

export async function refreshCauselists(opts: { date?: string } = {}, now = new Date(), deps: Deps = defaultDeps()): Promise<RunSummary[]> {
  const mins = (() => { const p = localParts(now, IST); return p.hh * 60 + p.mm; })();
  const phase: Phase = mins >= EVENING[0] ? 'evening' : 'morning';
  const results = await Promise.all(COURT_CODES.map(async (court) => {
    const running = inflight.get(court);
    if (running) return running.catch(() => null);
    const task = runCourt(deps, court, { date: opts.date, phase }, now);
    inflight.set(court, task);
    try { return await task; } finally { if (inflight.get(court) === task) inflight.delete(court); }
  }));
  return results.map((r, i) => r || { court_code: COURT_CODES[i], date: opts.date || '', status: 'not_published' as const, items: 0, error: '', site: deps.providers[COURT_CODES[i]].site });
}

// ── PocketBase store ────────────────────────────────────────────────────────

const pbDate = (date: string) => `${date} 00:00:00.000Z`;
const pbTime = (d: Date) => d.toISOString().replace('T', ' ');
const CHUNK = 50;
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

export function pbStore(): CauselistStore {
  return {
    async firms() {
      const pb = await db();
      const rows = await pb.collection('firms').getFullList<any>({ fields: 'id,status,settings,push_show_matter,causelist_names', batch: 500 });
      return rows.filter((f) => firmLive(f) && causelistsOn(f) && (COUNTRY.code === 'IN' || f.settings?.causelist === true)).map((f) => ({ id: f.id, push_show_matter: f.push_show_matter === true, causelist_names: arr(f.causelist_names) }));
    },
    async matters(firm) {
      const pb = await db();
      const rows = await pb.collection('matters').getFullList<any>({ filter: pb.filter('firm = {:f} && status != "archived" && status != "deleted"', { f: firm }), fields: 'id,name,number,team,walled_users,court_code,case_numbers', batch: 1000 });
      return rows.filter((m) => arr(m.case_numbers).length).map((m) => ({ id: m.id, name: m.name, number: m.number, team: arr(m.team), walled_users: arr(m.walled_users), court_code: m.court_code || '', case_numbers: arr(m.case_numbers) }));
    },
    async people(firm) {
      const pb = await db();
      const rows = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm }), fields: 'id,causelist_names,causelist_confirmed,causelist_rejected,disabled', batch: 1000 });
      return rows.filter((u) => !u.disabled && (arr(u.causelist_names).length || arr(u.causelist_confirmed).length))
        .map((u) => ({ id: u.id, causelist_names: arr(u.causelist_names), confirmed: arr(u.causelist_confirmed), rejected: arr(u.causelist_rejected) }));
    },
    async partners(firm) {
      const pb = await db();
      const rows = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f} && role = "partner"', { f: firm }), fields: 'id,disabled', batch: 1000 });
      return rows.filter((u) => !u.disabled).map((u) => u.id);
    },
    async items(firm, court, date) {
      const pb = await db();
      const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
      const rows = await pb.collection('causelist_items').getFullList<any>({ filter: pb.filter('firm = {:f} && court_code = {:c} && date >= {:d} && date < {:n}', { f: firm, c: court, d: pbDate(date), n: pbDate(next) }), batch: 1000 });
      return rows.map((r) => ({ ...r, date: String(r.date).slice(0, 10), bench: arr(r.bench), pet_advocates: arr(r.pet_advocates), res_advocates: arr(r.res_advocates), users: arr(r.users), suggest: Array.isArray(r.suggest) ? r.suggest : [], confirm_state: r.confirm_state && typeof r.confirm_state === 'object' ? r.confirm_state : {} }));
    },
    async saveItem(row) {
      const pb = await db();
      const { id, confirm_state, ...data } = row;
      const body = { ...data, date: pbDate(row.date) };
      // Answers belong to the confirm route: an update never writes them back (a read can race an answer).
      if (id) await pb.collection('causelist_items').update(id, body);
      else await pb.collection('causelist_items').create(body);
    },
    async hearings(matters, date) {
      const pb = await db();
      const { start, end } = istDay(date);
      const out: HearingRow[] = [];
      for (let i = 0; i < matters.length; i += CHUNK) {
        const slice = matters.slice(i, i + CHUNK);
        const params: Record<string, unknown> = { s: pbTime(start), e: pbTime(end) };
        slice.forEach((m, n) => { params[`m${n}`] = m; });
        const rows = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter(`kind = "hearing" && status = "open" && due >= {:s} && due < {:e} && (${slice.map((_, n) => `matter = {:m${n}}`).join(' || ')})`, params), sort: 'created' });
        out.push(...rows.map((r) => ({ ...r, bench: arr(r.bench), note: r.note || '', court: r.court || '', court_hall: r.court_hall || '', item_no: r.item_no || '', origin: r.origin || '' })));
      }
      return out;
    },
    async saveHearing(row) {
      const pb = await db();
      const { id, ...data } = row;
      const keep = ['matter', 'title', 'due', 'kind', 'status', 'all_day', 'origin', 'verified_at', 'court', 'court_hall', 'item_no', 'bench', 'note', 'created_by_lisa'];
      const body = Object.fromEntries(Object.entries(data).filter(([k, v]) => keep.includes(k) && v !== undefined));
      if (id) await pb.collection('deadlines').update(id, body);
      else await pb.collection('deadlines').create(body);
    },
    async recordRun(run) {
      const pb = await db();
      await pb.collection('causelist_runs').create({ ...run, date: pbDate(run.date), error: run.error.slice(0, 4000) });
    },
    async okRun(court, q) {
      const pb = await db();
      const parts = ['court_code = {:c}', 'status = "ok"'];
      const params: Record<string, unknown> = { c: court };
      if (q.date) {
        parts.push('date >= {:d} && date < {:n}');
        params.d = pbDate(q.date);
        params.n = pbDate(new Date(Date.parse(`${q.date}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10));
      }
      if (q.after) { parts.push('date >= {:a}'); params.a = pbDate(new Date(Date.parse(`${q.after}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10)); }
      if (q.since) { parts.push('fetched_at >= {:s}'); params.s = pbTime(q.since); }
      if (q.complete) parts.push('halls_failed = 0');
      const r = await pb.collection('causelist_runs').getList(1, 1, { filter: pb.filter(parts.join(' && '), params), fields: 'id' });
      return r.items.length > 0;
    },
  };
}

let deps: Deps | null = null;
export function defaultDeps(): Deps {
  deps ||= { store: pbStore(), providers: courtProviders(), push: (users, kind, ref, payload) => sendPush(users, kind, ref, payload) };
  return deps;
}
