/**
 * App-side hybrid search over the vault index.
 *
 * The worker has its own copy of this for the agent's tool
 * (`agent-worker/src/retrieval/search.ts`). This one serves the HUMAN: the
 * search box in the vault, where a lawyer types "indemnity cap" and expects the
 * clause, not a list of filenames. Same index, same ranking, same citations —
 * so what the user finds and what the agent cites are the same passages.
 *
 * Duplicated rather than shared for the reason every other pair in this repo is
 * (`lib/usage-limits.ts` <-> `agent-worker/src/limits.ts`): two packages, no
 * shared imports. Keep the ranking constants here in step with the worker's
 * `rank.ts`, or the two surfaces will quietly disagree about relevance.
 */
import type PocketBase from 'pocketbase';
import { EMBEDDING_DIMS, EMBEDDING_MODEL, normalize, scorePacked } from '@/lib/retrieval/quantize';

export interface VaultSearchHit {
  chunkId: string;
  documentId: string;
  documentName: string;
  heading: string;
  pageFrom: number;
  pageTo: number;
  text: string;
  score: number;
  matchedBy: ('semantic' | 'keyword')[];
}

const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'on', 'is', 'are', 'be', 'shall',
  'any', 'all', 'such', 'this', 'that', 'with', 'by', 'as', 'at', 'from', 'it',
  'what', 'which', 'who', 'does', 'do', 'was', 'were', 'has', 'have', 'had', 'not',
]);

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9._,'-]*/g) ?? [])
    .map((t) => t.replace(/^[._,'-]+|[._,'-]+$/g, ''))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

const RRF_K = 60;

interface ChunkRow {
  id: string;
  documentId: string;
  chunk_index: number;
  page_from: number;
  page_to: number;
  text: string;
  heading: string;
  embedding: string;
  embedding_scale: number;
}

/** Embed a query with the same model and width the index was built at. */
async function embedQuery(text: string): Promise<Float32Array | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key || !text.trim()) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: text.slice(0, 8000), dimensions: EMBEDDING_DIMS }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { embedding: number[] }[] };
    const vec = body.data?.[0]?.embedding;
    return vec ? normalize(Float32Array.from(vec)) : null;
  } catch {
    return null;
  }
}

/**
 * Search one case's indexed passages.
 *
 * `admin` must be the superuser client — `document_chunks` has no API rules, so
 * the CALLER's access to the case must already have been proved by the route
 * (via requireCaseAccess, which also applies the ethical wall).
 */
export async function searchVault(
  admin: PocketBase,
  caseId: string,
  query: string,
  opts: { limit?: number; documentIds?: string[] } = {},
): Promise<{ hits: VaultSearchHit[]; mode: 'hybrid' | 'keyword' | 'empty'; indexedChunks: number }> {
  const limit = opts.limit ?? 10;
  const pool = Math.max(40, limit * 4);

  let rows = (await admin
    .collection('document_chunks')
    .getFullList({
      filter: admin.filter('caseId = {:caseId}', { caseId }),
      fields: 'id,documentId,chunk_index,page_from,page_to,text,heading,embedding,embedding_scale',
      sort: 'documentId,chunk_index',
    })
    .catch(() => [])) as unknown as ChunkRow[];

  if (opts.documentIds?.length) {
    const wanted = new Set(opts.documentIds);
    rows = rows.filter((r) => wanted.has(r.documentId));
  }
  if (!rows.length) return { hits: [], mode: 'empty', indexedChunks: 0 };

  // ---- BM25 ----
  const terms = tokenize(query);
  const keywordScores = new Map<string, number>();
  if (terms.length) {
    const k1 = 1.2;
    const b = 0.75;
    const tokensPerDoc = rows.map((r) => tokenize(r.text));
    const avgLen = tokensPerDoc.reduce((sum, t) => sum + t.length, 0) / (tokensPerDoc.length || 1);
    const termSet = new Set(terms);
    const df = new Map<string, number>();
    const freqs = tokensPerDoc.map((tokens) => {
      const tf = new Map<string, number>();
      for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
      for (const token of new Set(tokens)) if (termSet.has(token)) df.set(token, (df.get(token) ?? 0) + 1);
      return tf;
    });
    const N = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const tf = freqs[i];
      const len = tokensPerDoc[i].length || 1;
      let score = 0;
      for (const term of terms) {
        const f = tf.get(term);
        if (!f) continue;
        const n = df.get(term) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * len) / avgLen)));
      }
      if (score > 0) keywordScores.set(rows[i].id, score);
    }
  }
  const keywordOrdered = [...keywordScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, pool)
    .map(([id]) => id);

  // ---- Semantic ----
  let semanticOrdered: string[] = [];
  const queryVec = await embedQuery(query);
  if (queryVec) {
    const scored: { id: string; score: number }[] = [];
    for (const row of rows) {
      if (!row.embedding) continue;
      scored.push({ id: row.id, score: scorePacked(queryVec, row.embedding, row.embedding_scale || 1) });
    }
    scored.sort((a, b) => b.score - a.score);
    semanticOrdered = scored.slice(0, pool).map((s) => s.id);
  }

  // ---- Reciprocal Rank Fusion ----
  const fused = new Map<string, { score: number; matchedBy: ('semantic' | 'keyword')[] }>();
  const addRanking = (ordered: string[], label: 'semantic' | 'keyword') => {
    ordered.forEach((id, i) => {
      const entry = fused.get(id) ?? { score: 0, matchedBy: [] as ('semantic' | 'keyword')[] };
      entry.score += 1 / (RRF_K + i + 1);
      if (!entry.matchedBy.includes(label)) entry.matchedBy.push(label);
      fused.set(id, entry);
    });
  };
  addRanking(semanticOrdered, 'semantic');
  addRanking(keywordOrdered, 'keyword');

  const byId = new Map(rows.map((r) => [r.id, r]));
  const top = [...fused.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, limit);

  const docIds = [...new Set(top.map(([id]) => byId.get(id)?.documentId).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (docIds.length) {
    const params: Record<string, string> = {};
    const clause = docIds
      .map((id, i) => {
        params[`d${i}`] = id;
        return `id = {:d${i}}`;
      })
      .join(' || ');
    const docs = await admin
      .collection('documents')
      .getFullList({ filter: admin.filter(clause, params), fields: 'id,name' })
      .catch(() => []);
    for (const doc of docs as unknown as { id: string; name: string }[]) names.set(doc.id, doc.name);
  }

  const hits: VaultSearchHit[] = [];
  for (const [id, { score, matchedBy }] of top) {
    const row = byId.get(id);
    if (!row) continue;
    hits.push({
      chunkId: row.id,
      documentId: row.documentId,
      documentName: names.get(row.documentId) ?? 'Document',
      heading: row.heading || '',
      pageFrom: row.page_from || 0,
      pageTo: row.page_to || 0,
      text: row.text,
      score,
      matchedBy,
    });
  }

  return { hits, mode: queryVec ? 'hybrid' : 'keyword', indexedChunks: rows.length };
}

/**
 * Human-readable citation for a hit: "Master Services Agreement, §5.3(b), p.12".
 * Mirrors `citeChunk` in the worker's chunker so the UI and the agent's answers
 * address the same passage the same way.
 */
export function citeHit(hit: Pick<VaultSearchHit, 'documentName' | 'heading' | 'pageFrom' | 'pageTo'>): string {
  const parts = [hit.documentName];
  if (hit.heading && hit.heading !== 'Preamble') {
    const segments = hit.heading.split(' > ');
    const numeric = segments.filter((s) => /^\d/.test(s) || /^\([a-z0-9ivx]+\)$/i.test(s));
    if (numeric.length) parts.push(`§${numeric[0]}${numeric.slice(1).join('')}`);
    else parts.push(segments[segments.length - 1]);
  }
  if (hit.pageFrom > 0) {
    parts.push(hit.pageFrom === hit.pageTo ? `p.${hit.pageFrom}` : `pp.${hit.pageFrom}-${hit.pageTo}`);
  }
  return parts.join(', ');
}
