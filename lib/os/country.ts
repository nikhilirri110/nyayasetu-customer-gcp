// One code base, one country per deployment. COUNTRY_CODE (US | IN, default US)
// is read at runtime on the server; the browser gets it from CountryProvider
// (components/os/country.tsx), which the (os) and setup layouts render from the
// server. Nothing here is a per-user toggle: a deployment is either the US site
// or the India site.
//
// The engine has its own profile (engine/src/country.ts) for prompts and legal
// research. Keep the two codes and names in step.

export type CountryCode = 'US' | 'IN';

export interface CountryProfile {
  code: CountryCode;
  /** "United States" | "India" */
  name: string;
  /** "US" | "Indian" */
  adjective: string;
  /** Pill on the matter header. */
  regionLabel: string;
  /** Hint under the data region on the new-matter form. */
  regionHint: string;
  locale: string;
  currency: 'USD' | 'INR';
  /** What the product calls a lawyer who signs off. */
  lawyer: string;
  jurisdictions: string[];
  practices: string[];
  matterTypes: string[];
  residencyOptions: string[];
  defaultResidency: string;
  /** The case law service Nyaya Setu searches for authority. */
  caseLaw: { name: string; host: string };
  /** Official statute source shown next to case law. */
  statutes: { name: string; host: string };
  /** Voice: speech language hints for Auto, in order of likelihood. */
  voiceHints: string[];
  /** Word exports. */
  pageSize: 'letter' | 'a4';
  privilegeBanner: string;
  /** What people on this site call a matter. Read through terms() or matterWord(). */
  terms: MatterTerms;
}

/**
 * The word for a matter on this site. The US site says "matter"; in India
 * people say "case", so the India site does. India also shows the court's own
 * case number (WP/1234/2026) on the same screens, so there the firm's internal
 * reference reads "File number" and "Case number" stays the court's.
 */
export interface MatterTerms {
  /** "matter" | "case" */
  matter: string;
  /** "matters" | "cases" */
  matters: string;
  /** "Matter" | "Case" */
  Matter: string;
  /** "Matters" | "Cases" */
  Matters: string;
  /** The firm's own number for a matter: "matter number" | "file number". */
  matterNumber: string;
  /** "Matter number" | "File number" */
  MatterNumber: string;
  /** Short form in exported documents: "Matter No." | "File No." */
  matterNo: string;
}

export const US_TERMS: MatterTerms = {
  matter: 'matter',
  matters: 'matters',
  Matter: 'Matter',
  Matters: 'Matters',
  matterNumber: 'matter number',
  MatterNumber: 'Matter number',
  matterNo: 'Matter No.',
};

export const IN_TERMS: MatterTerms = {
  matter: 'case',
  matters: 'cases',
  Matter: 'Case',
  Matters: 'Cases',
  matterNumber: 'file number',
  MatterNumber: 'File number',
  matterNo: 'File No.',
};

const US: CountryProfile = {
  code: 'US',
  name: 'United States',
  adjective: 'US',
  regionLabel: 'US region',
  regionHint: 'Matter data is stored and processed in the United States.',
  locale: 'en-US',
  currency: 'USD',
  lawyer: 'attorney',
  jurisdictions: ['Delaware', 'New York', 'California', 'Texas', 'Federal', 'England & Wales', 'Singapore'],
  practices: ['Corporate / M&A', 'Private equity', 'Venture / growth equity', 'Finance', 'Commercial contracts', 'Litigation', 'Regulatory', 'Real estate', 'Employment', 'Immigration', 'Personal injury'],
  matterTypes: ['Buy-side acquisition', 'Sell-side acquisition', 'Merger', 'Minority investment', 'Financing', 'Contract portfolio review', 'Regulatory review', 'Dispute', 'Personal injury claim', 'Immigration petition', 'Removal defense', 'Other'],
  residencyOptions: ['United States', 'United States single-region', 'No residency restriction'],
  defaultResidency: 'United States',
  caseLaw: { name: 'CourtListener', host: 'courtlistener.com' },
  statutes: { name: 'eCFR', host: 'ecfr.gov' },
  voiceHints: ['en-US'],
  pageSize: 'letter',
  privilegeBanner: 'PRIVILEGED AND CONFIDENTIAL | ATTORNEY WORK PRODUCT | DRAFT',
  terms: US_TERMS,
};

const IN: CountryProfile = {
  code: 'IN',
  name: 'India',
  adjective: 'Indian',
  regionLabel: 'India',
  regionHint: 'This is the India site: cases are Indian cases, stored in India.',
  locale: 'en-IN',
  currency: 'INR',
  lawyer: 'lawyer',
  jurisdictions: ['India', 'Delhi', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'Telangana', 'Gujarat', 'West Bengal', 'Singapore', 'England & Wales'],
  practices: ['Corporate / M&A', 'Private equity', 'Venture / growth equity', 'Banking & finance', 'Commercial contracts', 'Litigation', 'Arbitration', 'Insolvency (IBC)', 'Regulatory', 'Real estate', 'Employment', 'Intellectual property', 'Tax'],
  matterTypes: ['Buy-side acquisition', 'Sell-side acquisition', 'Scheme of arrangement', 'Minority investment', 'Financing', 'Contract portfolio review', 'Regulatory review', 'Dispute', 'Arbitration', 'Writ petition', 'Insolvency (CIRP)', 'Other'],
  residencyOptions: ['India', 'India single-region', 'No residency restriction'],
  defaultResidency: 'India',
  caseLaw: { name: 'Indian Kanoon', host: 'indiankanoon.org' },
  statutes: { name: 'India Code', host: 'indiacode.nic.in' },
  voiceHints: ['en-IN', 'hi-IN', 'te-IN'],
  pageSize: 'a4',
  privilegeBanner: 'PRIVILEGED AND CONFIDENTIAL | LEGAL ADVICE | DRAFT',
  terms: IN_TERMS,
};

export const COUNTRIES: Record<CountryCode, CountryProfile> = { US, IN };

/** "IN", "in", "IND", "India" -> IN; unset -> US; anything else throws. */
export function parseCountry(raw: string | undefined | null): CountryCode {
  const v = (raw || '').trim().toUpperCase();
  if (!v || v === 'US' || v === 'USA' || v === 'UNITED STATES') return 'US';
  if (v === 'IN' || v === 'IND' || v === 'INDIA') return 'IN';
  throw new Error(`COUNTRY_CODE "${raw}" is not supported. Use US or IN.`);
}

// Deployment wide, so a module value is correct on the server (same for every
// request) and in the browser (set once by CountryProvider before its children
// render). Read it through country() at use time, never into a module constant.
let current: CountryCode = typeof window === 'undefined' ? parseCountry(process.env.COUNTRY_CODE) : 'US';

/** The country of this deployment. */
export function country(): CountryProfile {
  return COUNTRIES[current];
}

/** Server: the country from the environment. */
export function serverCountry(): CountryProfile {
  return COUNTRIES[parseCountry(process.env.COUNTRY_CODE)];
}

/** Browser only: called by CountryProvider. */
export function setCountry(code: CountryCode) {
  current = code;
}

/** "attorney" | "lawyer", capitalised when asked. */
export function lawyerWord(cap = false): string {
  const w = country().lawyer;
  return cap ? w[0].toUpperCase() + w.slice(1) : w;
}

/** This site's words for a matter: terms().matters, terms().Matter, terms().MatterNumber. */
export function terms(): MatterTerms {
  return country().terms;
}

/** "matter" | "case"; matterWord({ plural: true, cap: true }) is "Matters" | "Cases". */
export function matterWord(opts: { plural?: boolean; cap?: boolean } = {}): string {
  const t = country().terms;
  if (opts.cap) return opts.plural ? t.Matters : t.Matter;
  return opts.plural ? t.matters : t.matter;
}

/**
 * Text written with the US words, said in this site's words: "Open matter"
 * reads "Open case" in India and "Matter number" reads "File number". Only the
 * noun changes. Idioms ("no matter what", "what matters", "subject matter") and
 * anything in quotes (a document or matter name inside an activity summary)
 * stay as written. On the US site the text comes back unchanged.
 */
export function matterText(text: string, t: MatterTerms = country().terms): string {
  if (!text || t.matter === 'matter') return text;
  // Quoted spans (straight or curly) are names, not prose.
  return text.split(/("[^"\n]*"|“[^”\n]*”)/).map((part, i) => (i % 2 ? part : reword(part, t))).join('');
}

const IDIOM = /\b(?:no matter|subject matter|what matters|matters most|(?:it|this|that|which|really|still) matters|matter of (?:law|fact|course|time|record|days|weeks|minutes|hours|urgency|principle))\b/gi;
const NOUN = /(?<![\w\-/.@#$:])(matters?|Matters?|MATTERS?)(\s(?:number|No\.))?(?![\w\-/@=~(]|[.:]\w)/g;

function reword(text: string, t: MatterTerms): string {
  const kept: string[] = [];
  const masked = text.replace(IDIOM, (m) => `\u0000${kept.push(m) - 1}\u0000`);
  const out = masked.replace(NOUN, (_m, w: string, num: string | undefined) => {
    const upper = w === w.toUpperCase();
    if (num && w.length === 6) {
      if (num.endsWith('No.')) return upper ? t.matterNo.toUpperCase() : t.matterNo;
      const v = w[0] === 'M' ? t.MatterNumber : t.matterNumber;
      return upper ? v.toUpperCase() : v;
    }
    const v = w.length === 6 ? t.matter : t.matters;
    const said = upper ? v.toUpperCase() : w[0] === 'M' ? v[0].toUpperCase() + v.slice(1) : v;
    return said + (num || '');
  });
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)]);
}

/** Name of the service a source URL points at, for "Open on ..." links. */
export function sourceName(url: string | undefined): string {
  if (!url) return 'Source';
  const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
  for (const c of Object.values(COUNTRIES)) {
    if (host.endsWith(c.caseLaw.host)) return c.caseLaw.name;
    if (host.endsWith(c.statutes.host)) return c.statutes.name;
  }
  return host.replace(/^www\./, '') || 'Source';
}
