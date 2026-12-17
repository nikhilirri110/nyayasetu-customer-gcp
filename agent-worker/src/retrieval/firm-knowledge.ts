/**
 * The firm's own knowledge: approved precedent documents and the clause bank.
 *
 * This is the layer that makes the product sticky rather than substitutable. Any
 * competent legal AI can draft a competent NDA. Only one that has read the
 * firm's own last forty NDAs can draft the firm's NDA — with the firm's
 * indemnity position, the firm's definition of Confidential Information, and the
 * fallback the partner actually accepts on the third round.
 *
 * Two collections, and the difference matters:
 *
 *   firm_precedents  whole documents from past matters, promoted by a human.
 *                    Retrieval returns the document to draft FROM.
 *   firm_clauses     individual provisions with a negotiating posture and a
 *                    fallback ladder. Retrieval returns wording to drop IN.
 *
 * Both are gated on `approved = true`. An unapproved precedent is worse than no
 * precedent: it silently propagates whatever went wrong in the matter it came
 * from, and nobody downstream can tell. A knowledge lawyer approving a document
 * is the control that makes this safe, so it is enforced in the query, not in
 * the UI.
 *
 * CROSS-MATTER RISK. These searches deliberately cross matter boundaries, which
 * is the one place this product does. Two mitigations are structural rather than
 * advisory: only approved rows are visible, and the retrieved payload is the
 * DRAFTING (title, summary, clause text), never the client's facts. The agent is
 * separately instructed not to carry client-identifying detail across.
 */
import type PocketBase from 'pocketbase';
import { embedQuery } from './embeddings.js';
import { scorePacked } from './quantize.js';
import { bm25, rrfFuse, topIds } from './rank.js';

export interface PrecedentHit {
  id: string;
  documentId: string;
  title: string;
  docType?: string;
  jurisdiction?: string;
  practiceGroup?: string;
  summary?: string;
  /** Best-matching passage from the precedent, when its chunks are indexed. */
  excerpt?: string;
  score: number;
}

export interface ClauseHit {
  id: string;
  title: string;
  category?: string;
  jurisdiction?: string;
  position?: string;
  body: string;
  guidance?: string;
  fallbackTitles?: string[];
  /** False for a platform-seeded clause the firm has not customised. */
  orgOwned: boolean;
  score: number;
}

const CACHE_TTL_MS = 5 * 60_000;
const precedentCache = new Map<string, { at: number; rows: Record<string, unknown>[] }>();
const clauseCache = new Map<string, { at: number; rows: Record<string, unknown>[] }>();

export function invalidateFirmKnowledge(orgId?: string): void {
  if (orgId) {
    precedentCache.delete(orgId);
    clauseCache.delete(orgId);
  } else {
    precedentCache.clear();
    clauseCache.clear();
  }
}

async function loadApproved(
  admin: PocketBase,
  collection: string,
  orgId: string | null,
  cache: Map<string, { at: number; rows: Record<string, unknown>[] }>,
): Promise<Record<string, unknown>[]> {
  const key = orgId ?? '__platform__';
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rows;

  // A row with no org is a platform-seeded default, available to everyone. A row
  // with an org belongs to that firm alone — this is the tenancy boundary for
  // knowledge, so it is a filter, never a post-filter in JS.
  const filter = orgId
    ? admin.filter('approved = true && (org = {:orgId} || org = "")', { orgId })
    : 'approved = true && org = ""';
  const rows = (await admin
    .collection(collection)
    .getFullList({ filter })
    .catch(() => [])) as unknown as Record<string, unknown>[];
  cache.set(key, { at: Date.now(), rows });
  return rows;
}

export interface PrecedentOptions {
  docType?: string;
  jurisdiction?: string;
  practiceGroup?: string;
  limit?: number;
}

export async function searchPrecedent(
  admin: PocketBase,
  orgId: string,
  query: string,
  opts: PrecedentOptions = {},
): Promise<PrecedentHit[]> {
  const limit = opts.limit ?? 5;
  let rows = await loadApproved(admin, 'firm_precedents', orgId, precedentCache);

  const matches = (value: unknown, want?: string) =>
    !want || String(value ?? '').toLowerCase().includes(want.toLowerCase());
  rows = rows.filter(
    (r) =>
      matches(r.doc_type, opts.docType) &&
      matches(r.jurisdiction, opts.jurisdiction) &&
      matches(r.practice_group, opts.practiceGroup),
  );
  if (!rows.length) return [];

  // Precedents carry no embedding of their own — the searchable surface is
  // title + type + summary + tags, which is short, high-signal, and exactly what
  // a lawyer types when hunting for prior art. BM25 alone is the right tool for
  // that; the semantic half comes from the precedent's indexed CHUNKS below.
  const docs = rows.map((r) => ({
    id: String(r.id),
    text: [r.title, r.doc_type, r.jurisdiction, r.practice_group, r.summary, (r.tags as string[] | undefined)?.join(' ')]
      .filter(Boolean)
      .join(' \n '),
  }));
  const keyword = bm25(docs, query);
  const keywordOrdered = [...keyword.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

  // Second ranker: the best passage inside each precedent, from the same chunk
  // index the vault search uses. This is what finds a precedent whose TITLE says
  // nothing about the clause you need but whose body has exactly it.
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const docIdOf = new Map(rows.map((r) => [String(r.id), String(r.documentId)]));
  const excerpts = new Map<string, string>();
  let semanticOrdered: string[] = [];

  const queryVec = await embedQuery(query).catch(() => null);
  if (queryVec) {
    const documentIds = [...docIdOf.values()].filter(Boolean);
    if (documentIds.length) {
      const chunks = await loadPrecedentChunks(admin, orgId, documentIds);
      const bestByDocument = new Map<string, { score: number; text: string }>();
      for (const chunk of chunks) {
        if (!chunk.embedding) continue;
        const score = scorePacked(queryVec, chunk.embedding, chunk.embedding_scale || 1);
        const prev = bestByDocument.get(chunk.documentId);
        if (!prev || score > prev.score) bestByDocument.set(chunk.documentId, { score, text: chunk.text });
      }
      const scored: { id: string; score: number }[] = [];
      for (const [precedentId, documentId] of docIdOf) {
        const best = bestByDocument.get(documentId);
        if (!best) continue;
        scored.push({ id: precedentId, score: best.score });
        excerpts.set(precedentId, best.text.slice(0, 700));
      }
      scored.sort((a, b) => b.score - a.score);
      semanticOrdered = scored.map((s) => s.id);
    }
  }

  const fused = rrfFuse([
    { weight: 1, label: 'semantic' as const, ordered: semanticOrdered },
    { weight: 1, label: 'keyword' as const, ordered: keywordOrdered },
  ]);

  return topIds(fused, limit)
    .map(({ id, score }): PrecedentHit | null => {
      const row = byId.get(id);
      if (!row) return null;
      return {
        id,
        documentId: String(row.documentId ?? ''),
        title: String(row.title ?? 'Untitled precedent'),
        docType: (row.doc_type as string) || undefined,
        jurisdiction: (row.jurisdiction as string) || undefined,
        practiceGroup: (row.practice_group as string) || undefined,
        summary: (row.summary as string) || undefined,
        excerpt: excerpts.get(id),
        score,
      };
    })
    .filter((hit): hit is PrecedentHit => hit !== null);
}

interface PrecedentChunkRow {
  documentId: string;
  text: string;
  embedding: string;
  embedding_scale: number;
}

async function loadPrecedentChunks(
  admin: PocketBase,
  orgId: string,
  documentIds: string[],
): Promise<PrecedentChunkRow[]> {
  const out: PrecedentChunkRow[] = [];
  // Chunked OR-filter: PocketBase rejects filters over ~3.5k characters, and a
  // firm with 200 precedents would blow that in one query.
  for (let i = 0; i < documentIds.length; i += 30) {
    const params: Record<string, string> = {};
    const clause = documentIds
      .slice(i, i + 30)
      .map((id, n) => {
        params[`d${n}`] = id;
        return `documentId = {:d${n}}`;
      })
      .join(' || ');
    const rows = await admin
      .collection('document_chunks')
      .getFullList({
        filter: admin.filter(`is_precedent = true && (${clause})`, params),
        fields: 'documentId,text,embedding,embedding_scale',
      })
      .catch(() => []);
    out.push(...(rows as unknown as PrecedentChunkRow[]));
  }
  return out;
}

export interface ClauseOptions {
  position?: string;
  jurisdiction?: string;
  category?: string;
  limit?: number;
}

export async function searchClauses(
  admin: PocketBase,
  orgId: string | null,
  query: string,
  opts: ClauseOptions = {},
): Promise<ClauseHit[]> {
  const limit = opts.limit ?? 5;
  let rows = await loadApproved(admin, 'firm_clauses', orgId, clauseCache);

  const matches = (value: unknown, want?: string) =>
    !want || String(value ?? '').toLowerCase().includes(want.toLowerCase());
  rows = rows.filter(
    (r) =>
      matches(r.position, opts.position) &&
      matches(r.jurisdiction, opts.jurisdiction) &&
      matches(r.category, opts.category),
  );
  if (!rows.length) return [];

  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const keyword = bm25(
    rows.map((r) => ({
      id: String(r.id),
      text: [r.title, r.category, r.jurisdiction, r.guidance, r.body, (r.tags as string[] | undefined)?.join(' ')]
        .filter(Boolean)
        .join(' \n '),
    })),
    query,
  );
  const keywordOrdered = [...keyword.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

  let semanticOrdered: string[] = [];
  const queryVec = await embedQuery(query).catch(() => null);
  if (queryVec) {
    const scored: { id: string; score: number }[] = [];
    for (const row of rows) {
      const embedding = row.embedding as string | undefined;
      if (!embedding) continue;
      scored.push({
        id: String(row.id),
        score: scorePacked(queryVec, embedding, Number(row.embedding_scale) || 1),
      });
    }
    scored.sort((a, b) => b.score - a.score);
    semanticOrdered = scored.map((s) => s.id);
  }

  const fused = rrfFuse([
    { weight: 1, label: 'semantic' as const, ordered: semanticOrdered },
    { weight: 1, label: 'keyword' as const, ordered: keywordOrdered },
  ]);

  const titleOf = (id: string) => String(byId.get(id)?.title ?? id);

  return topIds(fused, limit)
    .map(({ id, score }): ClauseHit | null => {
      const row = byId.get(id);
      if (!row) return null;
      const fallbacks = Array.isArray(row.fallbacks) ? (row.fallbacks as string[]) : [];
      return {
        id,
        title: String(row.title ?? 'Untitled clause'),
        category: (row.category as string) || undefined,
        jurisdiction: (row.jurisdiction as string) || undefined,
        position: (row.position as string) || undefined,
        body: String(row.body ?? ''),
        guidance: (row.guidance as string) || undefined,
        fallbackTitles: fallbacks.length ? fallbacks.map(titleOf) : undefined,
        orgOwned: Boolean(row.org),
        score,
      };
    })
    .filter((hit): hit is ClauseHit => hit !== null);
}

/**
 * Bump a clause's usage counter. Fire-and-forget: knowing which clauses actually
 * get used is how a knowledge lawyer prunes a library that has grown to 400
 * entries nobody reads, and it must never be able to fail a drafting run.
 */
export async function recordClauseUse(admin: PocketBase | null, clauseId: string): Promise<void> {
  if (!admin) return;
  try {
    await admin.collection('firm_clauses').update(clauseId, { 'usage_count+': 1 });
  } catch {
    /* counters are advisory */
  }
}
