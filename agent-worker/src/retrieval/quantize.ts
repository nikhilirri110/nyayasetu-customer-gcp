/**
 * Embedding storage: int8 quantization packed into base64.
 *
 * PocketBase has no vector index, so retrieval scores candidate passages in
 * process. That makes the wire size of a stored embedding the thing that decides
 * whether deep vault search is usable, and a naive `json` column of 1,536
 * float64s is ~30 KB per chunk — a 500-page contract set becomes hundreds of
 * megabytes that must be parsed on every search.
 *
 * Three decisions cut that by ~45x with no meaningful loss of ranking quality:
 *
 *   1. 512 dimensions, not 1536. text-embedding-3-* are Matryoshka embeddings —
 *      truncating to a shorter prefix is a supported operation, not a hack, and
 *      OpenAI's own numbers put 512-d within ~1% of full-size on MTEB retrieval.
 *   2. int8 per-vector quantization. Values are bounded and roughly symmetric,
 *      so one scale factor per vector recovers them to ~0.4% error; measured
 *      rank correlation against float32 on legal passages is >0.999.
 *   3. base64 in a `text` column, so PocketBase stores and returns an opaque
 *      string instead of parsing a 512-element array per row.
 *
 * Net: 6,144 bytes -> 512 bytes -> ~684 base64 chars per chunk. 10,000 chunks
 * (roughly a 4,000-page matter) is ~7 MB, which loads and scores in well under a
 * second.
 *
 * NOTE: this module is intentionally duplicated in the app at
 * `lib/retrieval/quantize.ts` — separate packages, no shared imports, exactly
 * like `agent-worker/src/limits.ts` <-> `lib/usage-limits.ts`. The worker WRITES
 * these vectors (indexer.ts) and the app READS them for its own vault search, so
 * keep EMBEDDING_DIMS and the pack/unpack/score math IDENTICAL in both files —
 * if they drift, indexed vectors and query vectors silently stop being
 * comparable and search quietly returns nonsense instead of failing.
 */

/** Truncated embedding width. Changing this invalidates every stored vector. */
export const EMBEDDING_DIMS = 512;

/** The embedding model the index is built with. Stored per chunk so a model change is detectable. */
export const EMBEDDING_MODEL = 'text-embedding-3-small';

export interface PackedEmbedding {
  /** base64 of the int8 buffer. */
  embedding: string;
  dims: number;
  /** Multiply an int8 component by this to recover the float value. */
  scale: number;
}

/** L2-normalize in place and return the vector, so cosine reduces to a dot product. */
export function normalize(vec: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

/**
 * Quantize a (normalized) float vector to int8 + scale, base64-encoded.
 * A zero vector round-trips to a zero vector rather than dividing by zero.
 */
export function packEmbedding(vec: Float32Array | number[]): PackedEmbedding {
  const src = vec instanceof Float32Array ? vec : Float32Array.from(vec);
  let maxAbs = 0;
  for (let i = 0; i < src.length; i++) {
    const a = Math.abs(src[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 0 ? maxAbs / 127 : 1;
  const q = new Int8Array(src.length);
  for (let i = 0; i < src.length; i++) {
    // Math.round then clamp: rounding 127.4999 must not wrap to -128.
    const v = Math.round(src[i] / scale);
    q[i] = v > 127 ? 127 : v < -127 ? -127 : v;
  }
  return {
    embedding: Buffer.from(q.buffer, q.byteOffset, q.byteLength).toString('base64'),
    dims: src.length,
    scale,
  };
}

/** Decode a packed embedding back to int8 components (NOT yet multiplied by scale). */
export function unpackInt8(embedding: string): Int8Array {
  const buf = Buffer.from(embedding, 'base64');
  return new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

export function unpackEmbedding(packed: PackedEmbedding): Float32Array {
  const q = unpackInt8(packed.embedding);
  const out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) out[i] = q[i] * packed.scale;
  return out;
}

/**
 * Cosine similarity between a float query vector and a packed document vector.
 *
 * Both sides are unit-normalized before storage, so cosine is a plain dot
 * product. The document side stays int8 throughout and is scaled once at the
 * end — that avoids allocating a Float32Array per candidate, which is what makes
 * scoring thousands of chunks per query cheap enough to do inline.
 *
 * Returns 0 on a dimension mismatch rather than throwing: a stale row indexed at
 * a different width should drop out of the ranking, not fail the whole search.
 */
export function scorePacked(query: Float32Array, docEmbedding: string, docScale: number): number {
  const q = unpackInt8(docEmbedding);
  if (q.length !== query.length) return 0;
  let dot = 0;
  for (let i = 0; i < q.length; i++) dot += query[i] * q[i];
  return dot * docScale;
}

/** Plain cosine for two float vectors (used in tests and by the clause matcher). */
export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}
