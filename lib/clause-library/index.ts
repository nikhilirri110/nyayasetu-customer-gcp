/**
 * Clause Library — searchable collection of standard legal clauses.
 *
 * Provides reusable clause text for the AI to incorporate into document drafts.
 * Clauses are organized by category and searchable by keywords.
 */

import type { LegalClause, ClauseCategory } from './types';
import { boilerplateClauses } from './clauses/boilerplate';
import { confidentialityClauses } from './clauses/confidentiality';
import { disputeResolutionClauses } from './clauses/dispute-resolution';
import { indemnificationClauses } from './clauses/indemnification';
import { governingLawClauses } from './clauses/governing-law';
import { forceMajeureClauses } from './clauses/force-majeure';
import { limitationOfLiabilityClauses } from './clauses/limitation-of-liability';
import { terminationClauses } from './clauses/termination';
import { intellectualPropertyClauses } from './clauses/intellectual-property';

export type { LegalClause, ClauseCategory };

/** All registered clauses. */
const ALL_CLAUSES: LegalClause[] = [
  ...boilerplateClauses,
  ...confidentialityClauses,
  ...disputeResolutionClauses,
  ...indemnificationClauses,
  ...governingLawClauses,
  ...forceMajeureClauses,
  ...limitationOfLiabilityClauses,
  ...terminationClauses,
  ...intellectualPropertyClauses,
];

/**
 * Search clauses by query string and optional category filter.
 * Matches against name, description, tags, and clause text.
 */
export function searchClauses(
  query: string,
  category?: ClauseCategory,
  maxResults: number = 5
): LegalClause[] {
  const lowerQuery = query.toLowerCase();
  const queryTerms = lowerQuery.split(/\s+/).filter(Boolean);

  let candidates = category
    ? ALL_CLAUSES.filter(c => c.category === category)
    : ALL_CLAUSES;

  // Score each clause by relevance
  const scored = candidates.map(clause => {
    let score = 0;
    const searchable = [
      clause.name.toLowerCase(),
      clause.description.toLowerCase(),
      clause.tags.join(' ').toLowerCase(),
      clause.text.toLowerCase().substring(0, 200), // Only search first 200 chars of text
    ].join(' ');

    for (const term of queryTerms) {
      if (clause.name.toLowerCase().includes(term)) score += 10;
      if (clause.tags.some(t => t.includes(term))) score += 8;
      if (clause.description.toLowerCase().includes(term)) score += 5;
      if (clause.text.toLowerCase().includes(term)) score += 2;
    }

    // Exact name match bonus
    if (clause.name.toLowerCase() === lowerQuery) score += 20;

    return { clause, score };
  });

  return scored
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults)
    .map(s => s.clause);
}

/**
 * Get a specific clause by ID.
 */
export function getClause(id: string): LegalClause | undefined {
  return ALL_CLAUSES.find(c => c.id === id);
}

/**
 * List all available clauses, optionally filtered by category.
 */
export function listClauses(category?: ClauseCategory): LegalClause[] {
  return category
    ? ALL_CLAUSES.filter(c => c.category === category)
    : ALL_CLAUSES;
}

/**
 * Get all available categories with their clause counts.
 */
export function listCategories(): { category: ClauseCategory; count: number }[] {
  const counts = new Map<ClauseCategory, number>();
  for (const clause of ALL_CLAUSES) {
    counts.set(clause.category, (counts.get(clause.category) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([category, count]) => ({ category, count }));
}
