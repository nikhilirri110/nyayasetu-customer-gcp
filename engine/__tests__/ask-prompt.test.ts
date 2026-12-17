import { describe, expect, it } from 'vitest';
import { askSystem } from '../src/quick.js';

describe('askSystem', () => {
  it('gives a lawyer a real view on a general question instead of refusing', () => {
    const s = askSystem({ general: true, spoken: false });
    expect(s).toMatch(/never refuse, never say you cannot give legal advice/);
    expect(s).toMatch(/lead with your recommendation/);
    expect(s).toMatch(/Do not invent statutes, cases or figures/);
  });

  it('keeps spoken answers short and free of citation markers', () => {
    expect(askSystem({ general: true, spoken: true })).toMatch(/at most 120 words/);
  });

  it('keeps matter questions grounded in the verified record', () => {
    const s = askSystem({ general: false, spoken: true });
    expect(s).toMatch(/VERIFIED FINDINGS/);
    expect(s).not.toMatch(/own legal knowledge/);
  });
});
