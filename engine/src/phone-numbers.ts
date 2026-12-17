// Phone numbers as people say or type them, per site: the India site keeps
// Indian numbers (+91), the US site US numbers (+1). The app's rule
// (lib/os/phone/numbers.ts phoneForCountry) line for line;
// __tests__/phone-numbers.test.ts holds the two copies to the same answers.
import type { CountryCode } from './country.js';

function normalizePhone(value: string): string {
  const digits = String(value || '').replace(/[^\d+]/g, '');
  const e164 = digits.startsWith('+') ? digits : `+${digits}`;
  return /^\+[1-9]\d{6,14}$/.test(e164) ? e164 : '';
}

/** "98480 12345", "098480 12345", "+91 98480 12345" -> +919848012345 on the India site; "(206) 555-0100" -> +12065550100 on the US site; else ''. */
export function phoneForCountry(raw: string, country: CountryCode): string {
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
