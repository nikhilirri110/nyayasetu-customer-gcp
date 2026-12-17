// Phone numbers as people type them, per site: one rule for the whole app
// (forms in the browser, the matter form, the phone line, client calls).
// Pure, no I/O, safe in the browser. The engine keeps the same rule for what
// Nyaya Setu hears (engine/src/conversation.ts normalisePhone); __tests__/phone-numbers.test.ts
// holds the two to the same answers.
import { country, serverCountry, type CountryCode } from '../country';

/** E.164 ("+14352666669") or empty. Plivo sends numbers without the plus. */
export function normalizePhone(value: string): string {
  const digits = String(value || '').replace(/[^\d+]/g, '');
  const e164 = digits.startsWith('+') ? digits : `+${digits}`;
  return /^\+[1-9]\d{6,14}$/.test(e164) ? e164 : '';
}

/** "+14352666669" -> "+1 (435) 266-6669", "+919848012345" -> "+91 98480 12345"; others as given. */
export function formatPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 || '');
  if (m) return `+1 (${m[1]}) ${m[2]}-${m[3]}`;
  const i = /^\+91(\d{5})(\d{5})$/.exec(e164 || '');
  if (i) return `+91 ${i[1]} ${i[2]}`;
  return e164 || '';
}

/** The country calling code a site's numbers must carry. */
export const DIAL_PREFIX = { US: '+1', IN: '+91' } as const;

/**
 * A number as a person types it on this site, in E.164, or empty. On the India
 * site "98480 12345", "098480 12345" and "+91 98480 12345" are all
 * +919848012345; on the US site "(206) 555-0100" is +12065550100. Numbers of
 * another country are refused: the site's line only calls its own country.
 */
export function phoneForCountry(raw: string, country: 'US' | 'IN'): string {
  let s = String(raw || '').trim().replace(/[\s().-]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  const d = s.replace(/\D/g, '');
  let e164 = '';
  if (s.startsWith('+')) e164 = normalizePhone(s);
  else if (country === 'IN') {
    if (d.length === 10) e164 = `+91${d}`;
    else if (d.length === 11 && d.startsWith('0')) e164 = `+91${d.slice(1)}`;
    else if (d.length === 12 && d.startsWith('91')) e164 = `+${d}`;
  } else if (d.length === 10) e164 = `+1${d}`;
  else if (d.length === 11 && d.startsWith('1')) e164 = `+${d}`;
  e164 = normalizePhone(e164);
  if (country === 'IN') return /^\+91[1-9]\d{9}$/.test(e164) ? e164 : '';
  return /^\+1[2-9]\d{9}$/.test(e164) ? e164 : '';
}

/** This site's country: the server reads COUNTRY_CODE, the browser the CountryProvider's. */
const siteCode = (): CountryCode => (typeof window === 'undefined' ? serverCountry().code : country().code);

/** A number typed on this site, in E.164, or '' (the India site takes Indian numbers, the US site US ones). */
export function sitePhone(raw: string, code: CountryCode = siteCode()): string {
  return phoneForCountry(raw, code);
}
