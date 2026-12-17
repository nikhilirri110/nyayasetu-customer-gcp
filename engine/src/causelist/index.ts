// The Telangana and Andhra Pradesh High Court daily cause lists, one shape for
// both (engine/src/workflow/causelist.ts schedules and stores them).
import { aphc } from './aphc.js';
import { tshc } from './tshc.js';
import { BlockedError } from './fetcher.js';
import type { CauseListItem, CourtCode, CourtProvider } from './types.js';

export type { CauseListItem, CourtCode, CourtProvider } from './types.js';
export { BlockedError, ExtractionError, timing } from './fetcher.js';
export { normaliseCaseNumber, namesListed, sameAdvocate, matchPerson, nameScore, printedKey } from './normalise.js';

export const PROVIDERS: Record<CourtCode, CourtProvider> = { TSHC: tshc, APHC: aphc };
export const COURT_CODES: CourtCode[] = ['TSHC', 'APHC'];

export type RunStatus = 'ok' | 'failed' | 'captcha';

/** Retries of one hall after its first failed read, in one evening (or morning): then it is left as it is. */
export const HALL_RETRIES = 3;

/** What an earlier pass of the same window already holds, so a later pass reads only the halls still missing. */
export interface CourtDayResume {
  items: CauseListItem[];
  hallsOk: string[];
  /** Failed passes per hall name. */
  failures: Record<string, number>;
}

export interface CourtDay {
  court: CourtCode;
  date: string;
  status: RunStatus;
  items: CauseListItem[];
  /** Halls whose list was read in full: only these can say an item was removed. */
  hallsOk: string[];
  /** Halls listed for the date but not read (after one more try): a partial read. */
  hallsFailed?: number;
  /** Halls read in this call (not carried from `resume`). */
  hallsRead?: string[];
  /** Failed passes per hall name, to resume with. */
  failures?: Record<string, number>;
  /** Every hall still missing has used up its retries: reading again would change nothing. */
  gaveUp?: boolean;
  error: string;
  fetchedAt: string;
}

const short = (e: unknown) => String((e as any)?.message || e).slice(0, 200);

/**
 * Every hall's list for one date. A captcha or block stops at once (no point
 * asking again a second later); a hall that fails is tried once more, then
 * noted and skipped. The day is "ok" when the halls were listed and at least
 * one hall was read, so what was read is stored; `hallsFailed` says it was
 * partial, and the clock keeps looking until a read is complete.
 *
 * With `resume` (an earlier pass of the same window), halls already read keep
 * their results and are not asked for again; only the missing halls are read,
 * each at most HALL_RETRIES times after its first failure.
 */
export async function fetchCourtDay(p: CourtProvider, date: string, resume?: CourtDayResume): Promise<CourtDay> {
  const out: CourtDay = { court: p.code, date, status: 'ok', items: [], hallsOk: [], hallsFailed: 0, hallsRead: [], failures: { ...(resume?.failures || {}) }, gaveUp: false, error: '', fetchedAt: new Date().toISOString() };
  let halls;
  try { halls = await p.listHalls(date); } catch (e) {
    return { ...out, status: e instanceof BlockedError ? 'captcha' : 'failed', error: short(e) };
  }
  const errors: string[] = [];
  let open = 0; // missing halls that can still be tried again
  for (const h of halls) {
    if (resume?.hallsOk.includes(h.name)) {
      out.items.push(...resume.items.filter((i) => i.courtHall === h.name));
      out.hallsOk.push(h.name);
      continue;
    }
    if ((out.failures![h.name] || 0) > HALL_RETRIES) {
      errors.push(`${h.name}: not read after ${out.failures![h.name]} tries`);
      continue;
    }
    let last: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await p.fetchHall(date, h);
        out.items.push(...r.items);
        out.hallsOk.push(h.name);
        out.hallsRead!.push(h.name);
        delete out.failures![h.name];
        last = null;
        break;
      } catch (e) {
        if (e instanceof BlockedError) return { ...out, status: 'captcha', error: short(e) };
        last = e;
      }
    }
    if (last) {
      out.failures![h.name] = (out.failures![h.name] || 0) + 1;
      if (out.failures![h.name] <= HALL_RETRIES) open++;
      errors.push(`${h.name}: ${short(last)}`);
    }
  }
  if (!halls.length) errors.push('the site listed no court halls for this date');
  out.hallsFailed = halls.length ? halls.length - out.hallsOk.length : 0;
  out.gaveUp = out.hallsFailed > 0 && !open;
  if (errors.length) out.error = (halls.length ? `${out.hallsFailed} of ${halls.length} halls not read. ${errors.join(' | ')}` : errors.join(' | ')).slice(0, 2000);
  if (!out.hallsOk.length) out.status = 'failed';
  out.fetchedAt = new Date().toISOString();
  return out;
}
