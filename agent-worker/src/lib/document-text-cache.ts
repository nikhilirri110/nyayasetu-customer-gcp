/**
 * Cached extracted text for vault documents.
 *
 * `readDocumentText` used to download a document's bytes and re-parse them on EVERY
 * read — and re-run Claude vision OCR on every scanned PDF. Sampling production
 * found 0 of 500 documents had any stored text, so an 80-document case cost 80
 * downloads and up to 80 OCR calls *per message*. That, not storage, is what made
 * the case-wide corpus unreachable.
 *
 * Text is now extracted once and stored in the `document_text` collection, keyed by
 * document id. Reads hit the cache; a miss extracts and writes back, so the 1,665
 * documents that predate this warm up on first use without an upfront backfill.
 *
 * A failed extraction is cached too (`status: 'failed'`), with its reason — retrying
 * OCR on every read of a genuinely unreadable scan is exactly the cost we're removing.
 * Callers can force a re-extract with `refresh` when a document's bytes change.
 */
import type PocketBase from 'pocketbase';

export type ExtractionStatus = 'ok' | 'empty' | 'failed';
export type ExtractionMethod = 'text' | 'ocr';

export interface CachedText {
  text: string;
  status: ExtractionStatus;
  method?: ExtractionMethod;
  chars: number;
  note?: string;
}

/**
 * Look up a document's cached text. Returns null on a miss (or on any error —
 * the cache is an optimization and must never fail a read).
 */
export async function getCachedText(pb: PocketBase, docId: string): Promise<CachedText | null> {
  try {
    const rec: any = await pb
      .collection('document_text')
      .getFirstListItem(`docId = "${docId}"`, { $autoCancel: false });
    if (!rec) return null;
    return {
      text: rec.text || '',
      status: (rec.status as ExtractionStatus) || 'ok',
      method: rec.method || undefined,
      chars: typeof rec.chars === 'number' ? rec.chars : (rec.text || '').length,
      note: rec.note || undefined,
    };
  } catch {
    // 404 (not cached yet) and permission/network errors look the same here, and
    // both mean the same thing to the caller: extract it.
    return null;
  }
}

/**
 * Store a document's extracted text, replacing any existing row. Never throws — a
 * cache write failure must not fail the read that produced the text.
 */
export async function putCachedText(
  pb: PocketBase,
  opts: { docId: string; caseId?: string; text: string; status: ExtractionStatus; method?: ExtractionMethod; note?: string },
): Promise<void> {
  const body = {
    docId: opts.docId,
    caseId: opts.caseId || '',
    text: opts.text,
    status: opts.status,
    ...(opts.method ? { method: opts.method } : {}),
    chars: opts.text.length,
    note: opts.note || '',
  };

  try {
    const existing: any = await pb
      .collection('document_text')
      .getFirstListItem(`docId = "${opts.docId}"`, { $autoCancel: false })
      .catch(() => null);
    if (existing?.id) {
      await pb.collection('document_text').update(existing.id, body, { $autoCancel: false });
    } else {
      await pb.collection('document_text').create(body, { $autoCancel: false });
    }
  } catch (err) {
    // A unique-index collision means a concurrent run cached it first — which is
    // the desired end state, so treat it as success.
    console.warn(`[doc-text] could not cache text for ${opts.docId}:`, (err as Error).message);
  }
}

/** Drop a document's cached text — call when its bytes are replaced. */
export async function invalidateCachedText(pb: PocketBase, docId: string): Promise<void> {
  try {
    const existing: any = await pb
      .collection('document_text')
      .getFirstListItem(`docId = "${docId}"`, { $autoCancel: false })
      .catch(() => null);
    if (existing?.id) await pb.collection('document_text').delete(existing.id, { $autoCancel: false });
  } catch (err) {
    console.warn(`[doc-text] could not invalidate ${docId}:`, (err as Error).message);
  }
}

/**
 * Cached text for many documents in one query — used to build the run workspace's
 * case corpus without issuing one request per document. Returns a map keyed by
 * document id; documents with no cached row are simply absent.
 */
export async function getCachedTextBatch(
  pb: PocketBase,
  docIds: string[],
): Promise<Map<string, CachedText>> {
  const out = new Map<string, CachedText>();
  if (docIds.length === 0) return out;

  // PocketBase filters are a query string, so a few hundred ids would produce an
  // unreasonably long URL. Chunk it.
  const CHUNK = 50;
  for (let i = 0; i < docIds.length; i += CHUNK) {
    const chunk = docIds.slice(i, i + CHUNK);
    const filter = chunk.map((id) => `docId = "${id}"`).join(' || ');
    try {
      const rows: any[] = await pb
        .collection('document_text')
        .getFullList({ filter, $autoCancel: false });
      for (const rec of rows) {
        out.set(rec.docId, {
          text: rec.text || '',
          status: (rec.status as ExtractionStatus) || 'ok',
          method: rec.method || undefined,
          chars: typeof rec.chars === 'number' ? rec.chars : (rec.text || '').length,
          note: rec.note || undefined,
        });
      }
    } catch (err) {
      console.warn('[doc-text] batch lookup failed:', (err as Error).message);
    }
  }
  return out;
}
