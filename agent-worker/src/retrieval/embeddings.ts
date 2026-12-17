/**
 * Embedding generation for the vault index.
 *
 * Deliberately NOT the Claude path: embeddings are a commodity, they are called
 * thousands of times per matter, and the cost difference is three orders of
 * magnitude. `text-embedding-3-small` at 512 dimensions costs $0.02 per million
 * tokens — indexing a 500-page contract set is about a cent. That is what makes
 * "index the whole vault on upload" a default rather than a paid add-on.
 *
 * The worker already carries OPENAI_API_KEY for the platform's lightweight
 * routes, so this adds no new secret. When the key is absent, every function
 * here returns null and the caller falls back to keyword search rather than
 * failing the run — deep retrieval is an enhancement over `search_case_files`,
 * never a prerequisite for it.
 */
import { config } from '../config.js';
import { EMBEDDING_DIMS, EMBEDDING_MODEL, normalize, packEmbedding, type PackedEmbedding } from './quantize.js';

const ENDPOINT = 'https://api.openai.com/v1/embeddings';

/** $ per 1M tokens for text-embedding-3-small. Used to attribute index cost to the matter. */
export const EMBEDDING_COST_PER_MTOK = 0.02;

export function embeddingsAvailable(): boolean {
  return Boolean(config.openaiApiKey);
}

interface EmbeddingResponse {
  data: { embedding: number[]; index: number }[];
  usage?: { total_tokens?: number };
}

/**
 * Embed a batch of texts. Returns packed (int8/base64) vectors ready to store,
 * in the same order as the input, plus the tokens billed.
 *
 * Batches are capped at 96 inputs — OpenAI accepts far more, but a smaller batch
 * bounds the blast radius of a retry and keeps a single failed request from
 * throwing away several minutes of indexing work.
 */
export async function embedBatch(
  texts: string[],
  opts: { signal?: AbortSignal } = {},
): Promise<{ vectors: PackedEmbedding[]; tokens: number } | null> {
  if (!embeddingsAvailable() || !texts.length) return null;

  const vectors: PackedEmbedding[] = [];
  let tokens = 0;

  for (let i = 0; i < texts.length; i += 96) {
    const batch = texts.slice(i, i + 96).map((t) => t.slice(0, 8000) || ' ');
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: batch, dimensions: EMBEDDING_DIMS }),
      signal: opts.signal,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Embedding request failed (${res.status}): ${detail.slice(0, 300)}`);
    }

    const body = (await res.json()) as EmbeddingResponse;
    // The API documents that `data` comes back in input order, but it also
    // carries an explicit index — trust the index, because a silent reordering
    // would attach every passage to the wrong vector and be invisible in testing.
    const ordered = new Array<number[]>(batch.length);
    for (const item of body.data) ordered[item.index] = item.embedding;
    for (const vec of ordered) {
      if (!vec) throw new Error('Embedding response was missing an entry');
      vectors.push(packEmbedding(normalize(Float32Array.from(vec))));
    }
    tokens += body.usage?.total_tokens ?? 0;
  }

  return { vectors, tokens };
}

/** Embed one query string, returned as a normalized float vector ready to score against. */
export async function embedQuery(text: string, opts: { signal?: AbortSignal } = {}): Promise<Float32Array | null> {
  if (!embeddingsAvailable() || !text.trim()) return null;
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.openaiApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: text.slice(0, 8000), dimensions: EMBEDDING_DIMS }),
    signal: opts.signal,
  });
  if (!res.ok) return null;
  const body = (await res.json()) as EmbeddingResponse;
  const vec = body.data?.[0]?.embedding;
  return vec ? normalize(Float32Array.from(vec)) : null;
}

export function embeddingCostUsd(tokens: number): number {
  return (tokens / 1_000_000) * EMBEDDING_COST_PER_MTOK;
}
