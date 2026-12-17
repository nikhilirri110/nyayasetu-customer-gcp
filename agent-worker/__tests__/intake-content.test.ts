import { describe, it, expect } from 'vitest';
import { parseTranscriptIntoSegments, buildNextSteps } from '../src/jobs/intake-content.js';

describe('parseTranscriptIntoSegments', () => {
  it('splits on [MM:SS] timestamps', () => {
    const segs = parseTranscriptIntoSegments('intro [00:30] first part [01:15] second part');
    expect(segs).toEqual([
      { text: 'intro', timestamp: 0, chunkIndex: 0 },
      { text: 'first part', timestamp: 30, chunkIndex: 1 },
      { text: 'second part', timestamp: 75, chunkIndex: 2 },
    ]);
  });
  it('falls back to paragraphs when no timestamps', () => {
    const segs = parseTranscriptIntoSegments('para one\n\npara two');
    expect(segs).toHaveLength(2);
    expect(segs[1]).toEqual({ text: 'para two', timestamp: 0, chunkIndex: 1 });
  });
});

describe('buildNextSteps', () => {
  it('sorts immediate before soon before later', () => {
    const out = buildNextSteps([
      { action: 'B', priority: 'later', assignee: 'staff' },
      { action: 'A', priority: 'immediate', assignee: 'lawyer' },
    ]);
    expect(out.split('\n')[0]).toBe('[IMMEDIATE] A (lawyer)');
  });
});
