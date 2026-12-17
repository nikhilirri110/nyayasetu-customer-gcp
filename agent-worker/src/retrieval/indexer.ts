/**
 * Vault indexing: a document becomes retrievable passages.
 *
 * Runs in the worker rather than the app for three reasons: extraction, OCR and
 * the text cache already live here; embedding a 400-page deed pack takes longer
 * than a serverless request should; and indexing is naturally a durable job, so
 * a failure retries instead of leaving a half-indexed matter behind.
 *
 * The pipeline is:
 *
 *   pages -> clause-aware chunks -> embeddings -> document_chunks
 *
 * with `document_index_state` recording the outcome per document. Re-indexing is
 * content-addressed: if the sha256 of the extracted text matches what was
 * indexed last time, the document is skipped without spending a token. That
 * makes "index the whole case" cheap to call repeatedly, which in turn makes it
 * safe to call automatically after every upload.
 *
 * All writes use the SUPERUSER client. `document_chunks` has no API rules (see
 * scripts/setup-v4.mjs for why a membership back-reference rule would have been
 * subtly wrong), so access control happens at read time in access.ts.
 */
import { createHash } from 'node:crypto';
import type PocketBase from 'pocketbase';
import { extractTextFromBuffer } from '../lib/extract-document-text.js';
import { getCachedText } from '../lib/document-text-cache.js';
import { config } from '../config.js';
import { chunkDocument, estimateTokens, type Chunk, type PageText } from './chunker.js';
import { embedBatch, embeddingCostUsd, embeddingsAvailable } from './embeddings.js';
import { EMBEDDING_MODEL } from './quantize.js';

export const CHUNKS = 'document_chunks';
export const INDEX_STATE = 'document_index_state';

export interface IndexResult {
  documentId: string;
  status: 'indexed' | 'skipped' | 'failed' | 'unsupported';
  chunkCount: number;
  tokens: number;
  costUsd: number;
  note?: string;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Per-page text for a document.
 *
 * PDFs go through unpdf with `mergePages: false`, which is the whole reason page
 * anchors are real rather than estimated. Everything else has no page layout, so
 * it comes back as one entry with page 0 — see PageText.
 *
 * The `document_text` cache is consulted first for non-PDFs and used as the
 * fallback for a PDF whose text layer unpdf cannot see (a scan), since that
 * cache is where the vision/OCR transcription already landed.
 */
export async function extractPages(
  pb: PocketBase,
  doc: Record<string, unknown>,
): Promise<{ pages: PageText[]; note?: string }> {
  const id = String(doc.id);
  const name = String(doc.name || `document-${id}`);
  const isPdf = name.toLowerCase().endsWith('.pdf') || String(doc.fileType || '').includes('pdf');

  const cached = await getCachedText(pb, id).catch(() => null);

  if (!isPdf) {
    if (cached?.status === 'ok' && cached.text.trim()) {
      return { pages: [{ page: 0, text: cached.text }] };
    }
    // Not cached yet — pull and parse it directly. This mirrors readDocumentText's
    // non-OCR path; we deliberately do NOT trigger vision OCR from the indexer,
    // because a background index must not quietly spend Opus tokens on a scan.
    const buffer = await downloadFile(pb, doc);
    if (!buffer) return { pages: [], note: 'no file attached' };
    const result = await extractTextFromBuffer(buffer, name, String(doc.fileType || ''));
    if (result.status === 'success' && result.text.trim()) {
      return { pages: [{ page: 0, text: result.text }] };
    }
    return { pages: [], note: result.error || 'no extractable text' };
  }

  const buffer = await downloadFile(pb, doc);
  if (buffer) {
    try {
      const { extractText } = await import('unpdf');
      const result = await extractText(new Uint8Array(buffer), { mergePages: false });
      const raw = result.text;
      const pageTexts = Array.isArray(raw) ? raw : [String(raw ?? '')];
      const pages = pageTexts
        .map((text, i) => ({ page: i + 1, text: String(text ?? '') }))
        .filter((p) => p.text.trim());
      if (pages.length) return { pages };
    } catch (err) {
      // Fall through to the cache below — a malformed PDF is not a reason to
      // lose the OCR transcription we may already have.
      console.warn(`[index] unpdf failed for ${name}:`, (err as Error).message);
    }
  }

  if (cached?.status === 'ok' && cached.text.trim()) {
    return {
      pages: [{ page: 0, text: cached.text }],
      note: 'no PDF text layer; indexed the cached transcription without page anchors',
    };
  }
  return { pages: [], note: 'no text layer and no cached transcription (run a read of this document first to OCR it)' };
}

async function downloadFile(pb: PocketBase, doc: Record<string, unknown>): Promise<ArrayBuffer | null> {
  const file = doc.file as string | { filename?: string; name?: string } | undefined;
  const filename = typeof file === 'string' ? file : file?.filename || file?.name;
  if (!filename) return null;
  const base = `${config.pocketbaseUrl}/api/files/documents/${String(doc.id)}/${filename}`;
  let url = base;
  try {
    const token = await pb.files.getToken();
    if (token) url = `${base}?token=${token}`;
  } catch {
    /* unsigned URL is fine for a public file */
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

async function writeIndexState(
  admin: PocketBase,
  documentId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  try {
    const existing = await admin
      .collection(INDEX_STATE)
      .getFirstListItem(admin.filter('documentId = {:documentId}', { documentId }));
    await admin.collection(INDEX_STATE).update(existing.id, patch);
  } catch {
    try {
      await admin.collection(INDEX_STATE).create({ documentId, ...patch });
    } catch (err) {
      console.warn(`[index] could not record state for ${documentId}:`, (err as Error).message);
    }
  }
}

/**
 * How many chunk writes/deletes to have in flight at once.
 *
 * A 400-page deed pack is ~1,200 chunks. Serially that is 1,200 round-trips to
 * PocketBase, which dominates the wall-clock of an index far more than the
 * embedding call does. Twelve keeps it fast without opening enough sockets to
 * make PocketBase the thing that falls over.
 */
const WRITE_CONCURRENCY = 12;

/** Run `task` over `items` with bounded concurrency, ignoring individual failures. */
async function inBatches<T>(items: T[], task: (item: T) => Promise<unknown>): Promise<number> {
  let done = 0;
  for (let i = 0; i < items.length; i += WRITE_CONCURRENCY) {
    const slice = items.slice(i, i + WRITE_CONCURRENCY);
    const settled = await Promise.allSettled(slice.map(task));
    done += settled.filter((r) => r.status === 'fulfilled').length;
  }
  return done;
}

async function deleteChunks(admin: PocketBase, documentId: string): Promise<void> {
  const stale = await admin
    .collection(CHUNKS)
    .getFullList({ filter: admin.filter('documentId = {:documentId}', { documentId }), fields: 'id' })
    .catch(() => []);
  await inBatches(stale, (row) => admin.collection(CHUNKS).delete(row.id));
}

/**
 * Index one vault document. Idempotent and content-addressed.
 *
 * `force` re-indexes even when the content hash is unchanged — needed after an
 * embedding-model or chunker change, not for ordinary use.
 */
export async function indexDocument(
  admin: PocketBase,
  documentId: string,
  opts: { force?: boolean; orgId?: string; signal?: AbortSignal } = {},
): Promise<IndexResult> {
  const base: IndexResult = { documentId, status: 'failed', chunkCount: 0, tokens: 0, costUsd: 0 };

  if (!embeddingsAvailable()) {
    return { ...base, status: 'skipped', note: 'OPENAI_API_KEY is not set; deep retrieval is disabled' };
  }

  let doc: Record<string, unknown>;
  try {
    doc = (await admin.collection('documents').getOne(documentId)) as unknown as Record<string, unknown>;
  } catch (err) {
    return { ...base, note: `document not found: ${(err as Error).message}` };
  }

  if (doc.fileType === 'folder') {
    return { ...base, status: 'skipped', note: 'folder' };
  }

  const caseId = String(doc.caseId || '');
  if (!caseId) return { ...base, status: 'skipped', note: 'document is not attached to a case' };

  await writeIndexState(admin, documentId, { caseId, status: 'indexing', error: '' });

  let pages: PageText[];
  let note: string | undefined;
  try {
    ({ pages, note } = await extractPages(admin, doc));
  } catch (err) {
    const message = (err as Error).message;
    await writeIndexState(admin, documentId, { caseId, status: 'failed', error: message.slice(0, 900) });
    return { ...base, note: message };
  }

  const fullText = pages.map((p) => p.text).join('\n');
  if (!fullText.trim()) {
    await writeIndexState(admin, documentId, {
      caseId,
      status: 'skipped',
      error: (note || 'no extractable text').slice(0, 900),
      chunk_count: 0,
    });
    return { ...base, status: 'unsupported', note: note || 'no extractable text' };
  }

  const hash = sha256(`${EMBEDDING_MODEL}:${fullText}`);
  if (!opts.force) {
    const prior = await admin
      .collection(INDEX_STATE)
      .getFirstListItem(admin.filter('documentId = {:documentId}', { documentId }))
      .catch(() => null);
    const priorHash = (prior as unknown as { content_hash?: string } | null)?.content_hash;
    const priorCount = Number((prior as unknown as { chunk_count?: number } | null)?.chunk_count) || 0;
    if (priorHash === hash && priorCount > 0) {
      await writeIndexState(admin, documentId, { caseId, status: 'indexed' });
      return { ...base, status: 'skipped', chunkCount: priorCount, note: 'unchanged since last index' };
    }
  }

  const chunks: Chunk[] = chunkDocument(pages);
  if (!chunks.length) {
    await writeIndexState(admin, documentId, { caseId, status: 'skipped', chunk_count: 0, content_hash: hash });
    return { ...base, status: 'unsupported', note: 'produced no chunks' };
  }

  let embedded;
  try {
    embedded = await embedBatch(
      chunks.map((c) => c.text),
      { signal: opts.signal },
    );
  } catch (err) {
    const message = (err as Error).message;
    await writeIndexState(admin, documentId, { caseId, status: 'failed', error: message.slice(0, 900) });
    return { ...base, note: message };
  }
  if (!embedded) {
    return { ...base, status: 'skipped', note: 'embeddings unavailable' };
  }

  // Replace rather than merge: a re-index must not leave passages from the
  // previous revision of the document lying around to be cited as current.
  await deleteChunks(admin, documentId);

  const isPrecedent = await admin
    .collection('firm_precedents')
    .getFirstListItem(admin.filter('documentId = {:documentId} && approved = true', { documentId }))
    .then(() => true)
    .catch(() => false);

  const rows = chunks.map((chunk, i) => ({
    caseId,
    documentId,
    ...(opts.orgId ? { org: opts.orgId } : {}),
    chunk_index: chunk.index,
    page_from: chunk.pageFrom,
    page_to: chunk.pageTo,
    text: chunk.text.slice(0, 8000),
    heading: chunk.heading.slice(0, 400),
    embedding: embedded.vectors[i].embedding,
    embedding_dims: embedded.vectors[i].dims,
    embedding_scale: embedded.vectors[i].scale,
    token_count: chunk.tokenCount,
    content_hash: hash,
    model: EMBEDDING_MODEL,
    is_precedent: isPrecedent,
  }));
  const written = await inBatches(rows, (row) => admin.collection(CHUNKS).create(row));
  if (written < rows.length) {
    console.warn(`[index] ${rows.length - written} of ${rows.length} chunks failed for ${documentId}`);
  }

  const costUsd = embeddingCostUsd(embedded.tokens);
  await writeIndexState(admin, documentId, {
    caseId,
    status: written ? 'indexed' : 'failed',
    chunk_count: written,
    char_count: fullText.length,
    content_hash: hash,
    model: EMBEDDING_MODEL,
    cost_usd: costUsd,
    error: written ? '' : 'every chunk write failed',
  });

  return {
    documentId,
    status: written ? 'indexed' : 'failed',
    chunkCount: written,
    tokens: embedded.tokens,
    costUsd,
    note,
  };
}

/**
 * Index every document in a case that needs it. Sequential on purpose: a matter
 * with 400 documents fanned out in parallel would hit both PocketBase and the
 * embeddings rate limit, and this runs in the background where wall-clock is the
 * cheapest thing to spend.
 */
export async function indexCase(
  admin: PocketBase,
  caseId: string,
  opts: { force?: boolean; orgId?: string; limit?: number; signal?: AbortSignal } = {},
): Promise<{ results: IndexResult[]; totalCostUsd: number }> {
  const listDocuments = () =>
    admin
      .collection('documents')
      .getFullList({
        filter: admin.filter('caseId = {:caseId}', { caseId }),
        fields: 'id,name,fileType',
        sort: '-created',
      })
      .catch(() => [] as { id: string; fileType?: string }[]);

  const results: IndexResult[] = [];
  const seen = new Set<string>();
  let totalCostUsd = 0;
  let remaining = opts.limit ?? Infinity;

  // Re-enumerate between passes. Indexing a large matter takes minutes, and the
  // single most likely thing to happen during those minutes is someone
  // uploading another document — the producer deduplicates on the case, so that
  // upload does NOT get its own job and would otherwise be silently skipped
  // until the next manual index. Two extra passes covers that; the bound stops
  // a steady trickle of uploads from keeping one job running forever.
  for (let pass = 0; pass < 3; pass++) {
    if (opts.signal?.aborted || remaining <= 0) break;

    const pending = (await listDocuments()).filter(
      (doc) => !seen.has(doc.id) && (doc as { fileType?: string }).fileType !== 'folder',
    );
    if (!pending.length) break;

    for (const doc of pending) {
      if (opts.signal?.aborted || remaining <= 0) break;
      seen.add(doc.id);
      remaining--;
      const result = await indexDocument(admin, doc.id, opts);
      results.push(result);
      totalCostUsd += result.costUsd;
    }
  }

  return { results, totalCostUsd };
}

/** Total tokens a chunk set will cost to embed — used to preview index cost in the UI. */
export function estimateIndexTokens(text: string): number {
  return estimateTokens(text);
}
