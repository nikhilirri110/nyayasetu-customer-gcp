/**
 * Ranking primitives shared by vault search and firm-knowledge search.
 *
 * Kept separate from search.ts so the clause bank and the precedent library rank
 * the same way the vault does — a firm that tunes retrieval should not discover
 * that "search" means three different things depending on which surface it is.
 */

const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'on', 'is', 'are', 'be', 'shall',
  'any', 'all', 'such', 'this', 'that', 'with', 'by', 'as', 'at', 'from', 'it',
  'what', 'which', 'who', 'does', 'do', 'was', 'were', 'has', 'have', 'had', 'not',
]);

/**
 * Tokenizer tuned for legal text: section numbers ("5.3.1"), money
 * ("1,500,000") and hyphenated terms ("arms-length") survive as single tokens,
 * because splitting them is exactly how keyword search loses the query a lawyer
 * actually typed.
 */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9._,'-]*/g) ?? [])
    .map((t) => t.replace(/^[._,'-]+|[._,'-]+$/g, ''))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

export interface Bm25Doc {
  id: string;
  text: string;
}

/**
 * BM25 over a candidate set. k1=1.2 / b=0.75 are the standard defaults; chunks
 * are near-uniform in length by construction so b barely bites, but leaving it
 * in stops a long schedule from swamping a tight clause.
 */
export function bm25(docs: Bm25Doc[], query: string): Map<string, number> {
  const terms = tokenize(query);
  const scores = new Map<string, number>();
  if (!terms.length || !docs.length) return scores;

  const k1 = 1.2;
  const b = 0.75;
  const tokensPerDoc = docs.map((d) => tokenize(d.text));
  const avgLen = tokensPerDoc.reduce((sum, t) => sum + t.length, 0) / (tokensPerDoc.length || 1);
  const termSet = new Set(terms);

  const df = new Map<string, number>();
  const freqs = tokensPerDoc.map((tokens) => {
    const tf = new Map<string, number>();
    for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
    for (const token of new Set(tokens)) {
      if (termSet.has(token)) df.set(token, (df.get(token) ?? 0) + 1);
    }
    return tf;
  });

  const N = docs.length;
  for (let i = 0; i < docs.length; i++) {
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
    if (score > 0) scores.set(docs[i].id, score);
  }
  return scores;
}

/** Standard RRF constant from Cormack et al. Large enough that the top hit does not dominate. */
export const RRF_K = 60;

export interface Ranking<L extends string> {
  weight: number;
  label: L;
  /** Document ids in descending relevance. */
  ordered: string[];
}

/**
 * Reciprocal Rank Fusion.
 *
 *     score(d) = SUM over rankers r of  weight_r / (K + rank_r(d))
 *
 * Used instead of blending raw scores because cosine similarity and a BM25 score
 * are not on the same scale and never will be. Fusing RANKS sidesteps the
 * calibration problem entirely and is notoriously hard to beat.
 */
export function rrfFuse<L extends string>(
  rankings: Ranking<L>[],
): Map<string, { score: number; matchedBy: L[] }> {
  const out = new Map<string, { score: number; matchedBy: L[] }>();
  for (const { weight, label, ordered } of rankings) {
    ordered.forEach((id, i) => {
      const entry = out.get(id) ?? { score: 0, matchedBy: [] as L[] };
      entry.score += weight / (RRF_K + i + 1);
      if (!entry.matchedBy.includes(label)) entry.matchedBy.push(label);
      out.set(id, entry);
    });
  }
  return out;
}

/** Sort a fused map into ids, best first. */
export function topIds<L extends string>(
  fused: Map<string, { score: number; matchedBy: L[] }>,
  limit: number,
): { id: string; score: number; matchedBy: L[] }[] {
  return [...fused.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limit)
    .map(([id, v]) => ({ id, ...v }));
}
