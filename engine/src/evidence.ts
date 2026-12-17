// Citation service (plan §12.3): "No citation may be emitted unless it can
// be resolved to a source record and a supporting source span."
// Deterministic — no model involved. A model proposes a quote; this module
// proves (or refuses) that the exact words exist in that version of the source.
import type { Segment } from './extract.js';
import { segmentAt } from './extract.js';

export type MatchKind = 'exact' | 'normalized' | 'fuzzy' | 'unverified';

export interface Resolution {
  match: MatchKind;
  start: number;
  end: number;
  locator: string;
  page?: number;
  quote: string;          // the text as it actually appears in the source
  corrected_locator: boolean;
}

/** Normalize for comparison while keeping a map back to original offsets. */
function normalizeWithMap(s: string): { norm: string; map: number[] } {
  let norm = '';
  const map: number[] = [];
  let lastSpace = true;
  for (let i = 0; i < s.length; i++) {
    let ch = s[i];
    if (/[‘’‚′`]/.test(ch)) ch = "'";
    else if (/[“”„″]/.test(ch)) ch = '"';
    else if (/[‐-―−]/.test(ch)) ch = '-';
    else if (ch === '§') ch = '§';
    if (/\s/.test(ch)) {
      if (lastSpace) continue;
      ch = ' ';
      lastSpace = true;
    } else lastSpace = false;
    norm += ch.toLowerCase();
    map.push(i);
  }
  return { norm, map };
}

function normalize(s: string): string {
  return normalizeWithMap(s).norm.trim();
}

const docCache = new Map<string, { norm: string; map: number[] }>();
function normalizedDoc(text: string) {
  let d = docCache.get(text);
  if (!d) {
    d = normalizeWithMap(text);
    if (docCache.size > 64) docCache.delete(docCache.keys().next().value as string);
    docCache.set(text, d);
  }
  return d;
}

/** Start of the sentence containing `offset` (looks back at most `max` chars).
 * Page breaks split sentences, and a running header can sit in the middle. */
export function sentenceStart(text: string, offset: number, max = 400): number {
  const from = Math.max(0, offset - max);
  const before = text.slice(from, offset);
  let cut = -1;
  const re = /[.?!;]["'”’)\]]?\s+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(before))) cut = m.index + m[0].length;
  if (cut >= 0) return from + cut;
  return from === 0 ? 0 : offset; // no boundary in reach: leave the quote as is
}

const NEGATION = /\b(?:not|never|no|neither|nor|without|unless|except|cannot|none|nothing|failed to)\b|n't\b/i;
const PAGE_FURNITURE = /^.*\bPage\s+\d+\s+of\s+\d+\b.*$/gim;

/** A quote that drops a negation from earlier in its own sentence (often across
 * a page break: "the system never | classified her as a pedestrian") states
 * the opposite of the record. Extend such quotes back to the sentence start. */
export function guardNegation(text: string, start: number): number {
  const lead = sentenceStart(text, start);
  if (lead >= start) return start;
  const between = text.slice(lead, start).replace(PAGE_FURNITURE, ' ');
  return NEGATION.test(between) ? lead : start;
}

export function resolveQuote(text: string, segments: Segment[], quoteIn: string, claimedLocator?: string): Resolution {
  const quote = quoteIn.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
  const fail: Resolution = { match: 'unverified', start: -1, end: -1, locator: claimedLocator || '', quote, corrected_locator: false };
  if (quote.length < 8) return fail;

  const finish = (startIn: number, end: number, match: MatchKind): Resolution => {
    const start = guardNegation(text, startIn);
    const seg = segmentAt(segments, start);
    const locator = seg?.locator || claimedLocator || '';
    return {
      match,
      start,
      end,
      locator,
      page: seg?.page,
      quote: text.slice(start, end),
      corrected_locator: !!claimedLocator && !!seg && normLoc(claimedLocator) !== normLoc(seg.locator),
    };
  };

  // 1. exact
  const exact = text.indexOf(quote);
  if (exact >= 0) return finish(exact, exact + quote.length, 'exact');

  // 2. normalized (quotes, dashes, whitespace, case)
  const doc = normalizedDoc(text);
  const nq = normalize(quote);
  const ni = doc.norm.indexOf(nq);
  if (ni >= 0) {
    const start = doc.map[ni];
    const end = doc.map[ni + nq.length - 1] + 1;
    return finish(start, end, 'normalized');
  }

  // 3. elided quotes ("… …"): every fragment must appear, in order, close together
  const parts = nq.split(/\s*(?:\.\.\.|…|\[\.\.\.\])\s*/).filter((p) => p.length >= 12);
  if (parts.length >= 2) {
    let cursor = 0, first = -1, lastEnd = -1, ok = true;
    for (const p of parts) {
      const idx = doc.norm.indexOf(p, cursor);
      if (idx < 0 || (first >= 0 && idx - cursor > 1500)) { ok = false; break; }
      if (first < 0) first = idx;
      lastEnd = idx + p.length;
      cursor = lastEnd;
    }
    if (ok && first >= 0) return finish(doc.map[first], doc.map[lastEnd - 1] + 1, 'fuzzy');
  }

  // 4. near-verbatim: token window with ≥92% token agreement (minor transcription noise)
  const qTokens = nq.split(' ').filter(Boolean);
  if (qTokens.length >= 6) {
    const dTokens: { t: string; at: number }[] = [];
    const reTok = /\S+/g;
    let mt: RegExpExecArray | null;
    while ((mt = reTok.exec(doc.norm))) dTokens.push({ t: mt[0], at: mt.index });
    const want = new Map<string, number>();
    for (const t of qTokens) want.set(t, (want.get(t) || 0) + 1);
    const w = qTokens.length;
    let best = 0, bestAt = -1;
    for (let i = 0; i + w <= dTokens.length; i++) {
      if (dTokens[i].t !== qTokens[0] && dTokens[i + w - 1]?.t !== qTokens[w - 1]) continue;
      const have = new Map(want);
      let hit = 0;
      for (let j = 0; j < w; j++) {
        const t = dTokens[i + j].t;
        const c = have.get(t) || 0;
        if (c > 0) { hit++; have.set(t, c - 1); }
      }
      const score = hit / w;
      if (score > best) { best = score; bestAt = i; }
    }
    if (best >= 0.92 && bestAt >= 0) {
      const sN = dTokens[bestAt].at;
      const last = dTokens[bestAt + w - 1];
      const eN = last.at + last.t.length;
      return finish(doc.map[sN], doc.map[eN - 1] + 1, 'fuzzy');
    }
  }
  return fail;
}

function normLoc(l: string) {
  return l.replace(/^(section|sec\.?|§)\s*/i, '').replace(/\s+/g, '').toLowerCase();
}

/** Tokens like [[E:abc123]] inside Nyaya Setu-written markdown. */
export const CITATION_TOKEN = /\[\[E:([a-z0-9]{6,20})\]\]/g;
