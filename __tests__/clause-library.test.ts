import { describe, it, expect } from 'vitest';
import { searchClauses, getClause, listClauses, listCategories } from '@/lib/clause-library';
import type { ClauseCategory } from '@/lib/clause-library';

describe('Clause Library', () => {
  describe('listCategories', () => {
    it('returns all categories with counts', () => {
      const categories = listCategories();
      expect(categories.length).toBeGreaterThan(0);

      for (const { category, count } of categories) {
        expect(typeof category).toBe('string');
        expect(count).toBeGreaterThan(0);
      }
    });

    it('includes expected categories', () => {
      const categories = listCategories().map(c => c.category);
      expect(categories).toContain('boilerplate');
      expect(categories).toContain('confidentiality');
      expect(categories).toContain('dispute-resolution');
      expect(categories).toContain('indemnification');
      expect(categories).toContain('termination');
    });
  });

  describe('listClauses', () => {
    it('lists all clauses without filter', () => {
      const clauses = listClauses();
      expect(clauses.length).toBeGreaterThan(15);
    });

    it('filters by category', () => {
      const boilerplate = listClauses('boilerplate');
      expect(boilerplate.length).toBeGreaterThan(0);
      for (const clause of boilerplate) {
        expect(clause.category).toBe('boilerplate');
      }
    });

    it('returns empty for non-existent category', () => {
      const result = listClauses('employment' as ClauseCategory);
      expect(result).toHaveLength(0);
    });
  });

  describe('getClause', () => {
    it('returns clause by ID', () => {
      const clause = getClause('entire-agreement');
      expect(clause).toBeDefined();
      expect(clause!.id).toBe('entire-agreement');
      expect(clause!.name).toBe('Entire Agreement');
      expect(clause!.text.length).toBeGreaterThan(50);
    });

    it('returns undefined for non-existent ID', () => {
      const clause = getClause('does-not-exist');
      expect(clause).toBeUndefined();
    });

    it('returns clause with variants', () => {
      const clause = getClause('nda-mutual');
      expect(clause).toBeDefined();
      expect(clause!.variants).toBeDefined();
      expect(clause!.variants!.length).toBeGreaterThan(0);
      expect(clause!.variants![0].name).toBe('Unilateral NDA');
    });
  });

  describe('searchClauses', () => {
    it('finds clauses by keyword', () => {
      const results = searchClauses('arbitration');
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].id).toBe('arbitration');
    });

    it('finds clauses by tag', () => {
      const results = searchClauses('NDA');
      expect(results.length).toBeGreaterThan(0);
      const hasConfidentiality = results.some(c => c.category === 'confidentiality');
      expect(hasConfidentiality).toBe(true);
    });

    it('finds clauses by description match', () => {
      const results = searchClauses('waiver jury trial');
      expect(results.length).toBeGreaterThan(0);
    });

    it('filters by category', () => {
      const results = searchClauses('agreement', 'boilerplate');
      expect(results.length).toBeGreaterThan(0);
      for (const clause of results) {
        expect(clause.category).toBe('boilerplate');
      }
    });

    it('returns empty for no matches', () => {
      const results = searchClauses('xyznonexistent12345');
      expect(results).toHaveLength(0);
    });

    it('respects maxResults', () => {
      const results = searchClauses('agreement', undefined, 2);
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('ranks exact name match highest', () => {
      const results = searchClauses('Severability');
      expect(results[0].id).toBe('severability');
    });

    it('searches for force majeure', () => {
      const results = searchClauses('force majeure');
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].id).toBe('force-majeure');
    });

    it('searches for limitation of liability', () => {
      const results = searchClauses('liability cap damages');
      expect(results.length).toBeGreaterThan(0);
      const hasLiability = results.some(c => c.category === 'limitation-of-liability');
      expect(hasLiability).toBe(true);
    });

    it('searches for termination clauses', () => {
      const results = searchClauses('termination breach');
      expect(results.length).toBeGreaterThan(0);
      const hasTermination = results.some(c => c.category === 'termination');
      expect(hasTermination).toBe(true);
    });

    it('searches for IP clauses', () => {
      const results = searchClauses('intellectual property ownership');
      expect(results.length).toBeGreaterThan(0);
      const hasIP = results.some(c => c.category === 'intellectual-property');
      expect(hasIP).toBe(true);
    });
  });

  describe('clause content quality', () => {
    it('all clauses have required fields', () => {
      const allClauses = listClauses();
      for (const clause of allClauses) {
        expect(clause.id, `clause missing id`).toBeTruthy();
        expect(clause.name, `clause ${clause.id} missing name`).toBeTruthy();
        expect(clause.category, `clause ${clause.id} missing category`).toBeTruthy();
        expect(clause.description, `clause ${clause.id} missing description`).toBeTruthy();
        expect(clause.text.length, `clause ${clause.id} has empty text`).toBeGreaterThan(50);
        expect(clause.tags.length, `clause ${clause.id} has no tags`).toBeGreaterThan(0);
      }
    });

    it('all clause IDs are unique', () => {
      const allClauses = listClauses();
      const ids = allClauses.map(c => c.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });
  });
});
