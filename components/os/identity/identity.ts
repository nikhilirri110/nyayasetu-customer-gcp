// Advocate identity (spec section 3): spellings of the name as cause lists
// print it, identity numbers in any format, the courts the advocate practises
// in. Pure helpers shared by the first sign-in step and Settings.
import type { AdvocateId, AdvocateIdKind, IdentityUser, PractiseCourt } from '@/components/os/round2-types';

export const ID_KIND_LABEL: Record<AdvocateIdKind, string> = {
  enrolment: 'Bar Council enrolment number',
  tshc_code: 'Telangana High Court advocate code',
  aphc_code: 'AP High Court advocate code',
  other: 'Other',
};

export const ID_PLACEHOLDER: Record<AdvocateIdKind, string> = {
  enrolment: 'TS/1234/2015',
  tshc_code: 'Advocate code',
  aphc_code: 'Advocate code',
  other: 'Number',
};

/** Telangana and Andhra Pradesh districts, for district courts (free text is allowed too). */
export const DISTRICTS: Record<'TS' | 'AP', string[]> = {
  TS: ['Adilabad', 'Bhadradri Kothagudem', 'Hanumakonda', 'Hyderabad', 'Jagtial', 'Jangaon', 'Jayashankar Bhupalpally', 'Jogulamba Gadwal', 'Kamareddy', 'Karimnagar', 'Khammam', 'Kumuram Bheem Asifabad', 'Mahabubabad', 'Mahabubnagar', 'Mancherial', 'Medak', 'Medchal Malkajgiri', 'Mulugu', 'Nagarkurnool', 'Nalgonda', 'Narayanpet', 'Nirmal', 'Nizamabad', 'Peddapalli', 'Rajanna Sircilla', 'Ranga Reddy', 'Sangareddy', 'Siddipet', 'Suryapet', 'Vikarabad', 'Wanaparthy', 'Warangal', 'Yadadri Bhuvanagiri'],
  AP: ['Alluri Sitharama Raju', 'Anakapalli', 'Anantapur', 'Annamayya', 'Bapatla', 'Chittoor', 'East Godavari', 'Eluru', 'Guntur', 'Kakinada', 'Konaseema', 'Krishna', 'Kurnool', 'Nandyal', 'NTR', 'Palnadu', 'Parvathipuram Manyam', 'Prakasam', 'Sri Potti Sriramulu Nellore', 'Sri Sathya Sai', 'Srikakulam', 'Tirupati', 'Visakhapatnam', 'Vizianagaram', 'West Godavari', 'YSR Kadapa'],
};

export const HIGH_COURTS: { code: 'TSHC' | 'APHC'; name: string }[] = [
  { code: 'TSHC', name: 'Telangana High Court' },
  { code: 'APHC', name: 'AP High Court' },
];

const cap = (w: string) => (w.length <= 1 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase());

/** Words of a name, without dots or commas, each capitalised ("t.hemanth KUMAR" -> T, Hemanth, Kumar). */
export function nameWords(raw: string): string[] {
  return String(raw || '')
    .replace(/[.,]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z'-]/g, ''))
    .filter(Boolean)
    .map(cap);
}

const isInitial = (w: string) => w.length === 1;
const initialOf = (w: string) => `${w[0].toUpperCase()}.`;

/**
 * Spellings the cause lists may use for a profile name: as written, the last
 * word moved to the front ("T. Hemanth Kumar"), the first word moved to the end,
 * and the initials form with the last full word ("T.H. Kumar", "K.V.R. Rao").
 * Spellings already in `have` (any case, any dots) are left out.
 */
export function suggestSpellings(name: string, have: string[] = []): string[] {
  const words = nameWords(name);
  if (!words.length || !words.some((w) => !isInitial(w))) return [];
  // An initial takes a dot when a word follows it ("T. Hemanth Kumar", "Hemanth Kumar T").
  const show = (ws: string[]) => ws.map((w, i) => (isInitial(w) && i < ws.length - 1 ? initialOf(w) : w)).join(' ');
  const out: string[] = [show(words)];
  if (words.length > 1) {
    out.push(show([words[words.length - 1], ...words.slice(0, -1)]));
    if (!isInitial(words[0]) && !isInitial(words[words.length - 1])) out.push(show([...words.slice(1), words[0]]));
    // Initials form: every word but the last full word becomes an initial, initials first.
    let main = -1;
    for (let i = words.length - 1; i >= 0; i--) if (!isInitial(words[i])) { main = i; break; }
    const others = words.filter((_, i) => i !== main);
    const leading = others.filter(isInitial);
    const rest = others.filter((w) => !isInitial(w));
    if (others.length) out.push(`${[...leading, ...rest].map(initialOf).join('')} ${words[main]}`);
  }
  const key = (s: string) => nameWords(s).join(' ').toLowerCase();
  const seen = new Set(have.map(key));
  const res: string[] = [];
  for (const s of out) {
    const k = key(s);
    if (seen.has(k)) continue;
    seen.add(k);
    res.push(s);
  }
  return res;
}

/** An identity number as entered, normalised for matching: upper case, separators as "/", leading zeros kept. */
export function normaliseId(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .trim()
    .replace(/[\s\-_.,\\|:;]+/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

/** The ids as they will be saved: blank values dropped, each normalised, duplicates (same kind and number) once. */
export function cleanIds(ids: { kind: AdvocateIdKind; label?: string; value: string }[]): AdvocateId[] {
  const out: AdvocateId[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const value = String(id.value || '').trim();
    if (!value) continue;
    const norm = normaliseId(value);
    const key = `${id.kind}|${norm}`;
    if (!norm || seen.has(key)) continue;
    seen.add(key);
    const label = id.kind === 'other' ? String(id.label || '').trim() : undefined;
    out.push(label ? { kind: id.kind, label, value, norm } : { kind: id.kind, value, norm });
  }
  return out;
}

/**
 * The body POST /api/os/profile/identity takes, exactly (the server's schema
 * is strict): ids as {kind, label?, value} (the server normalises them),
 * courts as {code, district?, name, primary}.
 */
export function identityBody(v: { names: string[]; ids: AdvocateId[]; courts: PractiseCourt[]; mobile: string }) {
  return {
    names: v.names,
    advocate_ids: v.ids.map((i) => ({ kind: i.kind, ...(i.kind === 'other' && i.label ? { label: i.label } : {}), value: i.value })),
    courts: v.courts.map((c) => ({ code: c.code, ...(c.code === 'district' && c.district ? { district: c.district } : {}), name: c.name, primary: !!c.primary })),
    portal_mobile: v.mobile.trim(),
  };
}

/** Courts with exactly one primary (the first marked, else the first in the list). */
export function cleanCourts(courts: PractiseCourt[]): PractiseCourt[] {
  const list = courts.filter((c) => c.name.trim());
  const p = Math.max(0, list.findIndex((c) => c.primary));
  return list.map((c, i) => ({ ...c, name: c.name.trim(), primary: i === p }));
}

/** Primary first, the rest in the order the advocate added them. */
export const courtsInOrder = (courts: PractiseCourt[]) => [...courts].sort((a, b) => Number(b.primary) - Number(a.primary));

/** An Indian mobile number as typed is fine; we only check it looks like one. */
export function validMobile(raw: string): boolean {
  const d = String(raw || '').replace(/[\s()-]/g, '');
  return !d || /^(\+91)?[6-9]\d{9}$/.test(d) || /^\+\d{8,15}$/.test(d);
}

/** Saved identity in one place (the new fields, else what the earlier cause-list settings saved). */
export function savedIdentity(user: IdentityUser | null) {
  const names = Array.isArray(user?.causelist_names) ? user!.causelist_names! : [];
  let ids = Array.isArray(user?.advocate_ids) ? user!.advocate_ids! : [];
  if (!ids.length && user?.enrolment_no) ids = [{ kind: 'enrolment', value: user.enrolment_no, norm: normaliseId(user.enrolment_no) }];
  const courts = Array.isArray(user?.courts) ? user!.courts! : [];
  return { names, ids, courts, mobile: user?.portal_mobile || '' };
}

/** Done when the advocate gave at least a name, a number and a court. */
export function identityDone(user: IdentityUser | null): boolean {
  const s = savedIdentity(user);
  return s.names.length > 0 && s.ids.length > 0 && s.courts.length > 0;
}

/**
 * Show the first sign-in step: India site, the backend knows the field (the
 * migration is in), it was never shown, and the identity is not done yet.
 */
export function shouldPromptIdentity(user: IdentityUser | null, india: boolean): boolean {
  if (!india || !user) return false;
  if (!('identity_prompted_at' in user)) return false;
  return !user.identity_prompted_at && !identityDone(user);
}
