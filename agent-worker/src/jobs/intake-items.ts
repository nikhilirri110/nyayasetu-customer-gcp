/**
 * Pure helpers for intake citations + actionable artifacts (unified-intake
 * spec 2026-07-17). No PocketBase, no LLM — see intake.ts for persistence.
 *
 * - resolveCitation: match a model-supplied verbatim quote to the transcript
 *   segment that contains it, enriching to {quote, timestamp, segmentIndex}.
 * - deriveIntakeItems: turn the structured summary's actionable sections into
 *   flat intake_items records (deadline / task / follow_up / party).
 */
import type { z } from 'zod';
import type { summarySchema, TranscriptSegment } from './intake-content.js';

type Summary = z.infer<typeof summarySchema>;

export interface ResolvedCitation {
  quote: string;
  timestamp?: number;
  segmentIndex?: number;
}

export type IntakeItemType = 'deadline' | 'task' | 'follow_up' | 'party';

export interface NewIntakeItem {
  sessionId: string;
  caseId: string;
  userId: string;
  type: IntakeItemType;
  title: string;
  detail: string;
  status: 'open';
  dueDate: string;
  citation: ResolvedCitation | null;
  order: number;
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Resolve a raw citation (just a verbatim `quote` from the model) to the
 * transcript segment containing it. Returns undefined when the quote is empty
 * or can't be located — citations are best-effort. Matching is whitespace- and
 * case-insensitive substring; if no single segment contains the whole quote we
 * fall back to the segment sharing the longest word-prefix of the quote.
 */
export function resolveCitation(
  raw: { quote?: string } | undefined | null,
  segments: TranscriptSegment[],
): ResolvedCitation | undefined {
  const quote = raw?.quote?.trim();
  if (!quote) return undefined;
  const needle = normalize(quote);
  if (!needle) return undefined;

  // Exact (normalized) substring within a single segment.
  for (let i = 0; i < segments.length; i++) {
    if (normalize(segments[i].text).includes(needle)) {
      return { quote, timestamp: segments[i].timestamp, segmentIndex: i };
    }
  }

  // Fallback: the segment sharing the longest leading run of the quote's words.
  const words = needle.split(' ');
  let best = { index: -1, score: 0 };
  for (let i = 0; i < segments.length; i++) {
    const hay = normalize(segments[i].text);
    let score = 0;
    for (const w of words) {
      if (w.length > 2 && hay.includes(w)) score++;
    }
    if (score > best.score) best = { index: i, score };
  }
  // Require at least half the meaningful words to match to avoid false anchors.
  const meaningful = words.filter((w) => w.length > 2).length || 1;
  if (best.index >= 0 && best.score >= Math.max(2, Math.ceil(meaningful / 2))) {
    return { quote, timestamp: segments[best.index].timestamp, segmentIndex: best.index };
  }

  // Quote didn't resolve to a location, but keep the verbatim text itself.
  return { quote };
}

/** Best-effort parse of a freeform date phrase to an ISO date; else the raw phrase. */
export function parseDueDate(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDate) {
    const [, y, m, d] = isoDate;
    const parsedDate = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (
      parsedDate.getUTCFullYear() === Number(y) &&
      parsedDate.getUTCMonth() === Number(m) - 1 &&
      parsedDate.getUTCDate() === Number(d) &&
      Number(y) >= 2020 &&
      Number(y) <= 2100
    ) return trimmed;
  }
  const t = Date.parse(trimmed);
  if (Number.isNaN(t)) return trimmed; // keep "next month" / "within 2 years" as-is
  const parsed = new Date(t);
  // V8 parses year-less phrases like "March 5" as 2001 — an implausible year
  // means the phrase didn't really carry one, so keep it verbatim rather than
  // render a filing deadline as decades overdue.
  // Freeform dates are parsed in local time; retain the written calendar day.
  const year = parsed.getFullYear();
  if (year < 2020 || year > 2100) return trimmed;
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Enrich every citation in a summary in place-style (returns a new summary) by
 * resolving each `citation.quote` against the transcript. Sections without
 * citations are left untouched.
 */
export function resolveSummaryCitations(summary: Summary, segments: TranscriptSegment[]): Summary {
  const withCite = <T extends { citation?: { quote?: string } }>(arr: T[] | undefined): T[] =>
    (arr ?? []).map((x) => {
      const resolved = resolveCitation(x.citation, segments);
      return resolved ? { ...x, citation: resolved } : { ...x, citation: undefined };
    });

  return {
    ...summary,
    opposingParties: withCite(summary.opposingParties),
    witnesses: withCite(summary.witnesses),
    facts: { ...summary.facts, timeline: withCite(summary.facts?.timeline) },
    legalIssues: withCite(summary.legalIssues),
    missingInformation: withCite(summary.missingInformation),
    nextSteps: withCite(summary.nextSteps),
    deadlines: withCite(summary.deadlines),
  } as Summary;
}

/**
 * Flatten the summary's actionable sections into intake_items rows. Citations
 * are expected to already be resolved (call resolveSummaryCitations first).
 */
export function deriveIntakeItems(
  summary: Summary,
  ids: { sessionId: string; caseId: string; userId: string },
): NewIntakeItem[] {
  const items: NewIntakeItem[] = [];
  const base = { ...ids, status: 'open' as const };
  const cite = (c: unknown): ResolvedCitation | null =>
    c && typeof c === 'object' && 'quote' in (c as object) ? (c as ResolvedCitation) : null;

  (summary.deadlines ?? []).forEach((d, i) => {
    items.push({
      ...base,
      type: 'deadline',
      title: d.deadline,
      detail: d.consequence ?? '',
      dueDate: parseDueDate(d.date),
      citation: cite(d.citation),
      order: i,
    });
  });

  (summary.nextSteps ?? []).forEach((s, i) => {
    items.push({
      ...base,
      type: 'task',
      title: s.action,
      detail: [s.priority, s.assignee].filter(Boolean).join(' · '),
      dueDate: '',
      citation: cite(s.citation),
      order: i,
    });
  });

  (summary.missingInformation ?? []).forEach((m, i) => {
    items.push({
      ...base,
      type: 'follow_up',
      title: m.item,
      detail: [m.importance, m.question].filter(Boolean).join(' · '),
      dueDate: '',
      citation: cite(m.citation),
      order: i,
    });
  });

  (summary.opposingParties ?? []).forEach((p, i) => {
    items.push({
      ...base,
      type: 'party',
      title: p.name,
      detail: [p.role, p.details].filter(Boolean).join(' · '),
      dueDate: '',
      citation: cite(p.citation),
      order: i,
    });
  });

  (summary.witnesses ?? []).forEach((w, i) => {
    items.push({
      ...base,
      type: 'party',
      title: w.name,
      detail: ['Witness', w.role, w.contact].filter(Boolean).join(' · '),
      dueDate: '',
      citation: cite(w.citation),
      order: (summary.opposingParties?.length ?? 0) + i,
    });
  });

  return items;
}
