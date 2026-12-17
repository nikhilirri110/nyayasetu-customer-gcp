import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — a plain .mjs script with no type declarations.
import { parseMarkdownClauses } from '../scripts/seed-firm-clauses.mjs';

/**
 * The seed script reads the clause library out of markdown rather than
 * importing it, so a change to the skill's file format would silently seed a
 * short library — a firm would get 12 clauses instead of 58 and nobody would
 * notice until an agent failed to find wording it should have had.
 *
 * These tests pin the format against the real files.
 */

const CLAUSE_DIR = join(__dirname, '..', 'skills', 'clause-library', 'clauses');

interface ParsedClause {
  name: string;
  category: string;
  description: string;
  tags: string[];
  text: string;
  variants: { name: string; text: string }[];
}

async function parseAll(): Promise<ParsedClause[]> {
  const files = (await readdir(CLAUSE_DIR)).filter((f) => f.endsWith('.md') && f !== 'INDEX.md');
  const out: ParsedClause[] = [];
  for (const file of files) {
    out.push(...(parseMarkdownClauses(await readFile(join(CLAUSE_DIR, file), 'utf8')) as ParsedClause[]));
  }
  return out;
}

describe('parseMarkdownClauses against the real clause library', () => {
  it('reads the whole library, not a subset', async () => {
    const clauses = await parseAll();
    // If this drops, the format changed and the seed is now silently short.
    expect(clauses.length).toBeGreaterThanOrEqual(58);
  });

  it('gives every clause a name and body text', async () => {
    const clauses = await parseAll();
    const broken = clauses.filter((c) => !c.name.trim() || c.text.trim().length < 40);
    expect(broken.map((c) => c.name)).toEqual([]);
  });

  it('captures the metadata the firm bank stores', async () => {
    const clauses = await parseAll();
    const missingCategory = clauses.filter((c) => !c.category);
    expect(missingCategory.map((c) => c.name)).toEqual([]);
    expect(clauses.every((c) => Array.isArray(c.tags))).toBe(true);
  });

  it('picks up variants as fallback-ladder entries', async () => {
    const clauses = await parseAll();
    const withVariants = clauses.filter((c) => c.variants.length > 0);
    expect(withVariants.length).toBeGreaterThan(0);
    for (const clause of withVariants) {
      for (const variant of clause.variants) {
        expect(variant.name.trim().length).toBeGreaterThan(0);
        expect(variant.text.trim().length).toBeGreaterThan(40);
      }
    }
  });

  it('does not leak the variant marker into the parent clause body', async () => {
    const clauses = await parseAll();
    for (const clause of clauses) {
      expect(clause.text).not.toContain('**Variant');
      expect(clause.text).not.toMatch(/^\*\*Text\*\*/);
    }
  });

  it('ignores the H1 preamble each file opens with', async () => {
    const clauses = await parseAll();
    // Those preambles all start "Each clause is a starting point"; none of them
    // should have become a clause of its own.
    expect(clauses.some((c) => c.text.startsWith('Each clause is a starting point'))).toBe(false);
  });
});

describe('parseMarkdownClauses on malformed input', () => {
  it('returns nothing rather than throwing on an empty file', () => {
    expect(parseMarkdownClauses('')).toEqual([]);
    expect(parseMarkdownClauses('# Just a heading\n\nSome prose.')).toEqual([]);
  });

  it('skips a clause with no **Text** marker instead of emitting an empty body', () => {
    const src = ['## Orphan clause', '', '- **category:** misc', '', 'Body with no marker.'].join('\n');
    expect(parseMarkdownClauses(src)).toEqual([]);
  });

  it('handles a hyphen as well as an em dash in the variant marker', () => {
    const src = [
      '## Sample',
      '- **category:** misc',
      '**Text**',
      'The primary wording of this clause, long enough to pass the length floor applied above.',
      '**Variant - Softer**',
      'The softer wording of this clause, also long enough to pass the length floor applied above.',
    ].join('\n');
    const [clause] = parseMarkdownClauses(src) as ParsedClause[];
    expect(clause.variants).toHaveLength(1);
    expect(clause.variants[0].name).toBe('Softer');
  });
});
