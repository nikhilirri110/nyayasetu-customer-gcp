// Small pure helpers for the workflow jobs (tested in engine/__tests__/workflow.test.ts).
import { COUNTRY } from '../country.js';

/** Does the quote appear in the text (whitespace and case relaxed)? */
export function quoteFound(text: string, quote: string): boolean {
  const n = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
  const q = n(quote);
  return q.length >= 3 && n(text).includes(q);
}

/**
 * A deadline or task title a lawyer can scan: the model sometimes appends its
 * own commentary ("Signing (date referred to but not given; ...)"). Keep the
 * label; the rest goes to the proposal's rationale so nothing is lost.
 */
export function shortTitle(s: string, max = 80): { title: string; detail: string } {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  let title = t, detail = '';
  // " (" or ";" starts commentary; "CS(OS) 412/2025" is a case number, not a note.
  const m = /^(.{4,}?)\s*(?:\s\(|;|\s-\s|\s–\s)\s*(.+)$/.exec(t);
  if (m) { title = m[1].trim(); detail = m[2].replace(/\)\s*$/, '').trim(); }
  if (title.length > max) {
    const cut = title.slice(0, max - 1);
    title = `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : cut.length).replace(/[\s,;:.]+$/, '')}…`;
    detail = t;
  }
  return { title, detail };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Best effort: "14 October 2026", "October 14", "14.10.2026", "2026-10-14" -> YYYY-MM-DD; '' when unsure. */
export function parseDueText(s: string, ref: Date, country: string = COUNTRY.code): string {
  const t = s.toLowerCase();
  let m = t.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/);
  // India and most of the world write day first; the US site writes month first.
  if (m) return country === 'US' ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\.?,?\s*(20\d{2})?\b/);
  if (m && MONTHS.includes(m[2].slice(0, 3))) return iso(m[3] ? +m[3] : yearFor(ref, MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[1]), MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[1]);
  m = t.match(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(20\d{2})?\b/);
  if (m && MONTHS.includes(m[1].slice(0, 3))) return iso(m[3] ? +m[3] : yearFor(ref, MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2]), MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2]);
  return '';
}
const iso = (y: number, mo: number, d: number) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '');
const yearFor = (ref: Date, mo: number, d: number) => { const y = ref.getUTCFullYear(); return Date.UTC(y, mo - 1, d) < ref.getTime() - 30 * 86400_000 ? y + 1 : y; };

/** Mask anything identifying that survived the model's redaction; returns what was removed. */
export function redactCard(body: string, identifiers: string[]): { body: string; removed: string[] } {
  let out = body;
  const removed: string[] = [];
  for (const raw of identifiers) {
    const id = raw.trim();
    if (id.length < 4) continue;
    const re = new RegExp(id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    if (re.test(out)) { out = out.replace(re, '[redacted]'); removed.push(id); }
  }
  // Case numbers and CNRs, whatever the matter.
  out = out.replace(/\b[A-Z]{4}\d{12}\b/g, (x) => { removed.push(x); return '[case number]'; });
  out = out.replace(/\b\d{1,7}\s*(?:\/|of)\s*(?:19|20)\d{2}\b/g, (x) => { removed.push(x); return '[case number]'; });
  return { body: out, removed: [...new Set(removed)] };
}
