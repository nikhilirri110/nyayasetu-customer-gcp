// Cause lists in the app (India site, spec 2.4 and round 2 spec 4): case
// numbers and advocate names as the Telangana and Andhra Pradesh High Courts
// print them, the court pages, and how an item reads. The normaliser and the
// name matcher are the engine's (engine/src/causelist/normalise.ts) line for
// line, between the BEGIN and END markers below;
// __tests__/causelist-matcher.test.ts holds the two copies to one table.

export type CourtCode = 'TSHC' | 'APHC';
export const COURT_CODES: CourtCode[] = ['TSHC', 'APHC'];

export const COURTS: Record<CourtCode, { name: string; short: string; site: string }> = {
  TSHC: { name: 'High Court for the State of Telangana', short: 'Telangana High Court', site: 'https://causelist.tshc.gov.in/' },
  APHC: { name: 'High Court of Andhra Pradesh', short: 'Andhra Pradesh High Court', site: 'https://aphc.gov.in/Hcdbs/search.action' },
};

/** Must match REMOVED_PREFIX in engine/src/workflow/causelist.ts. */
export const REMOVED_PREFIX = 'Not in the latest list';
export const isRemoved = (row: { hearing?: string; removed_at?: string }) => !!row.removed_at || String(row.hearing || '').startsWith(REMOVED_PREFIX);

// ── BEGIN shared cause-list matcher ─────────────────────────────────────────
// This block is identical in lib/os/causelist.ts and engine/src/causelist/normalise.ts
// (__tests__/causelist-matcher.test.ts compares the text and runs one table
// against both). Change both or neither.

/** "W.P.No.1234 of 2026" -> "WP/1234/2026"; null when it is not a case number. */
export function normaliseCaseNumber(raw: string, now = new Date()): string | null {
  const s = String(raw || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!s || s.length > 80) return null;
  const m = s.match(/^(.*?)[\s./:-]*(?:\bNOS?\b\.?[\s.:-]*)?(\d{1,7})\s*(?:\bOF\b|\/|-)\s*(\d{4}|\d{2})$/);
  if (!m) return null;
  const type = m[1].replace(/\bNOS?\b\.?$/, '').replace(/[^A-Z0-9]/g, '');
  if (!type || !/^[A-Z]/.test(type) || type.length > 16) return null;
  const num = String(Number(m[2]));
  let year = Number(m[3]);
  if (m[3].length === 2) {
    const yy = now.getUTCFullYear() % 100;
    year += year <= yy + 1 ? 2000 : 1900;
  }
  if (year < 1950 || year > now.getUTCFullYear() + 1 || num === '0') return null;
  return `${type}/${num}/${year}`;
}

// Honorifics and labels that are never part of a name.
const TITLES = new Set(['SRI', 'SMT', 'KUM', 'KUMARI', 'SHRI', 'SHRIMATI', 'SMTI', 'MRS', 'ADVOCATE', 'ADVOCATES', 'ADV', 'COUNSEL', 'SENIOR', 'MESSRS']);
// Honorifics that can also be run-together initials ("MS RAO" is Ms Rao or M.S. Rao): the fuzzy matcher tries both.
const AMBIGUOUS = new Set(['DR', 'MR', 'MS']);
const VOWELS = /[AEIOU]/;

/** The printed name without role suffixes: "(R2)", "(SC FOR TSRTC)", "FOR R2", "M/S." and numbers go. */
function bareName(raw: string): string {
  return String(raw || '').toUpperCase()
    .replace(/\(.*?\)/g, ' ').replace(/\[.*?\]/g, ' ')
    .replace(/\bM\/S\b\.?/g, ' ')
    .replace(/\bFOR\b.*$/, ' ')
    .replace(/\b[A-Z]*\d[A-Z\d]*\b/g, ' ')
    .replace(/[^A-Z\s]/g, ' ');
}

/** A name as tokens: upper case, dots and punctuation as spaces, titles dropped, "KV" as initials K and V. */
export function nameTokens(raw: string): string[] {
  const out: string[] = [];
  for (const t of bareName(raw).split(/\s+/).filter(Boolean)) {
    if (TITLES.has(t)) continue;
    // Two or three letters with no vowel are run-together initials ("KV", "SVR").
    if (t.length <= 3 && t.length > 1 && !VOWELS.test(t)) out.push(...t.split(''));
    else out.push(t);
  }
  return out;
}

/**
 * The exact printed name, as the advocate confirms it: upper case, dots and
 * spacing ignored, honorifics and role suffixes dropped, word order and
 * spelling kept. "Sri K. Rama Rao (R2)" and "K.RAMA RAO" are one printed name;
 * "RAMA RAO K" and "K V RAMA RAO" are not.
 */
export function printedKey(raw: string): string {
  return bareName(raw).split(/\s+/).filter((t) => t && !TITLES.has(t)).join(' ');
}

/**
 * Whether a cause-list advocate entry names the same person as a profile name
 * (the strict matcher). Every full word must match a full word or an initial
 * on the other side, and initials must pair up with initials or full words
 * that start with them. At least one full word must match exactly.
 */
export function sameAdvocate(profile: string, entry: string): boolean {
  const p = nameTokens(profile);
  const e = nameTokens(entry);
  if (!p.length || !e.length) return false;
  const pLong = p.filter((t) => t.length > 1), pInit = p.filter((t) => t.length === 1);
  const eLong = e.filter((t) => t.length > 1), eInit = e.filter((t) => t.length === 1);
  if (!pLong.length) return false;
  let exact = 0;
  const pLeftInit = [...pInit];
  for (const w of pLong) {
    const i = eLong.indexOf(w);
    if (i >= 0) { eLong.splice(i, 1); exact++; continue; }
    const j = eInit.indexOf(w[0]);
    if (j >= 0) { eInit.splice(j, 1); continue; }
    return false;
  }
  for (const w of eLong) {
    const j = pLeftInit.indexOf(w[0]);
    if (j < 0) return false;
    pLeftInit.splice(j, 1);
  }
  const a = [...pLeftInit].sort().join(''), b = [...eInit].sort().join('');
  return exact > 0 && a === b;
}

/** One advocate cell line can name several people: "K RAMA RAO, P SITA" or "A AND B". */
export function advocateEntries(lines: string[]): string[] {
  return (lines || []).flatMap((l) => String(l).split(/[,;]|\s&\s|\bAND\b/i)).map((x) => x.trim()).filter((x) => /[A-Za-z]{2}/.test(x));
}

/** Whether any of a person's cause-list names appears among the advocates (strict matcher). */
export function namesListed(names: string[], advocates: string[]): boolean {
  const entries = advocateEntries(advocates);
  return (names || []).some((n) => entries.some((e) => sameAdvocate(n, e)));
}

/**
 * A spelling skeleton, so transliterations of one name meet: Venkata/Venkat,
 * Lakshmi/Laxmi, Srinivas/Srinivasa/Sreenivas, Sathya/Satya, Reddy/Reddi,
 * Chowdary/Choudary/Chaudhary.
 */
function skeleton(w: string): string {
  let s = w.replace(/X/g, 'KS').replace(/([BCDGKPST])H/g, '$1').replace(/OW|OU|AU|AW/g, 'O').replace(/W/g, 'V')
    .replace(/EE|II|IE/g, 'I').replace(/OO|UU/g, 'U').replace(/Y$/, 'I').replace(/(.)\1+/g, '$1');
  if (s.length > 3) s = s.replace(/[AEIOU]+$/, '');
  return s;
}
const consonants = (w: string) => skeleton(w).replace(/[AEIOU]/g, '');

/** Token lists to try for a printed name: each ambiguous honorific dropped, or read as initials. */
function nameVariants(raw: string): string[][] {
  const base = bareName(raw).split(/\s+/).filter((t) => t && !TITLES.has(t));
  let variants: string[][] = [[]];
  let forks = 0;
  for (const t of base) {
    const split = t.length <= 3 && t.length > 1 && !VOWELS.test(t) ? t.split('') : [t];
    if (AMBIGUOUS.has(t) && forks < 3) {
      forks++;
      variants = variants.flatMap((v) => [v, [...v, ...split]]);
    } else variants = variants.map((v) => [...v, ...split]);
  }
  return variants.filter((v) => v.length);
}

/** Weights: how sure one pairing of words is. */
const W = { exact: 1, initials: 1, joined: 0.95, initial: 0.85, variant: 0.8, joinedVariant: 0.7 };
/** The lowest score that becomes an "Is this you?" suggestion. */
export const SUGGEST_MIN = 0.6;

function scoreTokens(a: string[], b: string[]): number {
  const usedA = new Set<number>(), usedB = new Set<number>();
  const pairs: { w: number; ia: number; ib: number; long: boolean }[] = [];
  const longs = (t: string[], used: Set<number>) => t.map((x, i) => ({ x, i })).filter((o) => o.x.length > 1 && !used.has(o.i));
  const inits = (t: string[], used: Set<number>) => t.map((x, i) => ({ x, i })).filter((o) => o.x.length === 1 && !used.has(o.i));
  const take = (ia: number[], ib: number[], w: number, long: boolean) => { ia.forEach((i) => usedA.add(i)); ib.forEach((i) => usedB.add(i)); pairs.push({ w, ia: ia[0], ib: ib[0], long }); };
  // 1. The same word.
  for (const x of longs(a, usedA)) { const y = longs(b, usedB).find((o) => o.x === x.x); if (y) take([x.i], [y.i], W.exact, true); }
  // 2. One word on one side is two or three words run together on the other ("VENKATARAMANA" = "VENKATA RAMANA").
  const joins = (one: string[], usedOne: Set<number>, many: string[], usedMany: Set<number>, oneIsA: boolean) => {
    for (const x of longs(one, usedOne)) {
      const run = longs(many, usedMany);
      let hit: { idx: number[]; w: number } | null = null;
      for (let s = 0; s < run.length && !hit; s++) {
        for (let n = 2; n <= 3 && s + n <= run.length && !hit; n++) {
          const part = run.slice(s, s + n);
          if (part.some((p, k) => k && p.i !== part[k - 1].i + 1)) continue;
          const joined = part.map((p) => p.x).join('');
          if (joined === x.x) hit = { idx: part.map((p) => p.i), w: W.joined };
          else if (consonants(joined) === consonants(x.x)) hit = { idx: part.map((p) => p.i), w: W.joinedVariant };
        }
      }
      if (hit) { if (oneIsA) take([x.i], hit.idx, hit.w, true); else take(hit.idx, [x.i], hit.w, true); }
    }
  };
  joins(a, usedA, b, usedB, true);
  joins(b, usedB, a, usedA, false);
  // 3. The same name spelled another way.
  for (const x of longs(a, usedA)) { const y = longs(b, usedB).find((o) => skeleton(o.x) === skeleton(x.x)); if (y) take([x.i], [y.i], W.variant, true); }
  // 4. An initial for a word ("K" for "KOTA"), both ways.
  for (const x of longs(a, usedA)) { const y = inits(b, usedB).find((o) => o.x === x.x[0]); if (y) take([x.i], [y.i], W.initial, false); }
  for (const y of longs(b, usedB)) { const x = inits(a, usedA).find((o) => o.x === y.x[0]); if (x) take([x.i], [y.i], W.initial, false); }
  // 5. Initials with initials.
  for (const x of inits(a, usedA)) { const y = inits(b, usedB).find((o) => o.x === x.x); if (y) take([x.i], [y.i], W.initials, false); }
  const leftA = a.length - usedA.size, leftB = b.length - usedB.size;
  // A word on each side that pairs with nothing ("K" against "P") is a different person.
  if (leftA && leftB) return 0;
  // At most one extra or missing name; at least one real word in common; never a single word.
  if (leftA + leftB > 1 || !pairs.some((p) => p.long) || Math.max(usedA.size, usedB.size) < 2) return 0;
  let score = pairs.reduce((s, p) => s + p.w, 0) / (pairs.length + leftA + leftB);
  const byA = [...pairs].sort((p, q) => p.ia - q.ia);
  if (byA.some((p, k) => k && p.ib < byA[k - 1].ib)) score *= 0.97;
  return Math.round(score * 100) / 100;
}

/**
 * How likely a printed cause-list name is the same person as a name the
 * advocate gave, 0..1. 1 only when the words match exactly in the same order;
 * reordered words, initials for words, joined words, honorifics, an extra or
 * missing name and spelling variants score lower. Conflicting words score 0.
 */
export function nameScore(profile: string, entry: string): number {
  let best = 0;
  for (const a of nameVariants(profile)) for (const b of nameVariants(entry)) best = Math.max(best, scoreTokens(a, b));
  return best;
}

export interface PersonNames {
  /** Names the advocate gave as printed on cause lists (profile). */
  names: string[];
  /** Printed names the advocate confirmed are them. */
  confirmed?: string[];
  /** Printed names the advocate said are not them. */
  rejected?: string[];
}
export interface NameMatch { certain: boolean; printed: string; score: number }

/**
 * Whether a person is among the advocates printed on an item. Certain when a
 * printed name is, exactly (printedKey), a name the advocate gave or
 * confirmed; otherwise the best fuzzy match at SUGGEST_MIN or above, as a
 * suggestion. A printed name the advocate rejected never matches.
 */
export function matchPerson(p: PersonNames, advocates: string[]): NameMatch | null {
  const rejected = new Set((p.rejected || []).map(printedKey).filter(Boolean));
  const given = [...(p.names || []), ...(p.confirmed || [])];
  // Certain only once the advocate confirmed that exact printed name (two advocates can share a name).
  const sure = new Set((p.confirmed || []).map(printedKey).filter(Boolean));
  let best: NameMatch | null = null;
  for (const e of advocateEntries(advocates)) {
    const k = printedKey(e);
    if (!k || rejected.has(k)) continue;
    if (sure.has(k)) return { certain: true, printed: e, score: 1 };
    for (const n of given) {
      const s = nameScore(n, e);
      if (s >= SUGGEST_MIN && (!best || s > best.score)) best = { certain: false, printed: e, score: s };
    }
  }
  return best;
}
// ── END shared cause-list matcher ───────────────────────────────────────────

/** A name a lawyer may save for matching: letters, spaces, dots, commas, apostrophes and hyphens, with at least one full word. */
export function validCauselistName(name: string): boolean {
  return /^[A-Za-z][A-Za-z .,'-]{1,119}$/.test(name) && nameTokens(name).some((t) => t.length > 1);
}

/** One cause-list row (collection causelist_items; written by the engine only). */
export interface CauselistItemRecord {
  id: string;
  firm: string;
  date: string;
  court_code: CourtCode;
  court_hall: string;
  item_no: string;
  case_number: string;
  bench: string[] | null;
  heading: string;
  section: string;
  petitioner: string;
  respondent: string;
  pet_advocates: string[] | null;
  res_advocates: string[] | null;
  hearing: string;
  matter: string;
  users: string[] | null;
  source_sha256: string;
  fetched_at: string;
  /** Set when a later read of the list no longer had it. */
  removed_at?: string;
  /** Fuzzy name matches awaiting "Is this you?" (`users` holds only certain matches). */
  suggest?: CauselistSuggestion[] | null;
  /** What each person answered for this item. */
  confirm_state?: Record<string, CauselistAnswerState> | null;
  created?: string;
  updated?: string;
}

/** A fuzzy match of a person's name on an item: the name as printed and how close it is (0..1). */
export interface CauselistSuggestion { user: string; printed: string; score: number }
export type CauselistAnswerState = 'me' | 'not_me' | 'my_case' | 'added';

/** One read of a court's list (collection causelist_runs). */
export interface CauselistRunRecord { id?: string; court_code: CourtCode; date: string; status: 'ok' | 'failed' | 'captcha'; items: number; error: string; fetched_at: string }

/** What a refresh reports per court; "not_published" when the next list is not out yet. */
export interface CauselistRun { court_code: CourtCode; date: string; status: 'ok' | 'failed' | 'captcha' | 'not_published'; items: number; error: string; site: string; matched?: number }

const num = (s: string) => Number(String(s).replace(/[^\d.]/g, '')) || 0;
/** Court, then hall number, then item number: the order a lawyer walks the court. */
export function byCourtOrder(a: CauselistItemRecord, b: CauselistItemRecord): number {
  return a.court_code.localeCompare(b.court_code) || num(a.court_hall) - num(b.court_hall) || num(a.item_no) - num(b.item_no);
}

/** "COURT NO. 3" -> "Court 3" for tight spaces; anything else as printed. */
export const hallLabel = (hall: string) => hall.replace(/^COURT NO\.\s*/i, 'Court ');

/** "THE HONOURABLE SRI JUSTICE J SREENIVAS RAO" -> "Justice J Sreenivas Rao". */
export function benchLabel(bench: string[] | null | undefined): string {
  return (bench || []).map((j) => j.replace(/^THE HONOURABLE\s+(?:THE\s+)?(?:SRI|SMT|DR\.?|KUM\.?)?\s*/i, '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())).join(' and ');
}

/** "today", "tomorrow" or a weekday, for an item's date seen from a local "YYYY-MM-DD". */
export function dayLabel(date: string, today: string): string {
  const d = String(date).slice(0, 10);
  if (d === today) return 'Today';
  const next = new Date(Date.parse(`${today}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  if (d === next) return 'Tomorrow';
  return new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
}
