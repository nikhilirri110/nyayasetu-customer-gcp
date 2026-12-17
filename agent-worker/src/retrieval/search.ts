/**
 * Hybrid retrieval over the vault index.
 *
 * Dense-only retrieval fails on exactly the queries lawyers ask most: a party
 * name, a defined term, a section number, a dollar figure. Embeddings are good
 * at "what happens if they terminate early" and bad at "Schedule 4B" — the
 * literal string is precisely the signal a semantic model throws away. Keyword-
 * only retrieval fails the opposite way.
 *
 * So both run, and their rankings are fused with Reciprocal Rank Fusion:
 *
 *     score(d) = SUM over rankers r of  weight_r / (K + rank_r(d))
 *
 * RRF is used instead of blending the raw scores because cosine similarity and
 * a BM25 score are not on the same scale and never will be; combining ranks
 * sidesteps the calibration problem entirely and is famously hard to beat.
 * K=60 is the standard constant from the original paper — large enough that the
 * top few results do not dominate, small enough that rank still matters.
 *
 * Candidate loading is the cost here, not scoring: PocketBase has no vector
 * index, so the case's chunks are pulled and scored in process. A per-case LRU
 * keeps that to one load per matter per few minutes, which is what makes deep
 * search feel instant on the second question about the same case.
 */
import type PocketBase from 'pocketbase';
import { embedQuery } from './embeddings.js';
import { scorePacked } from './quantize.js';
import { bm25, rrfFuse, topIds } from './rank.js';
import { CHUNKS } from './indexer.js';

export interface ChunkRow {
  id: string;
  caseId: string;
  documentId: string;
  chunk_index: number;
  page_from: number;
  page_to: number;
  text: string;
  heading: string;
  embedding: string;
  embedding_scale: number;
  token_count: number;
}

export interface SearchHit {
  chunkId: string;
  documentId: string;
  documentName: string;
  heading: string;
  pageFrom: number;
  pageTo: number;
  text: string;
  /** Fused RRF score. Comparable within one result set only. */
  score: number;
  /** Which rankers found it — useful in the tool output so the agent can tell an
   *  exact-string hit from a semantic one. */
  matchedBy: ('semantic' | 'keyword')[];
}

// ---- Candidate cache ----

const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_CASES = 8;
const cache = new Map<string, { at: number; rows: ChunkRow[] }>();

export function invalidateCaseIndex(caseId?: string): void {
  if (caseId) cache.delete(caseId);
  else cache.clear();
}

async function loadCaseChunks(admin: PocketBase, caseId: string): Promise<ChunkRow[]> {
  const hit = cache.get(caseId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rows;

  const rows = (await admin.collection(CHUNKS).getFullList({
    filter: admin.filter('caseId = {:caseId}', { caseId }),
    fields: 'id,caseId,documentId,chunk_index,page_from,page_to,text,heading,embedding,embedding_scale,token_count',
    sort: 'documentId,chunk_index',
  })) as unknown as ChunkRow[];

  if (cache.size >= CACHE_MAX_CASES) {
    // Evict the least recently loaded. A worker instance serves many matters;
    // holding every one of them resident is how a background service OOMs.
    let oldestKey: string | null = null;
    let oldestAt = Infinity;
    for (const [key, value] of cache) {
      if (value.at < oldestAt) {
        oldestAt = value.at;
        oldestKey = key;
      }
    }
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(caseId, { at: Date.now(), rows });
  return rows;
}

export interface SearchOptions {
  limit?: number;
  /** How many candidates each ranker contributes to the fusion. */
  poolSize?: number;
  /** Restrict to specific documents (e.g. "search only the two agreements"). */
  documentIds?: string[];
  /** Weight of the semantic ranker relative to keyword. 1 = equal. */
  semanticWeight?: number;
  signal?: AbortSignal;
}

/**
 * Search one case's indexed passages.
 *
 * Degrades honestly: with no embeddings key, or a case that has never been
 * indexed, it returns keyword-only results (or none) rather than pretending. The
 * caller reports which mode ran, so the agent never claims it searched deeply
 * when it did not.
 */
export async function searchCase(
  admin: PocketBase,
  caseId: string,
  query: string,
  opts: SearchOptions = {},
): Promise<{ hits: SearchHit[]; mode: 'hybrid' | 'keyword' | 'empty'; indexedChunks: number }> {
  const limit = opts.limit ?? 8;
  const poolSize = opts.poolSize ?? Math.max(30, limit * 4);

  let rows = await loadCaseChunks(admin, caseId);
  if (opts.documentIds?.length) {
    const wanted = new Set(opts.documentIds);
    rows = rows.filter((r) => wanted.has(r.documentId));
  }
  if (!rows.length) return { hits: [], mode: 'empty', indexedChunks: 0 };

  // Keyword ranking always runs — it is free relative to an API call and it is
  // the half that catches exact terms.
  const keyword = bm25(rows.map((r) => ({ id: r.id, text: r.text })), query);
  const keywordOrdered = [...keyword.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, poolSize)
    .map(([id]) => id);

  let semanticOrdered: string[] = [];
  let mode: 'hybrid' | 'keyword' = 'keyword';
  const queryVec = await embedQuery(query, { signal: opts.signal }).catch(() => null);
  if (queryVec) {
    mode = 'hybrid';
    const scored: { id: string; score: number }[] = [];
    for (const row of rows) {
      if (!row.embedding) continue;
      scored.push({ id: row.id, score: scorePacked(queryVec, row.embedding, row.embedding_scale || 1) });
    }
    scored.sort((a, b) => b.score - a.score);
    semanticOrdered = scored.slice(0, poolSize).map((s) => s.id);
  }

  const fused = rrfFuse([
    { weight: opts.semanticWeight ?? 1, label: 'semantic', ordered: semanticOrdered },
    { weight: 1, label: 'keyword', ordered: keywordOrdered },
  ]);

  const byId = new Map(rows.map((r) => [r.id, r]));
  const top = topIds(fused, limit);

  // Resolve document names in one pass rather than per hit.
  const docIds = [...new Set(top.map((t) => byId.get(t.id)?.documentId).filter(Boolean))] as string[];
  const names = await resolveDocumentNames(admin, docIds);

  const hits: SearchHit[] = [];
  for (const { id, score, matchedBy } of top) {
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

  return { hits, mode, indexedChunks: rows.length };
}

const nameCache = new Map<string, string>();

async function resolveDocumentNames(admin: PocketBase, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const missing: string[] = [];
  for (const id of ids) {
    const cached = nameCache.get(id);
    if (cached) out.set(id, cached);
    else missing.push(id);
  }
  if (missing.length) {
    const params: Record<string, string> = {};
    const clause = missing
      .map((id, i) => {
        params[`d${i}`] = id;
        return `id = {:d${i}}`;
      })
      .join(' || ');
    const rows = await admin
      .collection('documents')
      .getFullList({ filter: admin.filter(clause, params), fields: 'id,name' })
      .catch(() => []);
    for (const row of rows as unknown as { id: string; name: string }[]) {
      nameCache.set(row.id, row.name);
      out.set(row.id, row.name);
    }
  }
  return out;
}

/**
 * How much of a case is indexed. Drives both the tool's honesty ("14 of 31
 * documents are indexed") and the UI's index button state.
 */
export async function indexCoverage(
  admin: PocketBase,
  caseId: string,
): Promise<{ documents: number; indexed: number; chunks: number; pending: number }> {
  const [docs, states] = await Promise.all([
    admin
      .collection('documents')
      .getFullList({ filter: admin.filter('caseId = {:caseId}', { caseId }), fields: 'id,fileType' })
      .catch(() => []),
    admin
      .collection('document_index_state')
      .getFullList({
        filter: admin.filter('caseId = {:caseId}', { caseId }),
        fields: 'documentId,status,chunk_count',
      })
      .catch(() => []),
  ]);

  const files = (docs as unknown as { id: string; fileType?: string }[]).filter((d) => d.fileType !== 'folder');
  const rows = states as unknown as { documentId: string; status: string; chunk_count?: number }[];
  const indexed = rows.filter((s) => s.status === 'indexed');
  const chunks = indexed.reduce((sum, s) => sum + (Number(s.chunk_count) || 0), 0);
  const known = new Set(rows.map((s) => s.documentId));

  return {
    documents: files.length,
    indexed: indexed.length,
    chunks,
    pending: files.filter((f) => !known.has(f.id)).length,
  };
}
