/**
 * CourtListener case-law research tools, exposed to the agent as an in-process
 * SDK MCP server (same pattern as pocketbase-tools.ts).
 *
 * Why native tools instead of the hosted MCP at mcp.courtlistener.com:
 * that server authenticates with interactive OAuth 2.0 (Dynamic Client
 * Registration), which a headless Cloud Run worker can't perform. The worker
 * has a CourtListener API token instead, so we call the REST API directly with
 * `Authorization: Token <key>` — which also lets us run several queries in
 * parallel and control rate limiting ourselves.
 *
 * Capabilities:
 *  - search_case_law      keyword AND semantic (vector) search over opinions,
 *                         with optional parallel multi-query fan-out.
 *  - get_case_law_opinion full text of a single opinion by id.
 *  - lookup_citations     verify/resolve reporter citations in a block of text.
 *
 * Rate limits (CourtListener, post-May-2026 defaults): authenticated tokens get
 * ~5 req/min, 50/hr, 125/day unless the account has a Free Law Project
 * membership (which raises them). The Citation Lookup API is separately capped
 * at 60 citations/min. We bound parallel fan-out to CL_CONCURRENCY and surface
 * 429s (with the server's wait_until) as readable tool errors rather than
 * hammering — so the agent backs off instead of looping.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { config } from '../config.js';
import { getAdmin } from '../pocketbase.js';
import { createOpinionCache } from './opinion-cache.js';
import {
  anySignal,
  createCallBudget,
  createRateLimiter,
  RateLimitExceededError,
  runKeyOf,
  withRetry,
} from './research-throttle.js';
import { textResult } from './tool-result.js';

const CL_BASE = config.courtlistenerBaseUrl; // https://www.courtlistener.com
const SEARCH_URL = `${CL_BASE}/api/rest/v4/search/`;
const OPINION_URL = `${CL_BASE}/api/rest/v4/opinions`;
const CITATION_URL = `${CL_BASE}/api/rest/v4/citation-lookup/`;

/** Max queries run concurrently in one search_case_law call (rate-limit guard). */
const CL_CONCURRENCY = 3;
/** Cap on full opinion text returned (chars) — opinions can be enormous. */
const OPINION_TEXT_MAX = 16000;

// ---- Per-(sub)run loop guards ----
// The model — especially inside the case-law-researcher subagent — sometimes loops,
// re-fetching the same opinions and re-running searches dozens of times. The opinion
// content cache keeps that API-safe, but it still burns turns/tokens. Soft "you already
// have this" nudges DON'T stop it (and returning isError makes it worse: the model treats
// the call as failed and retries). What DOES stop it is having every research tool refuse
// at once — observed when a CourtListener rate-limit (429) forced the agent to give up and
// synthesize from what it had. So we enforce a per-run REQUEST BUDGET: once a run spends it,
// EVERY case-law tool returns a stop-and-synthesize directive, mimicking that 429.
//
// State is keyed on the run's AbortSignal (one per run/subagent, handed to every tool via
// extra.signal), so it is scoped to a single (sub)run and GC'd with it via WeakMap. When no
// signal is present (e.g. unit tests) the guard is skipped.
const runFetchedOpinions = new WeakMap<object, Set<number>>();

/**
 * Max upstream API REQUESTS per (sub)run before we force synthesis.
 *
 * Two things this must satisfy, both of which the old flat `14` broke:
 *
 *  1. It must stay meaningfully BELOW the subagent's turn limit. Every tool call costs at
 *     least one request and at least one turn, so a budget equal to `agentSubagentMaxTurns`
 *     meant the "stop and synthesize now" directive landed on the very turn the subagent ran
 *     out of turns — it never got to write the briefing, the SDK ended the segment with
 *     `error_max_turns` (which carries no result text), and the caller received an EMPTY
 *     result. That is the "empty response from subagent" users reported. Deriving it from
 *     `agentSubagentMaxTurns` keeps the headroom even if that limit is retuned.
 *
 *  2. It must count REQUESTS, not tool calls: one search_case_law spends one request per
 *     query (up to 5), so a 14-call budget could spend ~70 requests — more than the whole
 *     50/hour account cap in a single run.
 */
export const CL_REQUEST_BUDGET = Math.min(10, Math.max(2, config.agentSubagentMaxTurns - 4));
const BUDGET_MSG =
  "You have reached this task's case-law research budget — do NOT call any more case-law tools " +
  '(search_case_law, get_case_law_opinion, lookup_citations). Write your final answer/briefing NOW ' +
  'using the search results and opinions you already retrieved above.';

/** Charge `cost` requests against the run's budget; true once the budget is exceeded. */
const overBudget = createCallBudget(CL_REQUEST_BUDGET);

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Token ${config.courtlistenerApiKey}`, ...extra };
}

/** Thrown for an HTTP error so callers can format a readable message. */
class CourtListenerError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** Transient (network/5xx) faults are worth one more attempt; 4xx and 429 are not. */
    readonly retryable = false,
  ) {
    super(message);
  }
}

// ---- Process-wide rate limiting ----
// The per-call concurrency cap (CL_CONCURRENCY) only bounds ONE search_case_law
// invocation. But the agent issues several searches plus opinion/citation fetches,
// and multiple runs on the same instance share one API token.
//
// This used to be a fixed 12.5s gap between EVERY request, which respected only the
// per-minute cap and made the tool feel broken: the subagent is told to batch 2-4 query
// phrasings into one search, and those serialized into ~50s of dead waiting (production
// logs show a single-query search at 14.6s). Users reported that as "CourtListener is down".
//
// A sliding window instead lets a burst up to the real per-minute allowance through
// instantly and paces only once a window is genuinely full — and it enforces the hour and
// day caps that fixed spacing never did. Defaults match the free tier; raise them via env
// after a Free Law Project membership lifts the account's limits.
//
// Scope note: this is per-process, so it does not coordinate across Cloud Run instances.
// At observed traffic (single-digit requests/day against a 125/day cap) a distributed
// limiter would cost more latency and failure modes than it saves; the 429 handling below
// absorbs the rare cross-instance collision.
const CL_WINDOWS = [
  { limit: Number(process.env.CL_RATE_PER_MIN ?? 5), windowMs: 60_000, label: 'minute' },
  { limit: Number(process.env.CL_RATE_PER_HOUR ?? 50), windowMs: 3_600_000, label: 'hour' },
  { limit: Number(process.env.CL_RATE_PER_DAY ?? 125), windowMs: 86_400_000, label: 'day' },
];
const clLimiter = createRateLimiter(CL_WINDOWS, {
  maxWaitMs: Number(process.env.CL_MAX_WAIT_MS ?? 70_000),
});

/** Abandon a request that hangs, so it can't stall the whole run (there was no timeout at all). */
const CL_REQUEST_TIMEOUT_MS = Number(process.env.CL_REQUEST_TIMEOUT_MS ?? 25_000);
/** Pause before the single retry of a transient failure. */
const CL_RETRY_DELAY_MS = Number(process.env.CL_RETRY_DELAY_MS ?? 700);

/** One attempt: rate-limit slot, auth, timeout, uniform error mapping. */
async function clFetchOnce(url: string, init: RequestInit & { signal?: AbortSignal }): Promise<any> {
  try {
    await clLimiter.acquire();
  } catch (err) {
    if (err instanceof RateLimitExceededError) {
      throw new CourtListenerError(
        `CourtListener ${err.windowLabel} quota is exhausted (frees up in ~${Math.ceil(err.retryAfterMs / 1000)}s). ` +
          `Do NOT retry — it is a shared account limit. Stop calling case-law tools and answer using ` +
          `the results you already retrieved.`,
        429,
      );
    }
    throw err;
  }

  const timeout = AbortSignal.timeout(CL_REQUEST_TIMEOUT_MS);
  const signal = init.signal ? anySignal([init.signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await fetch(url, { ...init, signal, headers: authHeaders(init.headers as Record<string, string>) });
  } catch (err) {
    // The run itself was cancelled — never retry, the work is being thrown away.
    if (init.signal?.aborted) {
      throw new CourtListenerError('request cancelled', undefined, false);
    }
    const why = timeout.aborted ? `timed out after ${CL_REQUEST_TIMEOUT_MS}ms` : (err as Error).message;
    throw new CourtListenerError(`network error contacting CourtListener: ${why}`, undefined, true);
  }

  if (res.status === 429) {
    // Rate limited. Do NOT phrase this as "retry after X" — the agent will loop,
    // retrying the same call. Tell it to stop and work with what it already has.
    let resets = '';
    try {
      const body: any = await res.json();
      const until = body?.wait_until ?? body?.wait_til ?? body?.detail;
      if (until) resets = ` (limit resets: ${until})`;
    } catch {
      /* ignore */
    }
    throw new CourtListenerError(
      `CourtListener rate limit reached (HTTP 429)${resets}. Do NOT retry this call — it is a shared limit. ` +
        `Stop calling case-law tools and answer using the results you already retrieved.`,
      429,
      false,
    );
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.text()).slice(0, 300);
    } catch {
      /* ignore */
    }
    // 5xx/408 are transient upstream faults; 4xx will fail identically on a retry.
    const retryable = res.status >= 500 || res.status === 408;
    throw new CourtListenerError(
      `CourtListener returned HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
      res.status,
      retryable,
    );
  }
  return res.json();
}

/**
 * GET/POST against CourtListener, retrying once on a transient fault. Previously a single
 * network blip or 5xx killed an entire case-law search outright — nothing retried anywhere.
 * 429s and other 4xx are deliberately NOT retried: the cap is account-wide, so an immediate
 * retry only burns more of it.
 */
async function clFetch(url: string, init: RequestInit & { signal?: AbortSignal } = {}): Promise<any> {
  return withRetry(() => clFetchOnce(url, init), {
    retries: 1,
    isRetryable: (err) => err instanceof CourtListenerError && err.retryable,
    delayMs: () => CL_RETRY_DELAY_MS,
  });
}

/** Run async tasks with a bounded concurrency so we don't blow the rate limit. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export interface SearchParams {
  query: string;
  semantic?: boolean;
  court?: string;
  filedAfter?: string;
  filedBefore?: string;
  /** 'relevance' (default) or 'dateFiled' = newest opinions first (for recency browsing). */
  orderBy?: 'relevance' | 'dateFiled';
  limit?: number;
  signal?: AbortSignal;
}

export interface CaseLawHit {
  caseName: string;
  court: string;
  dateFiled: string | null;
  citation: string[];
  docketNumber: string | null;
  clusterId: number | null;
  opinionId: number | null;
  url: string;
  snippet: string;
  score: number | null;
  semanticScore: number | null;
}

/** One search (keyword or semantic) → normalized hits. Exported for testing. */
export async function searchCaseLaw(p: SearchParams): Promise<{ count: number; hits: CaseLawHit[] }> {
  const params = new URLSearchParams();
  const q = (p.query ?? '').trim();
  if (q) params.set('q', q);
  params.set('type', 'o'); // opinion clusters (case law)
  const byDate = p.orderBy === 'dateFiled';
  // Semantic (vector) ranking only makes sense with a real query AND relevance
  // ordering. For a date-ordered or empty-query browse (e.g. "recent cases in NJ"),
  // fall back to filtered keyword search sorted by filing date.
  const semantic = p.semantic !== false && !byDate && q.length > 0;
  if (semantic) {
    params.set('semantic', 'true');
    params.set('order_by', 'score desc');
  } else if (byDate || !q) {
    params.set('order_by', 'dateFiled desc');
  }
  if (p.court) params.set('court', p.court);
  if (p.filedAfter) params.set('filed_after', p.filedAfter);
  if (p.filedBefore) params.set('filed_before', p.filedBefore);
  params.set('highlight', 'on');

  const data = await clFetch(`${SEARCH_URL}?${params.toString()}`, { method: 'GET', signal: p.signal });
  const limit = p.limit ?? 5;
  const results: any[] = Array.isArray(data?.results) ? data.results.slice(0, limit) : [];

  const hits: CaseLawHit[] = results.map((r) => {
    const op = Array.isArray(r.opinions) && r.opinions.length ? r.opinions[0] : undefined;
    const snippet: string = (op?.snippet ?? r.snippet ?? '')
      .replace(/<\/?mark>/g, '**') // highlight marks → markdown bold
      .replace(/\s+/g, ' ')
      .trim();
    return {
      caseName: r.caseName || r.caseNameFull || '(unnamed)',
      court: r.court || r.court_citation_string || '',
      dateFiled: r.dateFiled ?? null,
      citation: Array.isArray(r.citation) ? r.citation : [],
      docketNumber: r.docketNumber ?? null,
      clusterId: r.cluster_id ?? null,
      opinionId: op?.id ?? null,
      url: r.absolute_url ? `${CL_BASE}${r.absolute_url}` : '',
      snippet: snippet.slice(0, 600),
      score: r.meta?.score?.bm25 ?? null,
      semanticScore: r.meta?.score?.semantic ?? null,
    };
  });
  return { count: typeof data?.count === 'number' ? data.count : hits.length, hits };
}

function formatHits(query: string, count: number, hits: CaseLawHit[]): string {
  const label = query.trim() ? `"${query}"` : 'this court/date browse';
  if (!hits.length) return `No case law found for ${label}.`;
  const lines = hits.map((h, i) => {
    const cite = h.citation.length ? ` ${h.citation[0]}` : '';
    const date = h.dateFiled ? ` (${h.dateFiled})` : '';
    const ids = `cluster_id=${h.clusterId ?? '?'}${h.opinionId ? `, opinion_id=${h.opinionId}` : ''}`;
    const head = `${i + 1}. ${h.caseName}${cite} — ${h.court}${date}`;
    const meta = `   ${ids} | ${h.url}`;
    const snip = h.snippet ? `   ${h.snippet}` : '';
    return [head, meta, snip].filter(Boolean).join('\n');
  });
  return `Found ${count} result(s) for ${label} (showing ${hits.length}):\n\n${lines.join('\n\n')}`;
}

// Cache of fetched opinion text, keyed by opinion_id. Opinions are immutable, so this
// is always safe — and it neutralizes the quota cost of an agent that re-requests the
// same opinion in a loop (each repeat is then free). Backed by PocketBase so it also
// survives instance recycling and is shared across instances; degrades to memory-only
// if that collection isn't set up. See opinion-cache.ts.
const opinionCache = createOpinionCache({ getPb: getAdmin });

/**
 * Derive the public, clickable opinion page URL from a fetched opinion object.
 * The search endpoint hands us `absolute_url` (`/opinion/<cluster_id>/<slug>/`)
 * directly, but `getOpinion` only knows the opinion_id — and the human-facing
 * opinion page is keyed by the CLUSTER id, not the opinion id. The v4 opinion
 * response carries the cluster as a hyperlink (`/api/rest/v4/clusters/<id>/`),
 * or (if expanded) as an object with its own `absolute_url`; fall back to the
 * opinion object's own `absolute_url`, and finally to the bare cluster-page URL
 * (CL redirects `/opinion/<cluster_id>/` to its slugged canonical form). This is
 * what makes a fetched opinion citable even when no fresh search supplied the URL.
 */
function opinionPublicUrl(data: any, opinionId: number): string {
  // Prefer an explicit absolute_url on the opinion object itself.
  const own = typeof data?.absolute_url === 'string' ? data.absolute_url : '';
  if (own) return own.startsWith('http') ? own : `${CL_BASE}${own}`;
  // An expanded cluster object carries the canonical slugged URL.
  const cluster = data?.cluster;
  if (cluster && typeof cluster === 'object' && typeof cluster.absolute_url === 'string') {
    return `${CL_BASE}${cluster.absolute_url}`;
  }
  // A cluster hyperlink (`/api/rest/v4/clusters/<id>/`) → derive the cluster id;
  // the public page is keyed by cluster id, not opinion id.
  if (typeof cluster === 'string') {
    const m = cluster.match(/\/clusters\/(\d+)/);
    if (m) return `${CL_BASE}/opinion/${m[1]}/`;
  }
  // No cluster link recovered — the opinion_id page itself exists on CL and
  // redirects to the cluster page, so it still resolves to the right case.
  return `${CL_BASE}/opinion/${opinionId}/`;
}

/** Fetch a single opinion's full text by id. Exported for testing. */
export async function getOpinion(id: number, signal?: AbortSignal): Promise<string> {
  const cached = await opinionCache.get(id);
  if (cached !== null) return cached;
  const data = await clFetch(`${OPINION_URL}/${id}/`, { method: 'GET', signal });
  const body: string =
    data?.plain_text ||
    data?.html_with_citations ||
    data?.html ||
    data?.html_lawbox ||
    data?.html_columbia ||
    '';
  const sourceUrl = opinionPublicUrl(data, id);
  const clean = body.replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return `Opinion ${id} has no retrievable text.\nSource: ${sourceUrl}`;
  const truncated = clean.length > OPINION_TEXT_MAX;
  // Prefix the public source URL so the citation extractor (chat.ts) can lift it
  // into a top-level source-url part — i.e. a click-through link to the exact
  // case the agent read. Mirrors the Indian Kanoon doc-fetch convention.
  const out = `Source: ${sourceUrl}\n\n${clean.slice(0, OPINION_TEXT_MAX)}${truncated ? '\n\n…[opinion truncated]' : ''}`;
  await opinionCache.put(id, out);
  return out;
}

/** Verify reporter citations found in a block of text. Exported for testing. */
export async function lookupCitations(text: string, signal?: AbortSignal): Promise<string> {
  const form = new URLSearchParams();
  form.set('text', text.slice(0, 64000));
  const data = await clFetch(CITATION_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal,
  });
  const items: any[] = Array.isArray(data) ? data : [];
  if (!items.length) return 'No citations were found in the provided text.';
  const lines = items.map((c) => {
    const status = c.status === 200 ? 'verified' : `unverified (status ${c.status})`;
    const match = Array.isArray(c.clusters) && c.clusters.length ? c.clusters[0] : undefined;
    const name = match?.case_name || match?.caseName || '';
    const url = match?.absolute_url ? `${CL_BASE}${match.absolute_url}` : '';
    return `- ${c.citation} → ${status}${name ? `: ${name}` : ''}${url ? ` (${url})` : ''}`;
  });
  return `Citation check (${items.length}):\n${lines.join('\n')}`;
}

export interface CourtInfo {
  id: string;
  fullName: string;
  citationString: string;
  jurisdiction: string;
}

// The CourtListener court list is static reference data (~470 in-use courts), and
// the courts endpoint caps page_size at 20 — fetching all of it live would burn
// the ~5 req/min token on every cold lookup. So we BUNDLE it as data/courts.json
// (regenerate with scripts/gen-courts.mts) and resolve jurisdictions locally with
// zero API calls. Loaded once and cached.
let courtsCache: CourtInfo[] | null = null;

function loadCourts(): CourtInfo[] {
  if (courtsCache) return courtsCache;
  const path = fileURLToPath(new URL('./data/courts.json', import.meta.url));
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Array<Record<string, string>>;
  courtsCache = raw.map((r) => ({
    id: r.id,
    fullName: r.full_name || r.id,
    citationString: r.citation_string || '',
    jurisdiction: r.jurisdiction || '',
  }));
  return courtsCache;
}

/**
 * Resolve a free-text jurisdiction/court name (e.g. "New Jersey", "Third Circuit")
 * to CourtListener court ids. Matches every whitespace token of the query against
 * each court's id, full name and citation string; an exact id match ranks first.
 * Reads the bundled court list — no network call. Exported for testing.
 */
export function findCourts(queryStr: string): CourtInfo[] {
  const q = (queryStr ?? '').toLowerCase().trim();
  if (!q) return [];
  const courts = loadCourts();
  const tokens = q.split(/\s+/).filter(Boolean);
  return courts
    .map((c) => {
      const hay = `${c.id} ${c.fullName} ${c.citationString}`.toLowerCase();
      let score = 0;
      if (c.id.toLowerCase() === q) score = 100;
      else if (tokens.every((t) => hay.includes(t))) {
        score = tokens.length + (c.fullName.toLowerCase().includes(q) ? 1 : 0);
      }
      return { c, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.c.fullName.length - b.c.fullName.length)
    .slice(0, 25)
    .map((s) => s.c);
}

export function buildCourtListenerMcpServer() {
  const search = tool(
    'search_case_law',
    'Search U.S. federal and state case law (court opinions) on CourtListener — the authoritative ' +
      'source for cases (use it, NOT web search, for anything about cases). Two modes:\n' +
      '• Find precedent on an ISSUE: pass one query (or several related ones to run IN PARALLEL). ' +
      'Semantic (natural-language / vector) search is ON by default — phrase queries as a legal ' +
      'question or fact pattern (e.g. "police entered home without a warrant during exigent ' +
      'circumstances"). Set semantic=false for exact keyword/boolean matching.\n' +
      '• Browse RECENT cases in a jurisdiction (e.g. "recent New Jersey cases in the last 3 months"): ' +
      'first call find_courts to get the court id(s), then call this with court=<ids>, ' +
      'filedAfter=<YYYY-MM-DD>, orderBy="dateFiled", and an empty query "" — that returns the newest ' +
      'opinions for those courts, most recent first.\n' +
      'Then use get_case_law_opinion to read the full text of any result before relying on it.',
    {
      queries: z
        .array(z.string())
        .min(1)
        .max(5)
        .describe(
          'One or more search queries; multiple run in parallel. Use an empty string "" to browse ' +
            'purely by court + date (pair with court and orderBy="dateFiled").',
        ),
      semantic: z.boolean().default(true).describe('Natural-language vector search (default). false = keyword/boolean. Ignored when orderBy="dateFiled" or the query is empty.'),
      court: z.string().optional().describe('Restrict to court id(s) from find_courts, e.g. "nj" or several space-separated like "nj njsuperctappdiv njd". Also accepts well-known ids like "scotus", "ca3".'),
      filedAfter: z.string().optional().describe('Only opinions filed on/after this date (YYYY-MM-DD). Use for "last N months" recency.'),
      filedBefore: z.string().optional().describe('Only opinions filed on/before this date (YYYY-MM-DD).'),
      orderBy: z
        .enum(['relevance', 'dateFiled'])
        .default('relevance')
        .describe('relevance = best match (default). dateFiled = newest opinions first; use for "recent cases in <jurisdiction>" browsing.'),
      limit: z.number().int().min(1).max(20).default(5).describe('Max results per query.'),
    },
    async (args, extra) => {
      if (!config.courtlistenerApiKey) return textResult('Case-law search is not configured (missing API key).', true);
      // One upstream request per query — charge them all, not a flat 1.
      if (overBudget(extra, args.queries.length)) return textResult(BUDGET_MSG, true);
      const signal = (extra as any)?.signal as AbortSignal | undefined;
      try {
        const results = await mapLimit(args.queries, CL_CONCURRENCY, (q) =>
          searchCaseLaw({
            query: q,
            semantic: args.semantic,
            court: args.court,
            filedAfter: args.filedAfter,
            filedBefore: args.filedBefore,
            orderBy: args.orderBy,
            limit: args.limit,
            signal,
          })
            .then((r) => ({ q, ...r, error: undefined as string | undefined }))
            .catch((err) => ({ q, count: 0, hits: [] as CaseLawHit[], error: (err as Error).message })),
        );
        const blocks = results.map((r) =>
          r.error ? `Search for "${r.q}" failed: ${r.error}` : formatHits(r.q, r.count, r.hits),
        );
        const anyOk = results.some((r) => !r.error);
        return textResult(blocks.join('\n\n---\n\n'), !anyOk);
      } catch (err) {
        return textResult(`Case-law search failed: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  const getCaseLaw = tool(
    'get_case_law_opinion',
    'Fetch the full text of a single court opinion by its opinion_id (returned by search_case_law). ' +
      'Use after search to read the actual holding and reasoning before citing it.',
    {
      opinionId: z.number().int().describe('The opinion_id from a search_case_law result.'),
    },
    async (args, extra) => {
      if (!config.courtlistenerApiKey) return textResult('Case-law search is not configured (missing API key).', true);
      if (overBudget(extra)) return textResult(BUDGET_MSG, true);
      try {
        const text = await getOpinion(args.opinionId, (extra as any)?.signal);
        // If this run already read this opinion, prepend a gentle reminder (NOT an error —
        // an error would make the model retry). The text is returned either way so the model
        // is satisfied and moves on rather than re-requesting it.
        const runKey = runKeyOf(extra);
        let prefix = '';
        if (runKey) {
          const seen = runFetchedOpinions.get(runKey) ?? new Set<number>();
          if (seen.has(args.opinionId)) {
            prefix =
              `(You already retrieved opinion ${args.opinionId} earlier in this task — reusing it. ` +
              `Do not fetch it again; cite it or move on.)\n\n`;
          }
          seen.add(args.opinionId);
          runFetchedOpinions.set(runKey, seen);
        }
        return textResult(prefix + text);
      } catch (err) {
        return textResult(`Could not fetch opinion ${args.opinionId}: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  const lookup = tool(
    'lookup_citations',
    'Verify reporter citations (e.g. "576 U.S. 644", "410 U.S. 113") found in a block of text against ' +
      "CourtListener's database — confirms they are real and resolves them to the correct case, guarding " +
      'against hallucinated citations. Paste the text containing citations to check.',
    {
      text: z.string().min(3).describe('Text containing one or more legal citations to verify.'),
    },
    async (args, extra) => {
      if (!config.courtlistenerApiKey) return textResult('Citation lookup is not configured (missing API key).', true);
      if (overBudget(extra)) return textResult(BUDGET_MSG, true);
      try {
        const out = await lookupCitations(args.text, (extra as any)?.signal);
        return textResult(out);
      } catch (err) {
        return textResult(`Citation lookup failed: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  const courts = tool(
    'find_courts',
    'Resolve a jurisdiction, state, or court name (e.g. "New Jersey", "Third Circuit", "Delaware ' +
      'Chancery") to CourtListener court id(s). Call this FIRST whenever the user names a place or ' +
      'court — especially to browse recent cases in a jurisdiction (e.g. "recent New Jersey cases") — ' +
      "then pass the returned id(s) as search_case_law's `court` filter (space-separate several to " +
      'cover a state\'s trial, appellate and federal courts). Returns matching court ids and names. ' +
      'No network cost beyond the first call.',
    {
      query: z
        .string()
        .min(2)
        .describe('A jurisdiction, state, or court name, e.g. "New Jersey", "Ninth Circuit", "Texas supreme".'),
    },
    async (args) => {
      if (!config.courtlistenerApiKey) return textResult('Court lookup is not configured (missing API key).', true);
      try {
        const matches = findCourts(args.query);
        if (!matches.length) {
          return textResult(
            `No courts matched "${args.query}". Try a broader term (a state or court name), or omit the court filter and search by issue instead.`,
          );
        }
        const lines = matches.map(
          (c) => `- ${c.id} — ${c.fullName}${c.citationString ? ` (${c.citationString})` : ''}`,
        );
        return textResult(
          `Courts matching "${args.query}" (pass id(s) to search_case_law's \`court\` filter; ` +
            `space-separate several, e.g. "${matches.slice(0, 3).map((c) => c.id).join(' ')}"):\n${lines.join('\n')}`,
        );
      } catch (err) {
        return textResult(`Court lookup failed: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  return createSdkMcpServer({
    name: 'courtlistener',
    version: '0.1.0',
    tools: [search, getCaseLaw, lookup, courts],
  });
}

/** Fully-qualified tool names for the allowlist (mcp__<server>__<tool>). */
export const COURTLISTENER_TOOL_NAMES = [
  'mcp__courtlistener__search_case_law',
  'mcp__courtlistener__get_case_law_opinion',
  'mcp__courtlistener__lookup_citations',
  'mcp__courtlistener__find_courts',
];
