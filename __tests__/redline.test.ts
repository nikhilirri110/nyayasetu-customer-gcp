// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { parseBlocks, computeRedline, applyRedlineDecisions, type RedlineBlock } from '@/lib/redline';

describe('parseBlocks', () => {
  it('splits top-level elements into outerHTML strings', () => {
    const html = '<p>One</p><p>Two</p>';
    expect(parseBlocks(html)).toEqual(['<p>One</p>', '<p>Two</p>']);
  });

  it('wraps bare text nodes in <p>', () => {
    expect(parseBlocks('Just text')).toEqual(['<p>Just text</p>']);
  });

  it('returns an empty array for empty input', () => {
    expect(parseBlocks('')).toEqual([]);
    expect(parseBlocks('   ')).toEqual([]);
  });
});

describe('computeRedline', () => {
  it('marks identical documents as all same', () => {
    const html = '<p>Hello world</p><p>Second paragraph</p>';
    const blocks = computeRedline(html, html);
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      expect(block.type).toBe('same');
    }
    expect(blocks[0].oldHtml).toBe('<p>Hello world</p>');
    expect(blocks[0].newHtml).toBe('<p>Hello world</p>');
  });

  it('detects a single-word change as one changed block with correct ins/del runs', () => {
    const oldHtml = '<p>The cat sat on the mat</p>';
    const newHtml = '<p>The cat sat on the rug</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    expect(blocks).toHaveLength(1);
    const [block] = blocks;
    expect(block.type).toBe('changed');
    expect(block.oldHtml).toBe(oldHtml);
    expect(block.newHtml).toBe(newHtml);
    expect(block.wordDiff).toBeDefined();

    const del = block.wordDiff!.filter((w) => w.kind === 'del');
    const ins = block.wordDiff!.filter((w) => w.kind === 'ins');
    const same = block.wordDiff!.filter((w) => w.kind === 'same');
    expect(del).toHaveLength(1);
    expect(ins).toHaveLength(1);
    expect(del[0].text.trim()).toBe('mat');
    expect(ins[0].text.trim()).toBe('rug');
    expect(same.length).toBeGreaterThan(0);
  });

  it('marks a new trailing block as added', () => {
    const oldHtml = '<p>Alpha</p>';
    const newHtml = '<p>Alpha</p><p>Beta</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('same');
    expect(blocks[1].type).toBe('added');
    expect(blocks[1].newHtml).toBe('<p>Beta</p>');
    expect(blocks[1].oldHtml).toBeUndefined();
  });

  it('marks a dropped trailing block as removed', () => {
    const oldHtml = '<p>Alpha</p><p>Beta</p>';
    const newHtml = '<p>Alpha</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('same');
    expect(blocks[1].type).toBe('removed');
    expect(blocks[1].oldHtml).toBe('<p>Beta</p>');
    expect(blocks[1].newHtml).toBeUndefined();
  });

  it('returns an empty list for empty inputs', () => {
    expect(computeRedline('', '')).toEqual([]);
  });

  it('classifies a formatting-only change (same text, different markup) as changed without a wordDiff', () => {
    const oldHtml = '<p>Hello world</p>';
    const newHtml = '<p>Hello <strong>world</strong></p>';
    const blocks = computeRedline(oldHtml, newHtml);
    expect(blocks).toHaveLength(1);
    const [block] = blocks;
    expect(block.type).toBe('changed');
    expect(block.oldHtml).toBe(oldHtml);
    expect(block.newHtml).toBe(newHtml);
    expect(block.wordDiff).toBeUndefined();
  });

  it('the cap path (n*m over threshold) collapses the differing middle into one changed block, keeping trimmed same prefix/suffix', () => {
    const oldHtml = '<p>Same</p><p>A</p><p>B</p><p>SameEnd</p>';
    const newHtml = '<p>Same</p><p>X</p><p>Y</p><p>SameEnd</p>';
    const blocks = computeRedline(oldHtml, newHtml, { lcsCapThreshold: 1 });

    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toMatchObject({ type: 'same', oldHtml: '<p>Same</p>', newHtml: '<p>Same</p>' });
    expect(blocks[1].type).toBe('changed');
    expect(blocks[1].wordDiff).toBeUndefined();
    expect(blocks[1].oldHtml).toBe('<p>A</p><p>B</p>');
    expect(blocks[1].newHtml).toBe('<p>X</p><p>Y</p>');
    expect(blocks[2]).toMatchObject({ type: 'same', oldHtml: '<p>SameEnd</p>', newHtml: '<p>SameEnd</p>' });
  });
});

describe('applyRedlineDecisions', () => {
  it('applies all changes when nothing is rejected', () => {
    const oldHtml = '<p>The cat sat on the mat</p>';
    const newHtml = '<p>The cat sat on the rug</p><p>New paragraph</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    const result = applyRedlineDecisions(blocks, new Set());
    expect(result).toBe(newHtml);
  });

  it('keeps old content for a rejected changed block', () => {
    const oldHtml = '<p>The cat sat on the mat</p>';
    const newHtml = '<p>The cat sat on the rug</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    const result = applyRedlineDecisions(blocks, new Set([0]));
    expect(result).toBe(oldHtml);
  });

  it('drops a rejected added block', () => {
    const oldHtml = '<p>Alpha</p>';
    const newHtml = '<p>Alpha</p><p>Beta</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    const addedIndex = blocks.findIndex((b) => b.type === 'added');
    const result = applyRedlineDecisions(blocks, new Set([addedIndex]));
    expect(result).toBe('<p>Alpha</p>');
  });

  it('restores a rejected removed block', () => {
    const oldHtml = '<p>Alpha</p><p>Beta</p>';
    const newHtml = '<p>Alpha</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    const removedIndex = blocks.findIndex((b) => b.type === 'removed');
    const result = applyRedlineDecisions(blocks, new Set([removedIndex]));
    expect(result).toBe(oldHtml);
  });

  it('drops an accepted removed block by default', () => {
    const oldHtml = '<p>Alpha</p><p>Beta</p>';
    const newHtml = '<p>Alpha</p>';
    const blocks = computeRedline(oldHtml, newHtml);
    const result = applyRedlineDecisions(blocks, new Set());
    expect(result).toBe(newHtml);
  });

  it('returns an empty string for empty block lists', () => {
    expect(applyRedlineDecisions([], new Set())).toBe('');
  });

  it('a formatting-only change: accept yields the new (formatted) HTML, reject yields the old', () => {
    const oldHtml = '<p>Hello world</p>';
    const newHtml = '<p>Hello <strong>world</strong></p>';
    const blocks = computeRedline(oldHtml, newHtml);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].wordDiff).toBeUndefined();

    expect(applyRedlineDecisions(blocks, new Set())).toBe(newHtml);
    expect(applyRedlineDecisions(blocks, new Set([0]))).toBe(oldHtml);
  });

  it('the cap path produces a sane structure that applies cleanly', () => {
    const oldHtml = '<p>Same</p><p>A</p><p>B</p><p>SameEnd</p>';
    const newHtml = '<p>Same</p><p>X</p><p>Y</p><p>SameEnd</p>';
    const blocks = computeRedline(oldHtml, newHtml, { lcsCapThreshold: 1 });

    expect(applyRedlineDecisions(blocks, new Set())).toBe(newHtml);
    expect(applyRedlineDecisions(blocks, new Set([1]))).toBe(oldHtml);
  });

  it('reordered content degrades gracefully', () => {
    // Swap two paragraphs — LCS won't match them in order, so we get added/removed blocks.
    const oldHtml = '<p>First</p><p>Second</p>';
    const newHtml = '<p>Second</p><p>First</p>';
    const blocks = computeRedline(oldHtml, newHtml);

    // No crash; result should contain only same/added/removed/changed blocks.
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(['same', 'added', 'removed', 'changed']).toContain(block.type);
    }

    // Apply with empty rejections (accept all) — should reconstruct new HTML.
    const result = applyRedlineDecisions(blocks, new Set());
    expect(result).toBe(newHtml);
  });

  it('interleaved accept/reject keeps document order', () => {
    // Build blocks manually to test accept/reject with all types in document order.
    const blocks: RedlineBlock[] = [
      { type: 'same', oldHtml: '<p>A</p>', newHtml: '<p>A</p>' },
      { type: 'changed', oldHtml: '<p>B</p>', newHtml: '<p>B-modified</p>' },
      { type: 'removed', oldHtml: '<p>C</p>' },
      { type: 'added', newHtml: '<p>D</p>' },
    ];

    // Reject removed (restore it) and reject added (omit it); accept changed.
    const rejections = new Set<number>([2, 3]);

    const result = applyRedlineDecisions(blocks, rejections);

    // Expected: same + changed (accepted) + removed (rejected = restored) + added (rejected = omitted)
    const expected = '<p>A</p><p>B-modified</p><p>C</p>';
    expect(result).toBe(expected);
  });
});
