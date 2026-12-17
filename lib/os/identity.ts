// The advocate's identity on the India site (spec 3): names as printed on
// cause lists, identity numbers in any format with a normalised copy, the
// courts they practise in and the mobile number court portals send OTPs to.
// Pure: the identity route, the settings and onboarding screens share it.

export type AdvocateIdKind = 'enrolment' | 'tshc_code' | 'aphc_code' | 'other';
export const ADVOCATE_ID_KINDS: AdvocateIdKind[] = ['enrolment', 'tshc_code', 'aphc_code', 'other'];
export const ADVOCATE_ID_LABEL: Record<AdvocateIdKind, string> = {
  enrolment: 'Bar Council enrolment number',
  tshc_code: 'Telangana High Court advocate code',
  aphc_code: 'AP High Court advocate code',
  other: 'Other',
};
export interface AdvocateId { kind: AdvocateIdKind; label?: string; value: string; norm: string }

export type PracticeCourtCode = 'TSHC' | 'APHC' | 'district';
export interface PracticeCourt { code: PracticeCourtCode; district?: string; name: string; primary: boolean }
export const PRACTICE_COURT_NAME: Record<Exclude<PracticeCourtCode, 'district'>, string> = { TSHC: 'Telangana High Court', APHC: 'AP High Court' };

/**
 * One identity number in one form: upper case, every separator a "/", a "/"
 * between the state letters and the number, leading zeros kept.
 * "ts 1234 2015", "TS-1234-2015", "TS1234/2015" and "TS/1234/2015" are one number.
 * The migration 1790003000_round2_core.js keeps an identical copy (normId).
 */
export function normaliseIdentity(v: string): string {
  return String(v || '').toUpperCase().trim()
    .replace(/([A-Z])(?=\d)/g, '$1/')
    .replace(/[\s._,:;\\|-]+/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '');
}

/** Letters, digits and the usual separators; 1 to 60 characters. */
export const validIdentityValue = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 ./\\_,:;|-]{0,59}$/.test(String(v || '').trim());

/** The state, number and year of an enrolment number ("TS/1234/2015"), when it reads as one. */
export function parseEnrolment(v: string): { state: string; number: string; year: string } | null {
  const m = normaliseIdentity(v).match(/^(?:([A-Z]{2,4})\/)?(\d{1,6})\/(\d{4})$/);
  return m ? { state: m[1] || '', number: m[2], year: m[3] } : null;
}

const cap = (w: string) => (w.length === 1 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

/**
 * Spellings to offer for "Name as printed on cause lists", from the profile
 * name: as written, initials last and first, and the initials form.
 * "T Hemanth Kumar" -> "T Hemanth Kumar", "Hemanth Kumar T", "T. Hemanth Kumar", "T.H. Kumar".
 */
export function causelistNameSuggestions(name: string): string[] {
  const words = String(name || '').replace(/[^A-Za-z.\s]/g, ' ').split(/[\s.]+/).filter(Boolean).map(cap);
  const longs = words.filter((w) => w.length > 1);
  const inits = words.filter((w) => w.length === 1);
  if (!longs.length) return [];
  const out: string[] = [];
  const push = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t); };
  push(words.join(' '));
  if (inits.length) {
    push(`${longs.join(' ')} ${inits.join(' ')}`);
    push(`${inits.map((i) => `${i}.`).join('')} ${longs.join(' ')}`);
  } else if (longs.length > 1) {
    // "Hemanth Kumar Tadepalli" -> "T. Hemanth Kumar" (surname first as an initial), "Hemanth Kumar T".
    const last = longs[longs.length - 1];
    const rest = longs.slice(0, -1);
    push(`${last[0]}. ${rest.join(' ')}`);
    push(`${rest.join(' ')} ${last[0]}`);
  }
  // Initials form: every word but the last as an initial ("T.H. Kumar").
  const all = [...inits, ...longs];
  if (all.length > 1) push(`${all.slice(0, -1).map((w) => `${w[0]}.`).join('')} ${all[all.length - 1]}`);
  return out.slice(0, 6);
}

/** Courts in the order the advocate works them: the primary first, then as given; one primary at most. */
export function orderCourts(courts: PracticeCourt[]): PracticeCourt[] {
  let primarySeen = false;
  const marked = courts.map((c) => {
    const primary = c.primary && !primarySeen;
    if (primary) primarySeen = true;
    return { ...c, primary };
  });
  if (!primarySeen && marked.length) marked[0].primary = true;
  return [...marked.filter((c) => c.primary), ...marked.filter((c) => !c.primary)];
}
