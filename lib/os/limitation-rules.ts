// Limitation rules for closing a case in Andhra Pradesh and Telangana courts
// (spec section 8), as data. Every rule carries its source and how sure the
// research was (docs/research/2026-10-20-india-case-closing.md, tables 2.2 and
// 5.2): `verified` is statute (read in the Act or the rules), practice
// (standard practice, not re-read) or verify (to be confirmed with a
// practising advocate or the registry); `flag` keeps the research's own label.
// Special statutes (Commercial Courts, Family Courts, MACT, Arbitration,
// Consumer) have their own periods and are not computed from this table.
//
// computeRemedies is pure. Dates are calendar days, 'YYYY-MM-DD':
//  - the day of the judgment is excluded (Limitation Act s.12(1)), so the last
//    day is the judgment date plus the period;
//  - the safe date excludes no copy time;
//  - the outer date also excludes the time from applying for the certified
//    copy to the day it was ready (s.12(2) and (3)); time before applying is
//    not excluded (s.12 Explanation), and nothing is excluded for a copy
//    applied for after the period ran out;
//  - when the last day falls on a day the court is closed, it moves to the
//    next day the court opens (s.4), using the court's calendar below. A court
//    whose holiday list is not known says so (calendar_gap).
// Every date is Nyaya Setu's calculation until the advocate confirms it.

export const RULES_VERSION = '2026-10-20.1';
export const LISA_CALC_LABEL = "Nyaya Setu's calculation, check before relying on it";

export const DISPOSALS = [
  'allowed', 'partly_allowed', 'dismissed', 'dismissed_for_default', 'withdrawn', 'settled', 'lok_adalat',
  'disposed_with_directions', 'acquittal', 'conviction', 'discharge', 'quashed', 'abated', 'transferred',
] as const;
export type Disposal = (typeof DISPOSALS)[number];

export const DISPOSAL_LABELS: Record<Disposal, string> = {
  allowed: 'Allowed', partly_allowed: 'Partly allowed', dismissed: 'Dismissed', dismissed_for_default: 'Dismissed for default',
  withdrawn: 'Withdrawn', settled: 'Settled or compromised', lok_adalat: 'Lok Adalat award', disposed_with_directions: 'Disposed of with directions',
  acquittal: 'Acquittal', conviction: 'Conviction', discharge: 'Discharge', quashed: 'Quashed', abated: 'Abated', transferred: 'Transferred',
};

export const RESULTS = ['won', 'lost', 'partly_won', 'neither'] as const;
export type Result = (typeof RESULTS)[number];

export const COURT_LEVELS = ['high_court', 'district', 'sessions', 'magistrate'] as const;
export type CourtLevel = (typeof COURT_LEVELS)[number];

export const CASE_TYPES = ['writ', 'writ_appeal', 'civil', 'civil_appeal', 'civil_revision', 'criminal', 'criminal_appeal', 'criminal_petition'] as const;
export type CaseType = (typeof CASE_TYPES)[number];

export type Verified = 'statute' | 'practice' | 'verify';
export type From = 'judgment' | 'decree' | 'order' | 'knowledge';

export interface LimitationRule {
  id: string;
  applies_to: { court: CourtLevel[] | 'any'; case_type: CaseType[] | 'any'; disposal: Disposal[]; our_result: Result[] };
  remedy: string;
  forum: string;
  days: number;
  from: From;
  excludes_copy_time: boolean;
  roll_holiday: boolean;
  source: string;
  verified: Verified;
  /** The research file's own label, kept as written. */
  flag: string;
  note?: string;
}

const LOST: Result[] = ['lost', 'partly_won'];
const NOT_WON: Result[] = ['lost', 'partly_won', 'neither'];
const CIVIL_SIDE: CaseType[] = ['civil', 'civil_appeal', 'civil_revision', 'writ', 'writ_appeal'];
const TRIAL_CRIMINAL: CourtLevel[] = ['district', 'sessions', 'magistrate'];
const FINAL: Disposal[] = ['allowed', 'partly_allowed', 'dismissed', 'disposed_with_directions'];

export const LIMITATION_RULES: LimitationRule[] = [
  {
    id: 'civil_first_appeal_district', remedy: 'First appeal to the District Court', forum: 'District or Principal District Judge',
    applies_to: { court: ['district'], case_type: ['civil'], disposal: ['allowed', 'partly_allowed', 'dismissed'], our_result: LOST },
    days: 30, from: 'decree', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 116(b)', verified: 'statute', flag: 'Verified',
    note: 'Whether the appeal lies to the District Judge or the High Court depends on the suit value under the AP and Telangana Civil Courts Acts: check the forum.',
  },
  {
    id: 'civil_first_appeal_hc', remedy: 'First appeal to the High Court (A.S. or C.M.A.)', forum: 'High Court',
    applies_to: { court: ['district'], case_type: ['civil'], disposal: ['allowed', 'partly_allowed', 'dismissed'], our_result: LOST },
    days: 90, from: 'decree', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 116(a)', verified: 'statute', flag: 'Verified',
    note: 'Only when the suit value takes the appeal to the High Court (AP and Telangana Civil Courts Acts): check the forum.',
  },
  {
    id: 'second_appeal_hc', remedy: 'Second appeal to the High Court (S.A., substantial question of law)', forum: 'High Court',
    applies_to: { court: ['district'], case_type: ['civil_appeal'], disposal: ['allowed', 'partly_allowed', 'dismissed'], our_result: LOST },
    days: 90, from: 'decree', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 116(a); CPC s.100', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'civil_revision_hc', remedy: 'Civil revision petition to the High Court (C.R.P.)', forum: 'High Court',
    applies_to: { court: ['district'], case_type: ['civil_revision'], disposal: ['allowed', 'partly_allowed', 'dismissed'], our_result: LOST },
    days: 90, from: 'order', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 131; CPC s.115', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'writ_appeal', remedy: 'Writ appeal to a Division Bench (W.A.)', forum: 'High Court, Division Bench',
    applies_to: { court: ['high_court'], case_type: ['writ'], disposal: FINAL, our_result: LOST },
    days: 30, from: 'order', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 117; Letters Patent Clause 15; AP Writ Proceedings Rules r.17', verified: 'verify', flag: 'Verified (period); Verify (copy time)',
    note: 'AP Writ Rule 18 asks for typed copies, not a certified copy, so whether copy time is excluded is debatable: rely on the safe date.',
  },
  {
    id: 'review', remedy: 'Review in the same court', forum: 'The court that decided the case',
    applies_to: { court: 'any', case_type: CIVIL_SIDE, disposal: FINAL, our_result: LOST },
    days: 30, from: 'order', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 124; CPC O.XLVII', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'slp', remedy: 'Special leave petition to the Supreme Court', forum: 'Supreme Court of India',
    applies_to: {
      court: ['high_court'], case_type: ['writ_appeal', 'civil_appeal', 'civil_revision', 'criminal_appeal', 'criminal_petition'],
      disposal: ['allowed', 'partly_allowed', 'dismissed', 'disposed_with_directions', 'conviction', 'acquittal', 'quashed'], our_result: LOST,
    },
    days: 90, from: 'judgment', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 133; Supreme Court Rules 2013, O.XXII r.2', verified: 'statute', flag: 'Verified',
    note: '60 days if the High Court refused a certificate, and 60 days in a death sentence case.',
  },
  {
    id: 'sc_certificate', remedy: 'Certificate of fitness to appeal to the Supreme Court', forum: 'High Court',
    applies_to: { court: ['high_court'], case_type: ['writ_appeal', 'civil_appeal'], disposal: ['allowed', 'partly_allowed', 'dismissed'], our_result: LOST },
    days: 60, from: 'decree', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 132; Constitution Arts. 132 to 134A', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'restoration', remedy: 'Restoration (set aside the dismissal for default)', forum: 'The court that dismissed it',
    applies_to: { court: 'any', case_type: CIVIL_SIDE, disposal: ['dismissed_for_default'], our_result: NOT_WON },
    days: 30, from: 'order', excludes_copy_time: false, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 122', verified: 'statute', flag: 'Verified',
    note: 'For a writ petition dismissed for default, AP and Telangana practice is a restoration petition with an affidavit, filed promptly (verify).',
  },
  {
    id: 'set_aside_abatement', remedy: 'Set aside the abatement', forum: 'The same court',
    applies_to: { court: 'any', case_type: CIVIL_SIDE, disposal: ['abated'], our_result: NOT_WON },
    days: 60, from: 'order', excludes_copy_time: false, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 121', verified: 'statute', flag: 'Verified',
    note: 'Bringing the legal representatives on record runs 90 days from the death (Art. 120).',
  },
  {
    id: 'lok_adalat_writ', remedy: 'Writ petition against the Lok Adalat award (narrow grounds)', forum: 'High Court',
    applies_to: { court: 'any', case_type: 'any', disposal: ['lok_adalat'], our_result: LOST },
    days: 90, from: 'order', excludes_copy_time: false, roll_holiday: true,
    source: 'Legal Services Authorities Act 1987, s.21 (no appeal); Constitution Arts. 226 and 227', verified: 'verify', flag: 'Practice/Verify',
    note: 'No statutory period. 90 days is a working guide: file promptly.',
  },
  {
    id: 'crl_appeal_from_sessions', remedy: 'Criminal appeal to the High Court (Crl.A.), conviction by a Sessions Court', forum: 'High Court',
    applies_to: { court: ['sessions', 'district'], case_type: ['criminal'], disposal: ['conviction'], our_result: LOST },
    days: 60, from: 'judgment', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 115(b)(i)', verified: 'statute', flag: 'Verified',
    note: 'Appeal from a death sentence: 30 days (Art. 115(a)).',
  },
  {
    id: 'crl_appeal_from_magistrate', remedy: 'Criminal appeal to the Sessions Court (Crl.A.), conviction by a Magistrate', forum: 'Sessions Court',
    applies_to: { court: ['magistrate', 'district'], case_type: ['criminal'], disposal: ['conviction'], our_result: LOST },
    days: 30, from: 'judgment', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 115(b)(ii)', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'state_appeal_acquittal', remedy: 'Appeal against acquittal by the State (BNSS s.419(1) and (2))', forum: 'High Court or Sessions Court',
    applies_to: { court: TRIAL_CRIMINAL, case_type: ['criminal'], disposal: ['acquittal'], our_result: LOST },
    days: 90, from: 'judgment', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 114(a)', verified: 'statute', flag: 'Verified',
    note: 'Arts. 114 and 115 still cite the old Code: read them as references to the BNSS (verify).',
  },
  {
    id: 'complainant_leave_acquittal', remedy: "Complainant's application for special leave to appeal the acquittal (BNSS s.419(4))", forum: 'High Court',
    applies_to: { court: TRIAL_CRIMINAL, case_type: ['criminal'], disposal: ['acquittal'], our_result: LOST },
    days: 60, from: 'judgment', excludes_copy_time: true, roll_holiday: true,
    source: 'BNSS 2023, s.419(5)', verified: 'statute', flag: 'Verified via secondary',
    note: 'Six months if the complainant is a public servant.',
  },
  {
    id: 'crl_revision', remedy: 'Criminal revision (Crl.R.C.)', forum: 'Sessions Court or High Court',
    applies_to: { court: TRIAL_CRIMINAL, case_type: ['criminal', 'criminal_appeal'], disposal: ['discharge', 'dismissed', 'conviction', 'acquittal', 'allowed', 'partly_allowed'], our_result: LOST },
    days: 90, from: 'order', excludes_copy_time: true, roll_holiday: true,
    source: 'Limitation Act 1963, Art. 131; BNSS s.438 and s.442', verified: 'statute', flag: 'Verified',
    note: 'For a conviction at trial, the appeal is the usual remedy: revision only where no appeal lies.',
  },
];

// ── Follow-ups (after a win, and the criminal steps) ───────────────────────

export type FollowupKind = 'caveat' | 'compliance' | 'contempt' | 'execution' | 'originals' | 'bail_appeal' | 'sureties';
export const FOLLOWUP_KINDS: FollowupKind[] = ['caveat', 'compliance', 'contempt', 'execution', 'originals', 'bail_appeal', 'sureties'];

export interface Period { days?: number; months?: number; years?: number }

export interface FollowupRule {
  id: string;
  kind: FollowupKind;
  applies_to: { court: CourtLevel[] | 'any'; case_type: CaseType[] | 'any'; disposal: Disposal[]; our_result: Result[] };
  title: string;
  detail: string;
  period: Period;
  /** judgment: the decision date; receipt: when the order copy was received; compliance: the compliance due date; opened: when the advocate sets it up (a caveat is lodged). */
  from: 'judgment' | 'receipt' | 'compliance' | 'opened';
  source: string;
  verified: Verified;
  flag: string;
}

const WON: Result[] = ['won', 'partly_won'];

export const FOLLOWUP_RULES: FollowupRule[] = [
  {
    id: 'caveat', kind: 'caveat', applies_to: { court: 'any', case_type: CIVIL_SIDE, disposal: ['allowed', 'partly_allowed', 'dismissed', 'disposed_with_directions'], our_result: WON },
    title: "Lodge a caveat against the other side's appeal", detail: 'A caveat is valid for 90 days from lodging: renew it until the other side\'s appeal period (plus a margin) has passed.',
    period: { days: 83 }, from: 'opened', source: 'CPC s.148A', verified: 'statute', flag: 'Verified via secondary',
  },
  {
    id: 'compliance', kind: 'compliance', applies_to: { court: ['high_court'], case_type: ['writ', 'writ_appeal'], disposal: ['allowed', 'partly_allowed', 'disposed_with_directions'], our_result: WON },
    title: "Watch the Government's compliance", detail: 'Serve the order on each respondent. Unless the order says otherwise it must be implemented within two months of receipt.',
    period: { months: 2 }, from: 'receipt', source: 'AP Writ Proceedings Rules 1977, r.21 (TSHC version: verify)', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'contempt', kind: 'contempt', applies_to: { court: ['high_court'], case_type: ['writ', 'writ_appeal'], disposal: ['allowed', 'partly_allowed', 'disposed_with_directions'], our_result: WON },
    title: 'File contempt if the order is not complied with', detail: 'Send a reminder notice first; contempt must be initiated within one year of the default.',
    period: { years: 1 }, from: 'compliance', source: 'Contempt of Courts Act 1971, s.20', verified: 'practice', flag: 'Practice',
  },
  {
    id: 'execution', kind: 'execution', applies_to: { court: 'any', case_type: ['civil', 'civil_appeal'], disposal: ['allowed', 'partly_allowed', 'settled'], our_result: WON },
    title: 'Execute the decree and recover costs (E.P.)', detail: 'File promptly. Hard stop 12 years from when the decree becomes enforceable; 3 years for a mandatory injunction. Delay is not condoned for execution (s.5 does not apply to O.XXI).',
    period: { years: 12 }, from: 'judgment', source: 'Limitation Act 1963, Arts. 135 and 136', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'originals_writ', kind: 'originals', applies_to: { court: ['high_court'], case_type: ['writ', 'writ_appeal'], disposal: ['allowed', 'partly_allowed', 'dismissed', 'disposed_with_directions'], our_result: WON },
    title: 'Collect original documents before the records are destroyed', detail: 'Writ Part-II papers are destroyed two years after disposal if there is no appeal: collect what you need a month before.',
    period: { months: 23 }, from: 'judgment', source: 'APHC Writ Proceedings Rules 1977, records schedule', verified: 'statute', flag: 'Verified',
  },
  {
    id: 'originals_civil', kind: 'originals', applies_to: { court: 'any', case_type: ['civil', 'civil_appeal'], disposal: ['allowed', 'partly_allowed', 'dismissed', 'settled'], our_result: WON },
    title: 'Take back the original documents (exhibits)', detail: 'After the appeal period has run (or the appeal is disposed of), or earlier by substituting a certified copy.',
    period: { days: 120 }, from: 'judgment', source: 'CPC O.XIII r.9', verified: 'statute', flag: 'Verified via summary',
  },
  {
    id: 'bail_appeal', kind: 'bail_appeal', applies_to: { court: 'any', case_type: ['criminal', 'criminal_appeal'], disposal: ['conviction'], our_result: LOST },
    title: 'Apply for suspension of sentence and bail pending appeal, today', detail: 'For a sentence up to 3 years the trial court can itself release the convict on bail to present the appeal.',
    period: { days: 0 }, from: 'judgment', source: 'BNSS s.430 (old CrPC s.389)', verified: 'practice', flag: 'Verified mapping; sub-section: Practice',
  },
  {
    id: 'sureties', kind: 'sureties', applies_to: { court: 'any', case_type: ['criminal', 'criminal_appeal', 'criminal_petition'], disposal: ['acquittal', 'discharge', 'quashed'], our_result: WON },
    title: 'Release of sureties, cash surety, passport and property', detail: 'The bond to appear in any appeal runs 6 months; then apply to discharge the sureties, refund the cash surety, return the passport and release seized property.',
    period: { months: 6 }, from: 'judgment', source: 'BNSS s.481, s.489 and s.498', verified: 'practice', flag: 'Verified mapping; 6 months: Practice',
  },
];

// ── Court calendars ────────────────────────────────────────────────────────

export interface CourtCalendar {
  key: string;
  name: string;
  /** Days of the week the court is closed (0 Sunday to 6 Saturday). */
  weekly_off: number[];
  /** The second Saturday of the month is a holiday. */
  second_saturday_off?: boolean;
  holidays: { date: string; name: string; source: string }[];
  /** The last date the holiday list is complete for; null when no list has been added yet. */
  known_through: string | null;
  verified: Verified;
  note: string;
}

export const COURT_CALENDARS: Record<string, CourtCalendar> = {
  TSHC: {
    key: 'TSHC', name: 'High Court for the State of Telangana', weekly_off: [0, 6],
    holidays: [{ date: '2026-10-21', name: 'Holiday notified by the High Court (Notification Nos. 27 and 28 of 2026)', source: 'https://tshc.gov.in/processMenuTypes?id=67' }],
    known_through: null, verified: 'verify', note: 'Weekends and one notified holiday only: add the year\'s holidays and vacations from the High Court\'s notifications.',
  },
  APHC: {
    key: 'APHC', name: 'High Court of Andhra Pradesh', weekly_off: [0, 6], holidays: [],
    known_through: null, verified: 'verify', note: 'Weekends only: add the year\'s holidays and vacations from the High Court\'s notifications.',
  },
  district: {
    key: 'district', name: 'District and subordinate courts (AP and Telangana)', weekly_off: [0], second_saturday_off: true, holidays: [],
    known_through: null, verified: 'verify', note: 'Sundays and second Saturdays only (other Saturdays treated as working days): add the district\'s holidays.',
  },
};

/** The calendar a matter's dates are rolled on. */
export function calendarFor(level: CourtLevel, courtCode?: string | null): CourtCalendar {
  if (level === 'high_court' && courtCode && COURT_CALENDARS[courtCode]) return COURT_CALENDARS[courtCode];
  if (level === 'high_court') return { ...COURT_CALENDARS.APHC, key: 'high_court', name: 'High Court', holidays: [], note: 'Weekends only: the High Court is not known, add its holidays.' };
  return COURT_CALENDARS.district;
}

// ── Dates ──────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** 'YYYY-MM-DD' from a date string ('2026-10-20', '2026-10-20 10:00:00.000Z', ISO), or null. */
export function day(v: unknown): string | null {
  const s = String(v ?? '').trim().slice(0, 10);
  if (!ISO.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(s: string, n: number): string { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); }
/** Calendar months, clamped to the month's last day (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonths(s: string, n: number): string {
  const d = toDate(s);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return fmt(target);
}
export function addPeriod(s: string, p: Period): string {
  let out = s;
  if (p.years) out = addMonths(out, 12 * p.years);
  if (p.months) out = addMonths(out, p.months);
  if (p.days) out = addDays(out, p.days);
  return out;
}
export function daysBetween(a: string, b: string): number { return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000); }

export function courtClosed(cal: CourtCalendar, s: string): string | null {
  const d = toDate(s);
  const dow = d.getUTCDay();
  const h = cal.holidays.find((x) => x.date === s);
  if (h) return h.name;
  if (cal.weekly_off.includes(dow)) return dow === 0 ? 'Sunday' : dow === 6 ? 'Saturday' : 'weekly holiday';
  if (cal.second_saturday_off && dow === 6 && Math.ceil(d.getUTCDate() / 7) === 2) return 'Second Saturday';
  return null;
}

/** The next day the court is open, on or after s (Limitation Act s.4). */
export function nextOpenDay(cal: CourtCalendar, s: string): { date: string; skipped: { date: string; why: string }[] } {
  let cur = s;
  const skipped: { date: string; why: string }[] = [];
  for (let i = 0; i < 60; i++) {
    const why = courtClosed(cal, cur);
    if (!why) break;
    skipped.push({ date: cur, why });
    cur = addDays(cur, 1);
  }
  return { date: cur, skipped };
}

export function calendarGap(cal: CourtCalendar, s: string): string | null {
  if (cal.known_through && s <= cal.known_through) return null;
  return `No holiday list for ${cal.name} ${cal.known_through ? `after ${cal.known_through}` : 'yet'} (${cal.note}) Add holidays before relying on a rolled date.`;
}

// ── Which rules apply ──────────────────────────────────────────────────────

export interface MatterLike { court_code?: string | null; case_numbers?: string[] | null; matter_type?: string | null; practice?: string | null }
export interface OutcomeLike { disposal: Disposal; result: Result; decided_on: string; our_side?: string; case_type?: CaseType; court_level?: CourtLevel }
export interface CopyLike { applied_on?: string | null; ready_on?: string | null; received_on?: string | null }

const CRIMINAL_DISPOSALS: Disposal[] = ['acquittal', 'conviction', 'discharge', 'quashed'];
const PREFIXES: [RegExp, CaseType][] = [
  [/^(WPPIL|WP|WPMP)$/, 'writ'], [/^(WA|WAMP|LPA)$/, 'writ_appeal'],
  [/^(AS|CMA|SA|CCCA|ASMP|CMSA)$/, 'civil_appeal'], [/^(CRP|CRPMP)$/, 'civil_revision'],
  [/^(CRLA|CRLRC|CRLRP)$/, 'criminal_appeal'], [/^(CRLP|CRLMP|CRLPMP)$/, 'criminal_petition'],
  [/^(SC|CC|STC|PRC|CCNO)$/, 'criminal'],
  [/^(OS|OP|EP|IA|ATC|AA|CMP|MC)$/, 'civil'],
];

/** The court level: the outcome's, else the matter's High Court, else a district court. */
export function courtLevelOf(matter: MatterLike, outcome?: Partial<OutcomeLike> | null): CourtLevel {
  if (outcome?.court_level && (COURT_LEVELS as readonly string[]).includes(outcome.court_level)) return outcome.court_level;
  return matter.court_code === 'TSHC' || matter.court_code === 'APHC' ? 'high_court' : 'district';
}

/** The kind of proceeding: the outcome's, else from the case number prefix, the disposal and the matter type. */
export function caseTypeOf(matter: MatterLike, outcome?: Partial<OutcomeLike> | null): CaseType {
  if (outcome?.case_type && (CASE_TYPES as readonly string[]).includes(outcome.case_type)) return outcome.case_type;
  const prefix = String((matter.case_numbers || [])[0] || '').split('/')[0].toUpperCase().replace(/[^A-Z]/g, '');
  const hit = prefix ? PREFIXES.find(([re]) => re.test(prefix)) : undefined;
  if (hit) return hit[1];
  const t = `${matter.matter_type || ''} ${matter.practice || ''}`.toLowerCase();
  if ((outcome?.disposal && CRIMINAL_DISPOSALS.includes(outcome.disposal)) || /crim/.test(t)) return 'criminal';
  if (/writ/.test(t)) return 'writ';
  return 'civil';
}

function applies(a: { court: CourtLevel[] | 'any'; case_type: CaseType[] | 'any'; disposal: Disposal[]; our_result: Result[] }, level: CourtLevel, type: CaseType, o: OutcomeLike) {
  return (a.court === 'any' || a.court.includes(level)) && (a.case_type === 'any' || a.case_type.includes(type)) && a.disposal.includes(o.disposal) && a.our_result.includes(o.result);
}

// ── Remedies ───────────────────────────────────────────────────────────────

export interface Remedy {
  rule: string;
  remedy: string;
  forum: string;
  days: number;
  from: From;
  start: string;
  /** The last day with no copy time excluded, never rolled past a closed day (the strictest date). */
  safe_date: string;
  safe_rolled_from?: string;
  /** The last day with the copy time excluded; null until the copy dates are known (or when the rule excludes none). */
  outer_date: string | null;
  outer_rolled_from?: string;
  copy_days_excluded: number;
  copy_note?: string;
  excludes_copy_time: boolean;
  roll_holiday: boolean;
  source: string;
  verified: Verified;
  flag: string;
  note?: string;
  calendar: string;
  calendar_gap?: string;
  label: string;
}

/** The days the copy took (applied to ready), when they count: applied within the period, both dates known. */
export function copyExclusion(start: string, safeUnrolled: string, copy: CopyLike | null | undefined): { days: number; note?: string; known: boolean } {
  const applied = day(copy?.applied_on);
  const ready = day(copy?.ready_on);
  if (!applied) return { days: 0, known: false, note: 'Add the date the certified copy was applied for.' };
  if (applied > safeUnrolled) return { days: 0, known: true, note: 'The copy was applied for after the period ran out: no copy time is excluded.' };
  if (!ready) return { days: 0, known: false, note: 'Add the date the copy was ready to see the outer date.' };
  const from = applied < start ? start : applied;
  if (ready < from) return { days: 0, known: false, note: 'The ready date is before the application date: check the copy dates.' };
  return { days: daysBetween(from, ready), known: true };
}

export function computeRemedies(matter: MatterLike, outcome: OutcomeLike, copy?: CopyLike | null, opts: { rules?: LimitationRule[]; calendar?: CourtCalendar } = {}): Remedy[] {
  const start = day(outcome?.decided_on);
  if (!start || !outcome?.disposal || !outcome?.result) return [];
  const level = courtLevelOf(matter, outcome);
  const type = caseTypeOf(matter, outcome);
  const cal = opts.calendar || calendarFor(level, matter.court_code);
  const out: Remedy[] = [];
  for (const r of opts.rules || LIMITATION_RULES) {
    if (!applies(r.applies_to, level, type, outcome)) continue;
    const safeRaw = addDays(start, r.days);
    // The safe date never moves later: it is the strictest reading (only the outer date rolls).
    const safe = safeRaw;
    let outer: string | null = null;
    let outerRaw: string | null = null;
    let copyDays = 0;
    let copyNote: string | undefined;
    if (r.excludes_copy_time) {
      const ex = copyExclusion(start, safeRaw, copy);
      copyDays = ex.days;
      copyNote = ex.note;
      if (ex.known) {
        outerRaw = addDays(safeRaw, ex.days);
        outer = r.roll_holiday ? nextOpenDay(cal, outerRaw).date : outerRaw;
      }
    } else {
      copyNote = 'No copy time is excluded for this remedy.';
    }
    const gap = calendarGap(cal, outer || safe);
    out.push({
      rule: r.id, remedy: r.remedy, forum: r.forum, days: r.days, from: r.from, start,
      safe_date: safe, ...(safe !== safeRaw ? { safe_rolled_from: safeRaw } : {}),
      outer_date: outer, ...(outer && outerRaw && outer !== outerRaw ? { outer_rolled_from: outerRaw } : {}),
      copy_days_excluded: copyDays, ...(copyNote ? { copy_note: copyNote } : {}),
      excludes_copy_time: r.excludes_copy_time, roll_holiday: r.roll_holiday,
      source: r.source, verified: r.verified, flag: r.flag, ...(r.note ? { note: r.note } : {}),
      calendar: cal.key, ...(gap ? { calendar_gap: gap } : {}), label: LISA_CALC_LABEL,
    });
  }
  return out.sort((a, b) => a.safe_date.localeCompare(b.safe_date) || a.rule.localeCompare(b.rule));
}

// ── Follow-ups offered ─────────────────────────────────────────────────────

export interface OfferedFollowup {
  rule: string;
  kind: FollowupKind;
  title: string;
  detail: string;
  /** Suggested due date; null when it starts when the advocate sets it up (a caveat) or a date is missing. */
  due: string | null;
  due_note?: string;
  source: string;
  verified: Verified;
  flag: string;
  label: string;
}

export function computeFollowups(matter: MatterLike, outcome: OutcomeLike, copy?: CopyLike | null, opts: { today?: string } = {}): OfferedFollowup[] {
  const start = day(outcome?.decided_on);
  if (!start || !outcome?.disposal || !outcome?.result) return [];
  const level = courtLevelOf(matter, outcome);
  const type = caseTypeOf(matter, outcome);
  const receipt = day(copy?.received_on);
  const complianceRule = FOLLOWUP_RULES.find((r) => r.id === 'compliance')!;
  const complianceDue = addPeriod(receipt || start, complianceRule.period);
  const out: OfferedFollowup[] = [];
  for (const r of FOLLOWUP_RULES) {
    if (!applies(r.applies_to, level, type, outcome)) continue;
    let due: string | null = null;
    let note: string | undefined;
    if (r.from === 'judgment') due = addPeriod(start, r.period);
    else if (r.from === 'receipt') { due = complianceDue; if (!receipt) note = 'Counted from the judgment date until the date the order was received is added.'; }
    else if (r.from === 'compliance') due = addPeriod(complianceDue, r.period);
    else if (opts.today) due = addPeriod(opts.today, r.period);
    else note = 'Starts when it is set up.';
    out.push({ rule: r.id, kind: r.kind, title: r.title, detail: r.detail, due, ...(note ? { due_note: note } : {}), source: r.source, verified: r.verified, flag: r.flag, label: LISA_CALC_LABEL });
  }
  return out;
}

/** A short line for a remedy deadline: "Safe date 19 Nov 2026; outer date 3 Dec 2026 (14 days of copy time excluded)". */
export function remedyDueText(r: Pick<Remedy, 'safe_date' | 'outer_date' | 'copy_days_excluded' | 'excludes_copy_time'>): string {
  const d = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (!r.excludes_copy_time) return `Safe date ${d(r.safe_date)} (no copy time is excluded for this remedy)`;
  const outer = r.outer_date ? `outer date ${d(r.outer_date)} (${r.copy_days_excluded} day${r.copy_days_excluded === 1 ? '' : 's'} of copy time excluded)` : 'outer date: add the certified copy dates';
  return `Safe date ${d(r.safe_date)}; ${outer}`.slice(0, 200);
}
