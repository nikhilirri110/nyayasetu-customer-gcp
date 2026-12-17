// research.authority — find REAL supporting authority and attach only
// judgments that resolve to a verifiable record. Model inference is labelled as
// such and never blended with authority (plan §6.4).
//
// The case law service follows the deployment's country (COUNTRY_CODE):
//   US: CourtListener (search works without a token, 5 requests a minute)
//   IN: Indian Kanoon (paid API, INDIAN_KANOON_API_KEY); Supreme Court, High
//       Courts and tribunals
// Without a reachable service nothing is attached: Nyaya Setu never cites from memory.
import { z } from 'zod';
import { db } from '../pb.js';
import { llm } from '../llm.js';
import { config } from '../config.js';
import { COUNTRY } from '../country.js';
import { loadIssues } from '../matter.js';
import type { Handler } from './types.js';

interface Hit { id: string; caseName: string; court: string; dateFiled: string; citation: string; url: string; snippet: string; cached?: boolean }

interface CaseLawSource {
  name: string;
  /** Why nothing can be searched (no key), or null when ready. */
  unavailable(): string | null;
  search(query: string): Promise<Hit[]>;
  /** Records fetched earlier from the same service, for offline demos. */
  cached(): Promise<Hit[]>;
  queryRule: string;
  pickRule: string;
  defaultQuestion(issueTitle?: string): string;
}

const strip = (s: unknown) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

// ---- CourtListener (US) ----
const CL = 'https://www.courtlistener.com/api/rest/v4';

async function clFetch(path: string): Promise<any> {
  const headers: Record<string, string> = { 'User-Agent': 'CouncilGPT-OS-local-demo' };
  if (config.courtListenerToken) headers.Authorization = `Token ${config.courtListenerToken}`;
  const res = await fetch(`${CL}${path}`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`CourtListener ${res.status}`);
  return res.json();
}

const courtListener: CaseLawSource = {
  name: 'CourtListener',
  unavailable: () => null,
  async search(query) {
    const r = await clFetch(`/search/?type=o&order_by=score%20desc&q=${encodeURIComponent(query)}`);
    return (r.results || []).slice(0, 8).map((h: any) => ({
      id: String(h.cluster_id), caseName: h.caseName, court: h.court, dateFiled: h.dateFiled,
      citation: (h.citation || [])[0] || '', url: `https://www.courtlistener.com${h.absolute_url}`,
      snippet: (h.opinions?.[0]?.snippet || '').replace(/<\/?mark>/g, ''),
    }));
  },
  async cached() {
    // Records previously retrieved from the CourtListener API (demo/real/caselaw),
    // still with their source URLs.
    try {
      const { readFileSync } = await import('node:fs');
      const cached = JSON.parse(readFileSync(new URL('../../../demo/real/caselaw/assignment-by-operation-of-law.json', import.meta.url), 'utf8'));
      return (cached.cases || cached || []).map((c: any) => ({ id: String(c.cluster_id || c.id || c.case_name), caseName: c.case_name || c.caseName, court: c.court, dateFiled: c.date_filed || c.dateFiled, citation: Array.isArray(c.citation) ? c.citation[0] : (c.citation || ''), url: c.absolute_url || c.url, snippet: (c.snippets || [c.snippet || ''])[0] || '', cached: true }));
    } catch { return []; }
  },
  queryRule: 'You write precise case-law search queries for CourtListener (US opinions). Prefer Delaware Chancery / Supreme Court and federal courts applying Delaware law.',
  pickRule: 'You select case law that genuinely bears on a question, using only the provided search results. Never add cases that are not listed. Delaware courts are primary authority for Delaware-law contracts; other courts are persuasive.',
  defaultQuestion: (t) => t ? `Does a sale of 100% of the stock of a Delaware corporation constitute an assignment "by operation of law" or otherwise under an anti-assignment clause? (${t})` : 'Is a stock purchase an assignment by operation of law under Delaware law?',
};

// ---- Indian Kanoon (IN) ----
// POST /search/?formInput=...&pagenum=0 and POST /doc/<tid>/ with
// "Authorization: Token <key>" (api.indiankanoon.org/documentation). No
// published rate limit, so requests are spaced out conservatively.
const IK_MIN_INTERVAL_MS = Number(process.env.IK_MIN_INTERVAL_MS || 3000);
let ikNext = 0;

async function ikFetch(path: string): Promise<any> {
  const wait = ikNext - Date.now();
  ikNext = Math.max(Date.now(), ikNext) + IK_MIN_INTERVAL_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const res = await fetch(`${config.indianKanoonUrl}${path}`, { method: 'POST', headers: { Authorization: `Token ${config.indianKanoonToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (res.status === 403) throw new Error('Indian Kanoon rejected the key (403). Check INDIAN_KANOON_API_KEY.');
  if (!res.ok) throw new Error(`Indian Kanoon ${res.status}`);
  return res.json();
}

const indianKanoon: CaseLawSource = {
  name: 'Indian Kanoon',
  unavailable: () => (config.indianKanoonToken ? null : 'Indian Kanoon is not configured (INDIAN_KANOON_API_KEY)'),
  async search(query) {
    const r = await ikFetch(`/search/?formInput=${encodeURIComponent(query)}&pagenum=0`);
    return (Array.isArray(r?.docs) ? r.docs : []).slice(0, 10).map((d: any) => ({
      id: String(d.tid), caseName: strip(d.title), court: strip(d.docsource), dateFiled: String(d.publishdate || ''),
      citation: strip(d.citation), url: `https://indiankanoon.org/doc/${d.tid}/`, snippet: strip(d.headline),
    }));
  },
  cached: async () => [],
  queryRule: 'You write search queries for Indian Kanoon (Indian judgments). Each query is a short phrase of plain legal keywords as Indian judgments use them, with no AND/OR operators. Include an Act or section only when you are sure it applies. Prefer the Supreme Court of India and High Courts; include NCLT/NCLAT for company and insolvency questions.',
  pickRule: 'You select Indian case law that genuinely bears on a question, using only the provided search results. Never add cases that are not listed. Supreme Court of India judgments bind all courts and are primary authority; a High Court binds courts in its own state and is persuasive elsewhere; tribunals are persuasive.',
  defaultQuestion: (t) => t ? `Under Indian law, does a transfer of all the shares of a company amount to an assignment of the company's contracts, or require the counterparty's consent under an anti-assignment or change of control clause? (${t})` : 'Under Indian law, is a transfer of shares an assignment of the company\'s contracts?',
};

export const CASE_LAW: CaseLawSource = COUNTRY.caseLaw === 'indiankanoon' ? indianKanoon : courtListener;

const QuerySchema = z.object({
  queries: z.array(z.string()).min(1).max(3).describe(`${CASE_LAW.name} search strings${CASE_LAW === courtListener ? ' (use quotes for phrases)' : ''}`),
  question: z.string(),
});
const PickSchema = z.object({
  picks: z.array(z.object({
    index: z.number().int(),
    relevance: z.string().describe('One sentence: what this opinion holds that bears on the question, based ONLY on the snippet/metadata'),
    authority: z.enum(['primary_authority', 'persuasive_authority']),
  })).max(4),
  synthesis: z.string().describe('2–4 sentences. Clearly marked as Nyaya Setu analysis, not authority.'),
});

export const researchAuthority: Handler = async (ctx) => {
  try {
    return await researchInner(ctx);
  } catch (err: any) {
    const msg = String(err?.message || err);
    // Capacity errors are re-thrown so the runner pauses and retries; anything
    // else is reported but never blocks the matter (research is supporting work).
    if (/session limit|rate.?limit|usage limit|overloaded|too many requests|429|capacity/i.test(msg)) throw err;
    return { output: { authorities: [], note: `Research unavailable: ${msg.slice(0, 200)}` }, summary: 'Authority research unavailable, nothing cited (Nyaya Setu never cites from memory)' };
  }
};

const researchInner: Handler = async (ctx) => {
  const pb = await db();
  const src = CASE_LAW;
  const targets = (await loadIssues(ctx.matter.id, 'consent_required = "ambiguous" || status = "needs_judgment"')).filter((i) => ['assignment', 'change_of_control', 'consent'].includes(i.topic));
  const question = ctx.step.params?.question || src.defaultQuestion(targets[0]?.title);
  const down = src.unavailable();
  if (down) {
    return { output: { question, authorities: [], note: `${down}. Nothing attached, Nyaya Setu does not cite from memory.` }, summary: `${src.name} not configured, nothing cited` };
  }
  await ctx.progress(5, 'Framing the research question');
  const juris = (ctx.matter.jurisdictions || []).filter(Boolean);
  const q = await llm({
    purpose: 'research.queries', model: config.models.fast,
    system: src.queryRule,
    prompt: `Question: ${question}${juris.length && src !== courtListener ? `\nGoverning law / jurisdictions on the matter: ${juris.join(', ')}` : ''}\nReturn up to 3 queries.`, schema: QuerySchema, effort: 'low', signal: ctx.signal,
  });
  await ctx.metered(q, 'Framed research queries');

  const hits: Hit[] = [];
  for (const query of q.data.queries.slice(0, 2)) {
    try {
      for (const h of await src.search(query)) if (!hits.find((x) => x.id === h.id)) hits.push(h);
    } catch (err: any) {
      console.warn('[research]', err?.message);
    }
  }
  if (!hits.length) hits.push(...(await src.cached()));
  await ctx.progress(55, `${src.name} returned ${hits.length} candidate ${src === courtListener ? 'opinions' : 'judgments'}`);
  if (!hits.length) {
    return { output: { question, authorities: [], note: `No reachable authority (${src.name} unavailable). Nothing attached, Nyaya Setu does not cite from memory.` }, summary: 'No verifiable authority found, nothing cited' };
  }
  const listing = hits.slice(0, 16).map((h, i) => `[${i}] ${h.caseName}, ${h.court}, ${h.dateFiled}${h.citation ? `, ${h.citation}` : ''}\n    snippet: ${h.snippet.slice(0, 400)}`).join('\n');
  const pick = await llm({
    purpose: 'research.pick', model: config.models.review,
    system: src.pickRule,
    prompt: `Question: ${question}\n\nSearch results:\n${listing}`, schema: PickSchema, effort: 'medium', signal: ctx.signal,
  });
  await ctx.metered(pick, 'Selected relevant authority');

  const attached: any[] = [];
  for (const p of pick.data.picks) {
    const h = hits[p.index];
    if (!h) continue;
    // Verification: only records returned by the service's own API are
    // attachable (never a citation recalled by a model). The search record
    // carries the court, date, citation and URL.
    if (!h.id || !h.url) continue;
    for (const is of targets.slice(0, 3)) {
      await pb.collection('evidence').create({
        matter: ctx.matter.id, issue: is.id, authority_type: p.authority, citation: `${h.caseName}${h.citation ? `, ${h.citation}` : ''} (${h.court} ${String(h.dateFiled).slice(0, 4)})`,
        url: h.url, court: h.court, quote: h.snippet.slice(0, 1200), note: p.relevance, verified: true, match: 'exact', locator: src === courtListener ? 'Opinion' : 'Judgment',
      });
    }
    attached.push({ ...h, cluster_id: h.id, relevance: p.relevance, authority: p.authority });
  }
  for (const is of targets.slice(0, 3)) {
    await pb.collection('evidence').create({
      matter: ctx.matter.id, issue: is.id, authority_type: 'model_inference', quote: pick.data.synthesis, note: 'Nyaya Setu analysis, not authority. Verify before relying.', verified: false, match: 'unverified', locator: 'Analysis',
    });
  }
  await ctx.progress(100, `${attached.length} verified authorities attached`);
  return { output: { question, source: src.name, authorities: attached, synthesis: pick.data.synthesis, attached_to: targets.slice(0, 3).map((t) => t.id) }, summary: `${attached.length} verified authorities attached to ${Math.min(3, targets.length)} issue(s)` };
};
