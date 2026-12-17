import { describe, it, expect } from 'vitest';
import { buildWorkList, mergeCellResults } from '../src/jobs/review-cells.js';

const columns = [
  { id: 'amount', name: 'Amount', config: { prompt: 'Extract the amount', format: 'currency' } },
  { id: 'notes', name: 'Notes' }, // no config → never runnable
];
const rows = [
  { id: 'r1', documentId: 'd1', documentName: 'a.pdf', amount: '' },
  { id: 'r2', documentId: 'd2', documentName: 'b.pdf', amount: '$5' }, // filled → skip
  { id: 'r3', documentId: 'd3', amount: '', _meta_amount: { locked: true } }, // locked → skip
  { id: 'r4', amount: '' }, // no documentId → skip
];

describe('buildWorkList', () => {
  it('includes only empty, unlocked cells of configured columns with a document', () => {
    const work = buildWorkList(rows, columns);
    expect(work).toEqual([
      { rowId: 'r1', documentId: 'd1', documentName: 'a.pdf', columnId: 'amount', prompt: 'Extract the amount', format: 'currency' },
    ]);
  });
  it('respects column and row scoping', () => {
    expect(buildWorkList(rows, columns, ['other-col'])).toEqual([]);
    expect(buildWorkList(rows, columns, undefined, ['r2', 'r3'])).toEqual([]);
    expect(buildWorkList(rows, columns, ['amount'], ['r1'])).toHaveLength(1);
  });
});

describe('mergeCellResults', () => {
  it('writes value + citation meta into empty cells only', () => {
    const { rows: next, applied } = mergeCellResults(rows, [
      { rowId: 'r1', columnId: 'amount', value: '$10', citation: 'page 2' },
      { rowId: 'r2', columnId: 'amount', value: '$99', citation: 'x' }, // user filled since → skipped
      { rowId: 'r3', columnId: 'amount', value: '$1', citation: 'y' }, // locked → skipped
    ]);
    expect(applied).toBe(1);
    expect(next[0].amount).toBe('$10');
    expect(next[0]._meta_amount).toEqual({ citation: 'page 2' });
    expect(next[1].amount).toBe('$5');
    expect(next[2].amount).toBe('');
    expect(rows[0].amount).toBe(''); // input not mutated
  });
});
