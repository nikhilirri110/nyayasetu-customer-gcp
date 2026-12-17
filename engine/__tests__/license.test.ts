// Nyaya Setu: the engine stops model work for a firm on license hold.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const firms: Record<string, any> = {};
const events: any[] = [];
const usage: any[] = [];
vi.mock('../src/pb.js', () => ({
  db: async () => ({
    filter: (s: string, p: any) => JSON.stringify({ s, p }),
    collection: (name: string) => ({
      getOne: async (id: string) => { if (!firms[id]) throw new Error('404'); return firms[id]; },
      getFullList: async () => (name === 'events' ? events : name === 'usage_daily' ? usage : []),
    }),
  }),
}));

beforeEach(async () => { for (const k of Object.keys(firms)) delete firms[k]; events.length = 0; usage.length = 0; (await import('../src/budget.js')).resetBudgetCache(); });

describe('engine license', () => {
  it('starts the budget month at midnight in India', async () => {
    const { istMonthStart } = await import('../src/license.js');
    expect(istMonthStart(new Date('2026-11-30T19:00:00Z')).toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });

  it('refuses model work for an expired firm', async () => {
    firms.f1 = { ai_budget_usd: 0, settings: { license: { seats: 3, expires_on: '2020-01-01', budget_inr: 0, inr_per_usd: 84, features: { voice: true, causelists: true } } } };
    const { assertBudget } = await import('../src/budget.js');
    await expect(assertBudget('f1')).rejects.toThrow(/license ended on 1 January 2020/);
  });

  it('counts voice and transcription toward the budget', async () => {
    firms.f2 = { ai_budget_usd: 1, settings: {} };
    events.push({ cost_usd: 0.5 });
    usage.push({ kind: 'voice_seconds', quantity: 1200, cost_usd: 0 });
    const { assertBudget } = await import('../src/budget.js');
    await expect(assertBudget('f2')).rejects.toThrow(/AI budget for/);
  });

  it('lets a firm under budget and in date through', async () => {
    firms.f3 = { ai_budget_usd: 10, settings: { license: { seats: 3, expires_on: '2099-01-01', budget_inr: 840, inr_per_usd: 84, features: { voice: true, causelists: true } } } };
    events.push({ cost_usd: 1 });
    const { assertBudget } = await import('../src/budget.js');
    await expect(assertBudget('f3')).resolves.toBeUndefined();
  });
});
