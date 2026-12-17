// The one table for the cause-list name matcher (round 2 spec 4), run against
// the engine's copy (engine/__tests__/causelist-normalise.test.ts) and the
// app's (__tests__/causelist-matcher.test.ts).
//
// Each row: a name the advocate gave, a name as the list prints it, and what
// the matcher must say: `certain` (an exact printed name the advocate gave or
// confirmed), `suggest` (a fuzzy match, with the lowest acceptable score and
// optionally the highest), or `none`.

export type Expect = { kind: 'certain' } | { kind: 'suggest'; min: number; max?: number } | { kind: 'none' };
export interface NameCase { why: string; given: string; printed: string; expect: Expect }

const certain: Expect = { kind: 'certain' };
const none: Expect = { kind: 'none' };
const suggest = (min: number, max?: number): Expect => ({ kind: 'suggest', min, max });

export const NAME_CASES: NameCase[] = [
  // Exact printed name (case, dots, spacing, unambiguous honorifics and role suffixes do not matter).
  { why: 'same printed name', given: 'K. Rama Rao', printed: 'K RAMA RAO', expect: certain },
  { why: 'dots without spaces', given: 'K. Rama Rao', printed: 'K.RAMA RAO', expect: certain },
  { why: 'SRI before the name', given: 'K. Rama Rao', printed: 'SRI K. RAMA RAO', expect: certain },
  { why: 'SMT before the name', given: 'P. Sita Devi', printed: 'SMT P SITA DEVI', expect: certain },
  { why: 'KUM before the name', given: 'A Lalitha', printed: 'KUM A LALITHA', expect: certain },
  { why: 'role suffix in brackets', given: 'K. Rama Rao', printed: 'K RAMA RAO (R2)', expect: certain },
  { why: 'government pleader suffix', given: 'R Anurag', printed: 'R ANURAG (GP)', expect: certain },
  { why: 'standing counsel suffix', given: 'R Anurag', printed: 'R ANURAG (SC FOR TSRTC)', expect: certain },
  { why: 'FOR suffix without brackets', given: 'K. Rama Rao', printed: 'K RAMA RAO FOR R2', expect: certain },
  { why: 'ADVOCATE after the name', given: 'K. Rama Rao', printed: 'K RAMA RAO ADVOCATE', expect: certain },

  // Honorifics that can also be initials (DR, MS, MR), anywhere: a suggestion, never certain.
  { why: 'DR before the name', given: 'K. Rama Rao', printed: 'DR. K. RAMA RAO', expect: suggest(0.95) },
  { why: 'DR after the name', given: 'K. Rama Rao', printed: 'K RAMA RAO DR', expect: suggest(0.95) },
  { why: 'MS before the name', given: 'K Sita Devi', printed: 'MS. K SITA DEVI', expect: suggest(0.95) },
  { why: 'MR before the name', given: 'K. Rama Rao', printed: 'MR K RAMA RAO', expect: suggest(0.95) },
  { why: 'MS as initials M and S', given: 'M.S. Rao Naidu', printed: 'MS RAO NAIDU', expect: suggest(0.95) },

  // Reordered names (surname first or last).
  { why: 'initial moved to the end', given: 'K. Rama Rao', printed: 'RAMA RAO K', expect: suggest(0.9, 0.99) },
  { why: 'surname first', given: 'Krishna Rao Modhalavalasa', printed: 'MODHALAVALASA KRISHNA RAO', expect: suggest(0.9, 0.99) },
  { why: 'initial last on the list', given: 'M. Krishna Rao', printed: 'KRISHNA RAO M', expect: suggest(0.9, 0.99) },

  // Joined and spaced names.
  { why: 'joined on the list', given: 'Venkata Ramana Rao', printed: 'VENKATARAMANA RAO', expect: suggest(0.9, 0.99) },
  { why: 'spaced on the list', given: 'K. Venkataramana', printed: 'K VENKATA RAMANA', expect: suggest(0.9, 0.99) },
  { why: 'three words run together', given: 'Rama Krishna Rao', printed: 'RAMAKRISHNARAO', expect: suggest(0.9, 0.99) },

  // Initials against full words, both ways.
  { why: 'initials on the profile, words on the list', given: 'K.V.R. Rao', printed: 'KOTA VENKATA RAMANA RAO', expect: suggest(0.85, 0.95) },
  { why: 'words on the profile, initials on the list', given: 'Kota Venkata Ramana Rao', printed: 'K.V.R. RAO', expect: suggest(0.85, 0.95) },
  { why: 'surname for an initial', given: 'K. Rama Rao', printed: 'KOTA RAMA RAO', expect: suggest(0.9, 0.99) },
  { why: 'run-together initials', given: 'K.V. Ramana', printed: 'KV RAMANA', expect: suggest(1) },

  // Dots and spacing.
  { why: 'dots and no spaces', given: 'K V Ramana', printed: 'K.V.RAMANA', expect: certain },
  { why: 'initials run together', given: 'K V Ramana', printed: 'KV RAMANA', expect: suggest(1) },

  // An extra or missing middle name.
  { why: 'extra middle name on the list', given: 'Kota Ramana Rao', printed: 'KOTA VENKATA RAMANA RAO', expect: suggest(0.7, 0.8) },
  { why: 'missing middle name on the list', given: 'Kota Venkata Ramana Rao', printed: 'KOTA RAMANA RAO', expect: suggest(0.7, 0.8) },
  { why: 'missing initial on the list', given: 'K. Rama Rao', printed: 'RAMA RAO', expect: suggest(0.6, 0.7) },
  { why: 'extra initial on the list', given: 'K. Rama Rao', printed: 'K V RAMA RAO', expect: suggest(0.7, 0.8) },

  // Transliteration variants: matched, at a lower score than the same spelling.
  { why: 'Venkat for Venkata', given: 'Venkata Ramana Rao', printed: 'VENKAT RAMANA RAO', expect: suggest(0.9, 0.95) },
  { why: 'Laxmi for Lakshmi', given: 'P. Lakshmi Devi', printed: 'P LAXMI DEVI', expect: suggest(0.9, 0.95) },
  { why: 'Srinivasa for Srinivas', given: 'G. Srinivas', printed: 'G SRINIVASA', expect: suggest(0.85, 0.95) },
  { why: 'Sreenivas for Srinivas', given: 'G. Srinivas Reddy', printed: 'G SREENIVAS REDDY', expect: suggest(0.9, 0.95) },
  { why: 'Sathya for Satya', given: 'Satya Narayana', printed: 'SATHYA NARAYANA', expect: suggest(0.85, 0.95) },
  { why: 'Chowdary for Choudary', given: 'N. Ravi Choudary', printed: 'N RAVI CHOWDARY', expect: suggest(0.9, 0.95) },
  { why: 'Reddi for Reddy', given: 'V Ram Mohan Reddy', printed: 'V RAM MOHAN REDDI', expect: suggest(0.9, 0.96) },

  // Not the same person.
  { why: 'another initial', given: 'K. Rama Rao', printed: 'P RAMA RAO', expect: none },
  { why: 'another first name', given: 'Rama Rao', printed: 'RAMESH RAO', expect: none },
  { why: 'initials only', given: 'K R', printed: 'K R', expect: none },
  { why: 'one word in common', given: 'K. Rama Rao', printed: 'S RAO', expect: none },
  { why: 'two names missing', given: 'Kota Venkata Ramana Rao', printed: 'RAMANA RAO', expect: none },
  { why: 'an office, not a person', given: 'K. Rama Rao', printed: 'GP FOR REVENUE', expect: none },
  { why: 'different surname word', given: 'K. Rama Rao', printed: 'K RAMA NAIDU', expect: none },
];
