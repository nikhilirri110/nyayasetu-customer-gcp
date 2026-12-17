import { describe, it, expect } from 'vitest';
import { parseModelJson } from '../src/jobs/claude-call.ts';

describe('parseModelJson', () => {
  it('parses bare JSON', () => {
    expect(parseModelJson('{"issues":[]}')).toEqual({ issues: [] });
  });

  it('parses fenced JSON', () => {
    expect(parseModelJson('```json\n{"issues":[{"title":"x"}]}\n```')).toEqual({
      issues: [{ title: 'x' }],
    });
  });

  it('tolerates prose before the JSON', () => {
    expect(parseModelJson('Here are the results:\n{"a":1}')).toEqual({ a: 1 });
  });

  it('tolerates prose after the JSON (the case that used to permanently fail the job)', () => {
    expect(parseModelJson('{"issues":[{"title":"x"}]}\n\nLet me know if you need anything else!')).toEqual({
      issues: [{ title: 'x' }],
    });
  });

  it('handles brackets and escaped quotes inside strings', () => {
    expect(parseModelJson('{"q":"he said \\"see {figure 1}\\" today"} trailing')).toEqual({
      q: 'he said "see {figure 1}" today',
    });
  });

  it('parses arrays with trailing prose', () => {
    expect(parseModelJson('[1,2,3] — that is the list.')).toEqual([1, 2, 3]);
  });

  it('throws when there is no JSON at all', () => {
    expect(() => parseModelJson('no structured output here')).toThrow();
  });

  it('throws on unterminated JSON', () => {
    expect(() => parseModelJson('{"a": [1, 2')).toThrow();
  });
});
