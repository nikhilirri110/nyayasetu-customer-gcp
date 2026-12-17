import { describe, it, expect } from 'vitest';
import { backstopEmptySubagentResult } from '../src/hooks.js';

describe('backstopEmptySubagentResult', () => {
  it('replaces a Task result that came back with no text at all', () => {
    const out = backstopEmptySubagentResult('Task', '');
    expect(out).toBeTruthy();
    expect(out).toMatch(/subagent/i);
    expect(out).toMatch(/no findings/i);
  });

  it('replaces a whitespace-only Task result', () => {
    expect(backstopEmptySubagentResult('Task', '   \n  ')).toBeTruthy();
  });

  it('replaces an empty SDK content-block result', () => {
    expect(backstopEmptySubagentResult('Task', { content: [] })).toBeTruthy();
    expect(backstopEmptySubagentResult('Task', { content: [{ type: 'text', text: '  ' }] })).toBeTruthy();
  });

  it('tells the model to proceed itself rather than reporting an empty response', () => {
    const out = backstopEmptySubagentResult('Task', '')!;
    // The user-visible bug was the assistant surfacing "empty response from subagent".
    expect(out).toMatch(/do not tell the user/i);
    expect(out).toMatch(/yourself/i);
  });

  it('leaves a Task result that actually has text alone', () => {
    expect(backstopEmptySubagentResult('Task', 'Found Katz v. United States, 389 U.S. 347.')).toBeUndefined();
    expect(
      backstopEmptySubagentResult('Task', { content: [{ type: 'text', text: 'a briefing' }] }),
    ).toBeUndefined();
  });

  it('ignores tools other than Task', () => {
    expect(backstopEmptySubagentResult('Read', '')).toBeUndefined();
    expect(backstopEmptySubagentResult('mcp__courtlistener__search_case_law', '')).toBeUndefined();
  });
});
