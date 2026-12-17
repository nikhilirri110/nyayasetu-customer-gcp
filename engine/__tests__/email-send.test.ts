import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';

const rows: Record<string, Record<string, any>> = {};
const created: { col: string; data: any }[] = [];
const updated: { col: string; id: string; data: any }[] = [];
const fakePb = {
  filter: (s: string) => s,
  collection: (col: string) => ({
    getOne: async (id: string) => { const r = rows[col]?.[id]; if (!r) throw new Error('404'); return r; },
    getList: async () => ({ items: [] }),
    create: async (data: any) => { created.push({ col, data }); return { id: `${col}1`, ...data }; },
    update: async (id: string, data: any) => { updated.push({ col, id, data }); return data; },
  }),
};
vi.mock('../src/pb.js', () => ({ db: async () => fakePb }));
vi.mock('../src/audit.js', () => ({ audit: vi.fn(async () => {}), sha256: (s: string) => createHash('sha256').update(s).digest('hex') }));
vi.mock('../src/llm.js', () => ({ llm: vi.fn(), UNTRUSTED_CONTENT_RULE: '' }));
vi.mock('../src/config.js', () => ({ config: { models: {} } }));
vi.mock('../src/matter.js', () => ({ loadSources: vi.fn(), loadText: vi.fn(), loadIssues: vi.fn(), bySeverity: vi.fn() }));
vi.mock('../src/capabilities/review.js', () => ({ dealBrief: vi.fn() }));
vi.mock('../src/capabilities/workproduct.js', () => ({ saveWorkProduct: vi.fn() }));

const { emailSendExternal, NOT_DELIVERED } = await import('../src/capabilities/comms.js');

const payload = { to: ['oc@other.com'], cc: [], subject: 'Consents', body: 'Please send the consents.' };
const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
const ctx = (approval: string) => ({ matter: { id: 'm1', firm: 'f1' }, step: { approval } }) as any;

beforeEach(() => {
  created.length = 0; updated.length = 0;
  rows.users = { p1: { id: 'p1', firm: 'f1', role: 'partner' }, a1: { id: 'a1', firm: 'f1', role: 'associate' } };
  rows.matters = { m1: { firm: 'f1', team: ['p1', 'a1'], walled_users: [] } };
  rows.approvals = {
    ok: { id: 'ok', status: 'approved', decided_by: 'p1', required_role: 'partner', payload, payload_hash: hash, work_product: 'w1' },
    assoc: { id: 'assoc', status: 'approved', decided_by: 'a1', required_role: 'partner', payload, payload_hash: hash },
    nohash: { id: 'nohash', status: 'approved', decided_by: 'p1', required_role: 'partner', payload, payload_hash: '' },
  };
});

describe('external email after approval', () => {
  it('is recorded as not delivered, never as sent', async () => {
    const r = await emailSendExternal(ctx('ok'));
    const out = created.find((c) => c.col === 'outbox')!.data;
    expect(out.status).toBe('queued');
    expect(out.sent_at).toBeUndefined();
    expect(out.note).toBe(NOT_DELIVERED);
    expect(r.output.delivered).toBe(false);
    expect(r.summary).toMatch(/not delivered/);
    // The work product is approved, not "delivered".
    expect(updated.find((u) => u.col === 'work_products')!.data.status).toBe('approved');
  });

  it('refuses when the approver lacks the role or the hash is missing', async () => {
    await expect(emailSendExternal(ctx('assoc'))).rejects.toThrow(/partner/);
    await expect(emailSendExternal(ctx('nohash'))).rejects.toThrow(/payload hash/);
    expect(created).toHaveLength(0);
  });
});
