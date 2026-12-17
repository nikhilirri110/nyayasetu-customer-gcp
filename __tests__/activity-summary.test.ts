import { describe, expect, it } from 'vitest';
import { summaryAfterActor } from '@/lib/os/format';

// An activity row starts with the actor; a summary that also starts with the
// actor's name must not read "Jordan Smith Jordan Smith reopened ...".
describe('summaryAfterActor', () => {
  it('drops the actor the summary starts with', () => {
    expect(summaryAfterActor('Jordan Smith reopened “R-01”', 'Jordan Smith')).toBe('reopened “R-01”');
  });
  it('leaves a summary that does not start with the actor', () => {
    expect(summaryAfterActor('Answered a question from the matter record', 'Nyaya Setu')).toBe('Answered a question from the matter record');
    expect(summaryAfterActor('Jordan Smithson filed it', 'Jordan Smith')).toBe('Jordan Smithson filed it');
    expect(summaryAfterActor('Jordan Smith', 'Jordan Smith')).toBe('Jordan Smith');
    expect(summaryAfterActor('Anything', '')).toBe('Anything');
  });
});
