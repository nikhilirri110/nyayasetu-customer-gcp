import { describe, it, expect, vi, afterEach } from 'vitest';

const saved = process.env.COMPACTION_MODEL;

async function load(value?: string) {
  vi.resetModules();
  if (value === undefined) delete process.env.COMPACTION_MODEL;
  else process.env.COMPACTION_MODEL = value;
  return await import('../src/compaction.js');
}

afterEach(() => {
  if (saved === undefined) delete process.env.COMPACTION_MODEL;
  else process.env.COMPACTION_MODEL = saved;
});

describe('resolveCompactionModel', () => {
  it('defaults to haiku regardless of the run model', async () => {
    const { resolveCompactionModel } = await load();
    expect(resolveCompactionModel('claude-sonnet-5')).toBe('haiku');
  });
  it('inherit resolves to the run model (top-level query has no SDK inherit)', async () => {
    const { resolveCompactionModel } = await load('inherit');
    expect(resolveCompactionModel('claude-sonnet-5')).toBe('claude-sonnet-5');
  });
  it('a pinned id passes through', async () => {
    const { resolveCompactionModel } = await load('claude-haiku-4-5-20251001');
    expect(resolveCompactionModel('claude-sonnet-5')).toBe('claude-haiku-4-5-20251001');
  });
});
