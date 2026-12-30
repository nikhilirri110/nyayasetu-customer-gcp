import { describe, it, expect } from 'vitest';
import {
  resolveCitation,
  parseDueDate,
  deriveIntakeItems,
  resolveSummaryCitations,
} from '../src/jobs/intake-items.js';
import type { TranscriptSegment } from '../src/jobs/intake-content.js';

const segments: TranscriptSegment[] = [
  { text: 'The client signed the lease on March 3rd, 2024.', timestamp: 0, chunkIndex: 0 },
  { text: 'He was evicted without any written notice last month.', timestamp: 30, chunkIndex: 1 },
  { text: 'The landlord kept the twelve hundred dollar security deposit.', timestamp: 61, chunkIndex: 2 },
];

describe('resolveCitation', () => {
  it('matches a verbatim quote to its segment with timestamp + index', () => {
    const r = resolveCitation({ quote: 'evicted without any written notice' }, segments);
    expect(r).toEqual({ quote: 'evicted without any written notice', timestamp: 30, segmentIndex: 1 });
  });

  it('is case- and whitespace-insensitive', () => {
    const r = resolveCitation({ quote: '  EVICTED   without any   written NOTICE ' }, segments);
    expect(r?.segmentIndex).toBe(1);
    expect(r?.timestamp).toBe(30);
  });

  it('falls back to the best word-overlap segment when no exact substring', () => {
    const r = resolveCitation({ quote: 'security deposit of twelve hundred dollars' }, segments);
    expect(r?.segmentIndex).toBe(2);
  });

  it('keeps the quote but no location when it cannot be found', () => {
    const r = resolveCitation({ quote: 'something never said in the call' }, segments);
    expect(r).toEqual({ quote: 'something never said in the call' });
  });

  it('returns undefined for an empty or missing quote', () => {
    expect(resolveCitation({ quote: '' }, segments)).toBeUndefined();
    expect(resolveCitation(undefined, segments)).toBeUndefined();
    expect(resolveCitation(null, segments)).toBeUndefined();
  });
});

describe('parseDueDate', () => {
  it('parses a concrete date to ISO', () => {
    expect(parseDueDate('August 8, 2024')).toBe('2024-08-08');
    expect(parseDueDate('2024-08-08')).toBe('2024-08-08');
  });
  it('keeps a fuzzy phrase verbatim', () => {
    expect(parseDueDate('within 2 years')).toBe('within 2 years');
  });
  it('returns empty for missing input', () => {
    expect(parseDueDate(undefined)).toBe('');
    expect(parseDueDate('   ')).toBe('');
  });
  it('keeps a year-less phrase verbatim instead of V8-defaulting it to 2001', () => {
    // Date.parse('March 5') === 2001-03-05 in V8 — that must never become a
    // "25 years overdue" deadline.
    expect(parseDueDate('March 5')).toBe('March 5');
  });
});

const ids = { sessionId: 'sess1', caseId: 'case1', userId: 'user1' };

const summary = {
  overview: 'x',
  clientInfo: {},
  opposingParties: [{ name: 'Acme Corp', role: 'employer', details: 'downtown office', citation: { quote: 'q1' } }],
  witnesses: [{ name: 'Jane Roe', role: 'coworker', citation: undefined }],
  facts: { timeline: [], keyFacts: [], evidence: [], locations: [], financials: [] },
  legalIssues: [],
  clientObjectives: [],
  missingInformation: [
    { item: 'employment contract', importance: 'critical', question: 'Ask for a copy', citation: { quote: 'q2' } },
  ],
  nextSteps: [{ action: 'File EEOC charge', priority: 'immediate', assignee: 'lawyer', citation: undefined }],
  riskAssessment: { strengths: [], weaknesses: [], overallRisk: 'moderate', summary: 'x' },
  deadlines: [{ deadline: 'EEOC filing', date: 'August 8, 2024', consequence: 'Claim time-barred', citation: { quote: 'q3' } }],
} as any;

describe('deriveIntakeItems', () => {
  it('maps each actionable section to the right item type', () => {
    const items = deriveIntakeItems(summary, ids);
    const byType = (t: string) => items.filter((i) => i.type === t);

    expect(byType('deadline')).toHaveLength(1);
    expect(byType('deadline')[0]).toMatchObject({
      title: 'EEOC filing',
      detail: 'Claim time-barred',
      dueDate: '2024-08-08',
      status: 'open',
      sessionId: 'sess1',
      caseId: 'case1',
      userId: 'user1',
    });

    expect(byType('task')).toHaveLength(1);
    expect(byType('task')[0].detail).toBe('immediate · lawyer');

    expect(byType('follow_up')).toHaveLength(1);
    expect(byType('follow_up')[0].title).toBe('employment contract');

    // opposing party + witness both become 'party'
    expect(byType('party')).toHaveLength(2);
    expect(byType('party').map((p) => p.title).sort()).toEqual(['Acme Corp', 'Jane Roe']);
  });

  it('carries citations through where present, null otherwise', () => {
    const items = deriveIntakeItems(summary, ids);
    const deadline = items.find((i) => i.type === 'deadline');
    const task = items.find((i) => i.type === 'task');
    expect(deadline?.citation).toEqual({ quote: 'q3' });
    expect(task?.citation).toBeNull();
  });

  it('returns no items for an empty summary', () => {
    const empty = {
      ...summary,
      opposingParties: [],
      witnesses: [],
      missingInformation: [],
      nextSteps: [],
      deadlines: [],
    };
    expect(deriveIntakeItems(empty, ids)).toHaveLength(0);
  });
});

describe('resolveSummaryCitations', () => {
  it('resolves quotes to segments across all citable sections', () => {
    const s = {
      ...summary,
      deadlines: [
        { deadline: 'd', consequence: 'c', citation: { quote: 'evicted without any written notice' } },
      ],
    } as any;
    const resolved = resolveSummaryCitations(s, segments);
    expect(resolved.deadlines[0].citation).toEqual({
      quote: 'evicted without any written notice',
      timestamp: 30,
      segmentIndex: 1,
    });
  });
});
