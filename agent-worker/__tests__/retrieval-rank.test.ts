import { describe, expect, it } from 'vitest';
import { bm25, rrfFuse, tokenize, topIds } from '../src/retrieval/rank.js';

/**
 * The keyword half of hybrid retrieval exists to catch exactly what embeddings
 * throw away: section numbers, money, party names, defined terms. Most of these
 * tests are about the tokenizer not destroying those before BM25 ever sees them.
 */

describe('tokenize', () => {
  it('keeps a section number as one token', () => {
    expect(tokenize('See clause 5.3.1 below')).toContain('5.3.1');
  });

  it('keeps a money figure intact', () => {
    expect(tokenize('a cap of 1,500,000 dollars')).toContain('1,500,000');
  });

  it('keeps a hyphenated legal term whole', () => {
    expect(tokenize('on an arms-length basis')).toContain('arms-length');
  });

  it('drops stopwords and single characters', () => {
    const tokens = tokenize('the party shall be liable for any and all of it');
    expect(tokens).not.toContain('the');
    expect(tokens).not.toContain('shall');
    expect(tokens).toContain('party');
    expect(tokens).toContain('liable');
  });

  it('strips trailing punctuation that would otherwise fork a term', () => {
    expect(tokenize('indemnity, indemnity. indemnity')).toEqual(['indemnity', 'indemnity', 'indemnity']);
  });
});

describe('bm25', () => {
  const docs = [
    { id: 'a', text: 'The Provider shall indemnify the Customer against all third-party claims.' },
    { id: 'b', text: 'Termination for convenience requires ninety days written notice.' },
    { id: 'c', text: 'Indemnity is capped at the fees paid in the preceding twelve months.' },
    { id: 'd', text: 'Governing law is the State of Delaware.' },
  ];

  it('ranks the passage that actually contains the term first', () => {
    const scores = bm25(docs, 'indemnify third-party claims');
    const best = [...scores.entries()].sort((x, y) => y[1] - x[1])[0];
    expect(best[0]).toBe('a');
  });

  it('scores nothing for a query with no matching terms', () => {
    expect(bm25(docs, 'force majeure pandemic').size).toBe(0);
  });

  it('ignores a query made only of stopwords', () => {
    expect(bm25(docs, 'the and of it').size).toBe(0);
  });

  it('returns an empty map for an empty corpus rather than dividing by zero', () => {
    expect(bm25([], 'indemnity').size).toBe(0);
  });

  it('weights a rare term above a common one', () => {
    const corpus = [
      { id: 'rare', text: 'escrow' },
      { id: 'common1', text: 'notice' },
      { id: 'common2', text: 'notice' },
      { id: 'common3', text: 'notice' },
    ];
    const scores = bm25(corpus, 'escrow notice');
    expect(scores.get('rare')!).toBeGreaterThan(scores.get('common1')!);
  });
});

describe('rrfFuse', () => {
  it('lifts a document both rankers found above one only a single ranker found', () => {
    // This is the property hybrid retrieval is bought for: the passage that is
    // both semantically on point AND contains the literal term should beat the
    // one that is merely top of one list.
    const fused = rrfFuse([
      { weight: 1, label: 'semantic' as const, ordered: ['both', 'semantic-only'] },
      { weight: 1, label: 'keyword' as const, ordered: ['keyword-only', 'both'] },
    ]);
    expect(fused.get('both')!.score).toBeGreaterThan(fused.get('semantic-only')!.score);
    expect(fused.get('both')!.score).toBeGreaterThan(fused.get('keyword-only')!.score);
  });

  it('keeps near-ties near-tied, which is what K=60 is for', () => {
    // RRF deliberately compresses the gap between adjacent ranks so one
    // ranker's confident-but-wrong first place cannot dominate the fusion.
    const fused = rrfFuse([
      { weight: 1, label: 'semantic' as const, ordered: ['x', 'y', 'z'] },
      { weight: 1, label: 'keyword' as const, ordered: ['z', 'y', 'x'] },
    ]);
    const scores = ['x', 'y', 'z'].map((id) => fused.get(id)!.score);
    const spread = Math.max(...scores) - Math.min(...scores);
    expect(spread).toBeLessThan(0.001);
  });

  it('records which rankers found each document', () => {
    const fused = rrfFuse([
      { weight: 1, label: 'semantic' as const, ordered: ['a', 'b'] },
      { weight: 1, label: 'keyword' as const, ordered: ['b'] },
    ]);
    expect(fused.get('a')!.matchedBy).toEqual(['semantic']);
    expect(fused.get('b')!.matchedBy.sort()).toEqual(['keyword', 'semantic']);
  });

  it('still works when one ranker returns nothing', () => {
    const fused = rrfFuse([
      { weight: 1, label: 'semantic' as const, ordered: [] },
      { weight: 1, label: 'keyword' as const, ordered: ['only'] },
    ]);
    expect(topIds(fused, 5).map((t) => t.id)).toEqual(['only']);
  });

  it('honours the semantic weight', () => {
    const balanced = rrfFuse([
      { weight: 1, label: 'semantic' as const, ordered: ['s'] },
      { weight: 1, label: 'keyword' as const, ordered: ['k'] },
    ]);
    expect(balanced.get('s')!.score).toBeCloseTo(balanced.get('k')!.score, 10);

    const semanticHeavy = rrfFuse([
      { weight: 3, label: 'semantic' as const, ordered: ['s'] },
      { weight: 1, label: 'keyword' as const, ordered: ['k'] },
    ]);
    expect(semanticHeavy.get('s')!.score).toBeGreaterThan(semanticHeavy.get('k')!.score);
  });
});

describe('topIds', () => {
  it('returns best first and respects the limit', () => {
    const fused = rrfFuse([{ weight: 1, label: 'keyword' as const, ordered: ['1', '2', '3', '4'] }]);
    const top = topIds(fused, 2);
    expect(top).toHaveLength(2);
    expect(top[0].id).toBe('1');
    expect(top[0].score).toBeGreaterThan(top[1].score);
  });
});
