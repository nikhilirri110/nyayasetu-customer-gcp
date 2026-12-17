// Voice, phone and MCP read matters through one boundary (app/api/mcp/_lib/access.ts):
// the client AI policy and single-region residency apply on every path.
import { describe, it, expect, vi } from 'vitest';

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const firm = { id: 'f1', settings: { residency: { region: 'US', single_region: false } } };
const matters: any[] = [
  { id: 'mok000000000001', firm: 'f1', name: 'Open', number: '1', status: 'active', region: 'US', team: ['u1'], walled_users: [], client_ai_policy: { ai_permitted: 'yes' } },
  { id: 'mno000000000002', firm: 'f1', name: 'No AI', number: '2', status: 'active', region: 'US', team: ['u1'], walled_users: [], client_ai_policy: { ai_permitted: 'no' } },
  { id: 'min000000000003', firm: 'f1', name: 'India', number: '3', status: 'active', region: 'IN', team: ['u1'], walled_users: [], client_ai_policy: { ai_permitted: 'yes', residency: 'India single-region' } },
];
const pb = {
  filter: (s: string) => s,
  collection: (col: string) => ({
    getFullList: async () => (col === 'matters' ? matters : []),
    getOne: async (id: string) => {
      if (col === 'firms') return firm;
      const m = matters.find((x) => x.id === id);
      if (!m) throw new Error('404');
      return m;
    },
    getList: async () => ({ items: [] }),
  }),
};
vi.mock('@/lib/os/server', () => ({ adminPb: async () => pb, audit: vi.fn(async () => {}), HttpError }));

const { callerMatters, matterFor } = await import('@/app/api/mcp/_lib/access');
const { aiMatterBlock } = await import('@/lib/os/voice-server');

const caller = (tokenId = 'tok123', client = 'ChatGPT') => ({ user: { id: 'u1', firm: 'f1', role: 'partner', name: 'Maya' } as any, scopes: ['matters:read'], client, tokenId });

describe('AI policy on spoken and MCP reads', () => {
  it('leaves blocked matters out of every cross-matter list', async () => {
    expect((await callerMatters(caller())).map((m) => m.name)).toEqual(['Open']);
    expect((await callerMatters(caller('phone', 'Nyaya Setu phone line'))).map((m) => m.name)).toEqual(['Open']);
    // Only to name them (so voice can explain), never to read them.
    expect((await callerMatters(caller(), { includeBlocked: true })).length).toBe(3);
  });

  it('refuses a blocked matter by id, with the reason', async () => {
    await expect(matterFor(caller(), 'mno000000000002')).rejects.toThrow(/does not permit AI/);
    await expect(matterFor(caller('voice', 'Nyaya Setu voice'), 'min000000000003')).rejects.toThrow(/must stay in IN/);
    expect((await matterFor(caller(), 'mok000000000001')).name).toBe('Open');
  });

  it('applies the firm single-region switch too', () => {
    const single = { settings: { residency: { region: 'US' as const, single_region: true } } };
    expect(aiMatterBlock({ region: 'IN', client_ai_policy: { ai_permitted: 'yes' } }, single, 'US', 'ChatGPT')).toMatch(/ChatGPT is processed in the US/);
    expect(aiMatterBlock({ region: 'IN', client_ai_policy: { ai_permitted: 'yes' } }, single, 'IN', 'Nyaya Setu voice')).toBeNull();
    expect(aiMatterBlock({ region: 'US', client_ai_policy: { ai_permitted: 'yes' } }, single, 'US', 'ChatGPT')).toBeNull();
  });
});
