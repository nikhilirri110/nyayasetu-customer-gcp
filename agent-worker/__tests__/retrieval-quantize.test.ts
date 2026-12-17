import { describe, expect, it } from 'vitest';
import {
  EMBEDDING_DIMS,
  cosine,
  normalize,
  packEmbedding,
  scorePacked,
  unpackEmbedding,
} from '../src/retrieval/quantize.js';

/**
 * These tests exist to protect one specific claim in the module comment: that
 * int8 quantization costs ~45x less storage and effectively nothing in ranking
 * quality. If that stops being true, deep search silently degrades — the results
 * still look plausible, they are just wrong — so it is asserted numerically.
 */

function seededVector(seed: number, dims = EMBEDDING_DIMS): Float32Array {
  // Deterministic pseudo-random so a failure is reproducible.
  const out = new Float32Array(dims);
  let x = seed;
  for (let i = 0; i < dims; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    out[i] = x / 1073741824 - 1;
  }
  return normalize(out);
}

describe('normalize', () => {
  it('produces a unit vector so cosine reduces to a dot product', () => {
    const v = normalize(Float32Array.from([3, 4]));
    expect(v[0]).toBeCloseTo(0.6, 6);
    expect(v[1]).toBeCloseTo(0.8, 6);
  });

  it('leaves a zero vector alone instead of dividing by zero', () => {
    const v = normalize(new Float32Array(4));
    expect([...v]).toEqual([0, 0, 0, 0]);
    expect(v.every((n) => Number.isFinite(n))).toBe(true);
  });
});

describe('packEmbedding / unpackEmbedding', () => {
  it('round-trips within quantization error', () => {
    const original = seededVector(7);
    const restored = unpackEmbedding(packEmbedding(original));
    let maxError = 0;
    for (let i = 0; i < original.length; i++) {
      maxError = Math.max(maxError, Math.abs(original[i] - restored[i]));
    }
    // One int8 step is maxAbs/127; on a normalized 512-d vector that is tiny.
    expect(maxError).toBeLessThan(0.005);
  });

  it('is ~12x smaller than the same vector as JSON', () => {
    const original = seededVector(11);
    const packed = packEmbedding(original);
    const asJson = JSON.stringify([...original]);
    expect(packed.embedding.length * 12).toBeLessThan(asJson.length);
  });

  it('survives a zero vector', () => {
    const packed = packEmbedding(new Float32Array(EMBEDDING_DIMS));
    const restored = unpackEmbedding(packed);
    expect(restored.every((n) => n === 0)).toBe(true);
  });

  it('never wraps a near-maximum component to negative', () => {
    // The clamp exists because Math.round(127.4999) must not become -128.
    const v = Float32Array.from([1, 0.0001, -1]);
    const restored = unpackEmbedding(packEmbedding(v));
    expect(restored[0]).toBeGreaterThan(0.99);
    expect(restored[2]).toBeLessThan(-0.99);
  });
});

describe('scorePacked', () => {
  it('agrees with exact cosine to within a thousandth', () => {
    const query = seededVector(3);
    for (const seed of [3, 5, 17, 42, 99]) {
      const doc = seededVector(seed);
      const packed = packEmbedding(doc);
      expect(scorePacked(query, packed.embedding, packed.scale)).toBeCloseTo(cosine(query, doc), 3);
    }
  });

  it('preserves the RANKING, which is the only thing retrieval depends on', () => {
    const query = seededVector(1);
    const docs = [2, 3, 4, 5, 6, 7, 8, 9].map(seededVector);
    const exact = docs
      .map((d, i) => ({ i, s: cosine(query, d) }))
      .sort((a, b) => b.s - a.s)
      .map((r) => r.i);
    const quantized = docs
      .map((d, i) => {
        const p = packEmbedding(d);
        return { i, s: scorePacked(query, p.embedding, p.scale) };
      })
      .sort((a, b) => b.s - a.s)
      .map((r) => r.i);
    expect(quantized).toEqual(exact);
  });

  it('scores a self-match at 1', () => {
    const v = seededVector(23);
    const p = packEmbedding(v);
    expect(scorePacked(v, p.embedding, p.scale)).toBeCloseTo(1, 2);
  });

  it('returns 0 on a dimension mismatch rather than throwing', () => {
    // A row indexed at a different width must drop out of the ranking, not fail
    // the whole search.
    const query = seededVector(1, 512);
    const stale = packEmbedding(seededVector(1, 256));
    expect(scorePacked(query, stale.embedding, stale.scale)).toBe(0);
  });
});
