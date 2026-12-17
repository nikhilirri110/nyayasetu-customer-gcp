// One code base, one country per deployment: COUNTRY_CODE=US (default) or IN.
// The country sets how Nyaya Setu writes (law, spelling, currency, dates), which case
// law service it searches for authority and how Word exports look. The app has
// its own profile for the UI (lib/os/country.ts); keep the codes in step.
//
// US prompts are exactly what they were before this switch existed, so recorded
// fixtures still replay. India adds a jurisdiction rule to every model call
// (llm.ts) and swaps the few US-specific phrases below.

// Loads engine/.env first, so COUNTRY_CODE can live there too.
import './config.js';

export type CountryCode = 'US' | 'IN';

export interface CountryProfile {
  code: CountryCode;
  name: string;
  /** "a US" | "an Indian", for "a US law firm", "a US lawyer". */
  a: string;
  spelling: string;
  /** Appended to every model call's system prompt (empty for US). */
  rule: string;
  caseLaw: 'courtlistener' | 'indiankanoon';
  caseLawName: string;
  memoPrivilege: string;
  docxHeader: string;
  lawyer: string;
  pageSize: 'letter' | 'a4';
  /** AWS regions Bedrock may run in for this country (LLM_PROVIDER=bedrock). */
  awsRegions: RegExp;
  /** What people on this site call a matter (pushes, emails, exports). */
  terms: MatterTerms;
}

/**
 * The word for a matter. The US site says "matter"; in India people say
 * "case". India also has the court's own case number (WP/1234/2026), so there
 * the firm's internal number is the "file number". Same values as the app's
 * profile (lib/os/country.ts).
 */
export interface MatterTerms {
  matter: string;
  matters: string;
  Matter: string;
  Matters: string;
  matterNumber: string;
  MatterNumber: string;
  matterNo: string;
}

const US_TERMS: MatterTerms = { matter: 'matter', matters: 'matters', Matter: 'Matter', Matters: 'Matters', matterNumber: 'matter number', MatterNumber: 'Matter number', matterNo: 'Matter No.' };
const IN_TERMS: MatterTerms = { matter: 'case', matters: 'cases', Matter: 'Case', Matters: 'Cases', matterNumber: 'file number', MatterNumber: 'File number', matterNo: 'File No.' };

const US: CountryProfile = {
  code: 'US',
  name: 'United States',
  a: 'a US',
  spelling: 'US spelling',
  rule: '',
  caseLaw: 'courtlistener',
  caseLawName: 'CourtListener',
  memoPrivilege: 'Privileged & Confidential | Attorney Work Product',
  docxHeader: 'PRIVILEGED AND CONFIDENTIAL | ATTORNEY WORK PRODUCT | DRAFT',
  lawyer: 'attorney',
  pageSize: 'letter',
  awsRegions: /^us-/,
  terms: US_TERMS,
};

const IN: CountryProfile = {
  code: 'IN',
  name: 'India',
  a: 'an Indian',
  spelling: 'Indian English (British spelling)',
  rule: `

Jurisdiction: this Nyaya Setu deployment serves law firms in India. Unless the matter record says another law governs, apply Indian law and Indian practice, for example the Indian Contract Act 1872, the Companies Act 2013, SEBI regulations, FEMA 1999, the Insolvency and Bankruptcy Code 2016, the Arbitration and Conciliation Act 1996, the Specific Relief Act 1963, the Indian Stamp Act and state stamp laws, and the Digital Personal Data Protection Act 2023. Criminal procedure and evidence are now governed by the Bharatiya Nyaya Sanhita 2023, the Bharatiya Nagarik Suraksha Sanhita 2023 and the Bharatiya Sakshya Adhiniyam 2023 (in force from 1 July 2024); for events before that date name the old IPC, CrPC or Evidence Act provision as well. Courts and forums: the Supreme Court of India, the High Courts, NCLT and NCLAT, and the relevant tribunals. Never state a section number, case or regulation you are not sure of. Write in Indian English with British spelling (organisation, licence, judgement for opinions, judgment for court decisions). Give money in Indian rupees, for example INR 2,50,00,000 (INR 2.5 crore), unless the document uses another currency, and dates as 12 March 2025. Say lawyer, counsel or advocate, not attorney. On this site, call a matter a "case" in everything you say or write, including documents you draft (the firm's own matter number is its "file number"; a court's case number stays the case number). Tool names, field names and JSON keys stay as they are.`,
  caseLaw: 'indiankanoon',
  caseLawName: 'Indian Kanoon',
  memoPrivilege: 'Privileged & Confidential | Legal Advice',
  docxHeader: 'PRIVILEGED AND CONFIDENTIAL | LEGAL ADVICE | DRAFT',
  lawyer: 'lawyer',
  pageSize: 'a4',
  // Mumbai and Hyderabad. US regions stay allowed for firms that have not
  // turned on single-region processing (the policy engine fails closed for
  // those that have).
  awsRegions: /^(ap-south-|us-)/,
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

/** The deployment's country. Read once at start; a bad value stops the engine. */
export const COUNTRY: CountryProfile = COUNTRIES[parseCountry(process.env.COUNTRY_CODE)];

/** This site's words for a matter: terms().matters, terms().Matter, terms().MatterNumber. */
export function terms(): MatterTerms {
  return COUNTRY.terms;
}

/** "matter" | "case"; matterWord({ plural: true, cap: true }) is "Matters" | "Cases". */
export function matterWord(opts: { plural?: boolean; cap?: boolean } = {}): string {
  const t = COUNTRY.terms;
  if (opts.cap) return opts.plural ? t.Matters : t.Matter;
  return opts.plural ? t.matters : t.matter;
}

/**
 * Text written with the US words, said in this site's words ("Open matter" is
 * "Open case" in India). Idioms and quoted names stay as written. Same rules as
 * matterText in lib/os/country.ts.
 */
export function matterText(text: string, t: MatterTerms = COUNTRY.terms): string {
  if (!text || t.matter === 'matter') return text;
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
