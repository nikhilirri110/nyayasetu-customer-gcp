/**
 * Indian Kanoon case-law research tools, exposed to the agent as an in-process
 * SDK MCP server (same pattern as courtlistener-tools.ts).
 *
 * Ported from a junior developer's prototype
 * (github.com/Aditya-SM-2026/Semantic_Search_MCP), then reworked:
 *  - No internal keyword-extraction LLM call. The prototype (and an earlier
 *    version of this file) called a separate model to turn the user's question
 *    into search keywords. That's now the calling agent's own job: the
 *    search_indian_case_law tool takes an already-refined keyword query
 *    argument, written by whichever Claude model is calling it (the
 *    case-law-researcher-in subagent). One fewer model hop, and the agent
 *    doing the legal reasoning is also the one choosing the search terms —
 *    it should not invent statute section numbers it isn't sure about.
 *  - No mechanical two-pass "scrape section numbers out of the first page's
 *    headlines and re-search" step. That was a blunt heuristic; the calling
 *    agent already reads full document text via get_indian_case_law_document
 *    and can re-search deliberately if the first pass missed, rather than the
 *    tool silently re-querying every time.
 *  - a process-wide rate gate + per-run call budget (see courtlistener-tools.ts
 *    for the full rationale — Indian Kanoon documents no official rate limit,
 *    so this is a conservative precaution, not a known requirement)
 *  - a document-fetch tool: the prototype only implemented search (snippets),
 *    with no way to read a case's full text before citing it
 *  - zod-validated search results instead of an untyped `raw: any` mapper
 *  - NO vector-database semantic cache (Qdrant) — out of scope for now
 *
 * Capabilities:
 *  - search_indian_case_law           one Indian Kanoon search on a caller-supplied
 *                                      keyword query; returns titles/courts/dates
 *                                      so the caller can judge which are relevant.
 *  - get_indian_case_law_document     full text of a single case by doc id (tid).
 *
 * A related but separate MCP server, indiacode-tools.ts (`indiacode` capability),
 * cross-checks Act sections against India Code — kept as its own server/tool/
 * capability so it can be toggled independently in Settings without touching
 * Indian Kanoon search itself.
 *
 * Endpoint shapes are per the official docs (api.indiankanoon.org/documentation/):
 * POST /search/?formInput=<query>&pagenum=<n> and POST /doc/<tid>/, both with
 * `Authorization: Token <key>`. Confirmed working live against the real API
 * (see scripts/test-indiankanoon.mts and scripts/test-agent-indiankanoon.mts).
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { config } from '../config.js';
import { createCallBudget, createRateGate, runKeyOf, stripHtml } from './research-throttle.js';
import { textResult } from './tool-result.js';

const IK_BASE = config.indianKanoonBaseUrl; // https://api.indiankanoon.org
const SEARCH_URL = `${IK_BASE}/search/`;
const DOC_URL = `${IK_BASE}/doc`;
// Public website (distinct from the api.* host above) — where a doc id actually
// resolves to a readable page, for citation links.
const IK_PUBLIC_BASE = 'https://indiankanoon.org';
const docUrl = (id: number) => `${IK_PUBLIC_BASE}/doc/${id}/`;

/** Cap on full document text returned (chars) — judgments can be enormous. */
const DOCUMENT_TEXT_MAX = 16000;

// ---- Per-(sub)run loop guards ----
// Same mechanism as courtlistener-tools.ts: a per-run call budget that makes
// every Indian Kanoon tool refuse at once once spent, forcing the model to
// synthesize from what it already has instead of looping on searches/fetches.
const runFetchedDocs = new WeakMap<object, Set<number>>();
const IK_CALL_BUDGET = 14;
const BUDGET_MSG =
  "You have reached this task's Indian case-law research budget — do NOT call any more " +
  'Indian Kanoon tools (search_indian_case_law, get_indian_case_law_document). Write your ' +
  'final answer/briefing NOW using the search results and documents you already retrieved above.';

/** Count this call against the run's budget; true once the budget is exceeded. */
const overBudget = createCallBudget(IK_CALL_BUDGET);

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Token ${config.indianKanoonApiKey}`, Accept: 'application/json', ...extra };
}

/** Thrown for an HTTP error so callers can format a readable message. */
class IndianKanoonError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

// ---- Process-wide rate-limit gate ----
// Indian Kanoon's docs don't publish a numeric rate limit the way CourtListener
// does, so this is a conservative default (one request every 3s) rather than a
// figure tuned to a documented cap. Serializes the START of every outbound
// request process-wide, same pattern as clRateGate in courtlistener-tools.ts —
// tighten/loosen via IK_MIN_INTERVAL_MS once real usage shows what's safe.
const IK_MIN_INTERVAL_MS = Number(process.env.IK_MIN_INTERVAL_MS ?? 3000);
const ikRateGate = createRateGate(IK_MIN_INTERVAL_MS);

/** POST against Indian Kanoon with auth + uniform error handling. */
async function ikFetch(url: string, init: RequestInit & { signal?: AbortSignal } = {}): Promise<any> {
  await ikRateGate();
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', ...init, headers: authHeaders(init.headers as Record<string, string>) });
  } catch (err) {
    throw new IndianKanoonError(`network error contacting Indian Kanoon: ${(err as Error).message}`);
  }
  if (res.status === 429) {
    // Do NOT phrase this as "retry after X" — the agent will loop, retrying the
    // same call. Tell it to stop and work with what it already has.
    throw new IndianKanoonError(
      'Indian Kanoon rate limit reached (HTTP 429). Do NOT retry this call. Stop calling ' +
        'Indian Kanoon tools and answer using the results you already retrieved.',
      429,
    );
  }
  if (res.status === 403) {
    throw new IndianKanoonError('Indian Kanoon rejected the request (HTTP 403) — check INDIAN_KANOON_API_KEY.', 403);
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.text()).slice(0, 300);
    } catch {
      /* ignore */
    }
    throw new IndianKanoonError(`Indian Kanoon returned HTTP ${res.status}${detail ? `: ${detail}` : ''}`, res.status);
  }
  return res.json();
}

export interface IndianCaseHit {
  id: number;
  title: string;
  court: string;
  publishDate: string;
  citation: string;
  headline: string;
  url: string;
}

export interface SearchIndianCaseLawResult {
  searchQuery: string;
  pageNum: number;
  totalResults: string;
  hits: IndianCaseHit[];
}

/**
 * One Indian Kanoon search call -> normalized hits. `query` is expected to
 * already be a refined keyword phrase (the caller — a Claude agent — writes
 * it, not this function). Exported for testing.
 */
export async function searchIndianCaseLaw(
  query: string,
  pageNum = 0,
  signal?: AbortSignal,
): Promise<SearchIndianCaseLawResult> {
  const url = `${SEARCH_URL}?formInput=${encodeURIComponent(query)}&pagenum=${pageNum}`;
  const data = await ikFetch(url, { signal });
  const docs: any[] = Array.isArray(data?.docs) ? data.docs : [];
  const hits: IndianCaseHit[] = docs.map((d) => ({
    id: d.tid,
    title: stripHtml(d.title),
    court: stripHtml(d.docsource),
    publishDate: d.publishdate ?? '',
    citation: d.citation ?? '',
    headline: stripHtml(d.headline),
    url: docUrl(d.tid),
  }));
  return { searchQuery: query, pageNum, totalResults: String(data?.found ?? hits.length), hits };
}

function formatSearchResult(r: SearchIndianCaseLawResult): string {
  if (!r.hits.length) return `No Indian case law found for "${r.searchQuery}" (page ${r.pageNum}).`;
  const lines = r.hits.map((h, i) => {
    const cite = h.citation ? ` ${h.citation}` : '';
    const date = h.publishDate ? ` (${h.publishDate})` : '';
    const head = `${i + 1}. ${h.title}${cite} — ${h.court}${date}`;
    const meta = `   doc_id=${h.id} | ${h.url}`;
    const snip = h.headline ? `   ${h.headline}` : '';
    return [head, meta, snip].filter(Boolean).join('\n');
  });
  return (
    `Found ${r.totalResults} result(s) for "${r.searchQuery}", showing page ${r.pageNum} (${r.hits.length} results).\n\n` +
    lines.join('\n\n')
  );
}

// Per-process cache of fetched document text, keyed by doc id (tid). Judgments
// are immutable once published, so this is always safe, and it neutralizes the
// rate-limit cost of an agent that re-requests the same document in a loop.
const docCache = new Map<number, string>();
const DOC_CACHE_MAX = 64;

/** Fetch a single case's full text by Indian Kanoon doc id (tid). Exported for testing. */
export async function getIndianKanoonDocument(id: number, signal?: AbortSignal): Promise<string> {
  const cached = docCache.get(id);
  if (cached !== undefined) return cached;
  const data = await ikFetch(`${DOC_URL}/${id}/`, { signal });
  const clean = stripHtml(data?.doc);
  if (!clean) return `Document ${id} has no retrievable text.`;
  const truncated = clean.length > DOCUMENT_TEXT_MAX;
  const out = `Source: ${docUrl(id)}\n\n${clean.slice(0, DOCUMENT_TEXT_MAX)}${truncated ? '\n\n…[document truncated]' : ''}`;
  if (docCache.size >= DOC_CACHE_MAX) docCache.delete(docCache.keys().next().value as number);
  docCache.set(id, out);
  return out;
}

export function buildIndianKanoonMcpServer() {
  const search = tool(
    'search_indian_case_law',
    'Search Indian case law (Supreme Court, High Courts, tribunals) on Indian Kanoon — the ' +
      'authoritative source for Indian cases (use it, NOT web search, for anything about Indian ' +
      'case law). YOU write the search query yourself: a short, natural, space-separated phrase ' +
      'of the most important legal keywords (offences, doctrines, common terms used in Indian ' +
      'judgments) — no AND/OR/boolean operators. Include a statute section number (e.g. "Section ' +
      '420") ONLY if you are confident it applies; do not guess or invent one. Returns a page of ' +
      'candidate cases (title, court, date, doc_id, headline snippet) — these are candidates, not ' +
      'verified authority. Read the titles/courts/dates yourself and pick the ones actually worth ' +
      'opening with get_indian_case_law_document before relying on any of them.',
    {
      query: z
        .string()
        .min(3)
        .describe(
          'A refined keyword search phrase you construct from the legal question — plain terms, ' +
            'no boolean syntax, no invented section numbers.',
        ),
      pageNum: z.number().int().min(0).max(5).default(0).describe('Result page, 0-indexed. Only go past 0 if page 0 did not surface enough relevant candidates.'),
    },
    async (args, extra) => {
      if (!config.indianKanoonApiKey) return textResult('Indian case-law search is not configured (missing API key).', true);
      if (overBudget(extra)) return textResult(BUDGET_MSG, true);
      const signal = (extra as any)?.signal as AbortSignal | undefined;
      try {
        const result = await searchIndianCaseLaw(args.query, args.pageNum, signal);
        return textResult(formatSearchResult(result));
      } catch (err) {
        return textResult(`Indian case-law search failed: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  const getDoc = tool(
    'get_indian_case_law_document',
    'Fetch the full text of a single Indian case by its doc_id (returned by search_indian_case_law). ' +
      'Use this only for the handful of candidates you judged actually relevant from their title/court/ ' +
      'date — each fetch costs, so do not fetch every search hit.',
    {
      docId: z.number().int().describe('The doc_id from a search_indian_case_law result.'),
    },
    async (args, extra) => {
      if (!config.indianKanoonApiKey) return textResult('Indian case-law search is not configured (missing API key).', true);
      if (overBudget(extra)) return textResult(BUDGET_MSG, true);
      try {
        const text = await getIndianKanoonDocument(args.docId, (extra as any)?.signal);
        // If this run already read this document, prepend a gentle reminder (NOT an
        // error — an error would make the model retry). The text is returned either
        // way so the model is satisfied and moves on rather than re-requesting it.
        const runKey = runKeyOf(extra);
        let prefix = '';
        if (runKey) {
          const seen = runFetchedDocs.get(runKey) ?? new Set<number>();
          if (seen.has(args.docId)) {
            prefix =
              `(You already retrieved document ${args.docId} earlier in this task — reusing it. ` +
              `Do not fetch it again; cite it or move on.)\n\n`;
          }
          seen.add(args.docId);
          runFetchedDocs.set(runKey, seen);
        }
        return textResult(prefix + text);
      } catch (err) {
        return textResult(`Could not fetch document ${args.docId}: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  return createSdkMcpServer({
    name: 'indiankanoon',
    version: '0.1.0',
    tools: [search, getDoc],
  });
}

/** Fully-qualified tool names for the allowlist (mcp__<server>__<tool>). */
export const INDIANKANOON_TOOL_NAMES = [
  'mcp__indiankanoon__search_indian_case_law',
  'mcp__indiankanoon__get_indian_case_law_document',
];
