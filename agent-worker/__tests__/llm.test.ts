import { describe, it, expect } from 'vitest';
import { estimateJobCost } from '../src/jobs/llm.js';
import { config } from '../src/config.js';

describe('estimateJobCost', () => {
  it('prices the default job model, gpt-5.6-luna', () => {
    // 1M input @ $0.20 + 1M output @ $1.20
    expect(estimateJobCost('gpt-5.6-luna', { inputTokens: 1_000_000, outputTokens: 1_000_000 })).toBeCloseTo(1.4, 6);
    // Whatever AI_MODEL resolves to must have a price, or runs bill as free.
    expect(estimateJobCost(config.jobAiModel, { inputTokens: 1_000_000 })).toBeGreaterThan(0);
  });
  it('prices gpt-5.4-mini usage (AI SDK v6 field names)', () => {
    // 1M input @ $0.75 + 1M output @ $4.50
    expect(estimateJobCost('gpt-5.4-mini', { inputTokens: 1_000_000, outputTokens: 1_000_000 })).toBeCloseTo(5.25, 6);
  });
  it('falls back to legacy prompt/completion field names', () => {
    expect(estimateJobCost('gpt-5.4-mini', { promptTokens: 2_000_000, completionTokens: 0 })).toBeCloseTo(1.5, 6);
  });
  it('returns 0 for unknown models and missing usage', () => {
    expect(estimateJobCost('some-model', { inputTokens: 500 })).toBe(0);
    expect(estimateJobCost('gpt-5.6-luna', undefined)).toBe(0);
  });
});
