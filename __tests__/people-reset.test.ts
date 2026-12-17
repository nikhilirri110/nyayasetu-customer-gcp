import { describe, expect, it, vi, beforeEach } from 'vitest';

// H2: password reset and role changes are admin-only, never hand back the link,
// and never touch a deactivated account.
const state = vi.hoisted(() => ({
  me: { id: 'me', firm: 'f1', role: 'admin', name: 'Ada Admin' } as any,
  users: {} as Record<string, any>,
  updates: [] as [string, any][],
  emailed: true,
  link: null as any,
  devices: [] as any[],
  audits: [] as any[],
}));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  const col = (name: string) => ({
    getOne: async (id: string) => { const u = state.users[id]; if (name === 'users' && !u) throw new Error('missing'); return name === 'firms' ? { name: 'Firm', status: 'active' } : u; },
    getList: async () => ({ totalItems: 1, items: [] }),
    getFullList: async (o: any) => (name === 'devices' ? state.devices.filter((d) => o.filter.includes(`"${d.user}"`)) : []),
    update: async (id: string, v: any) => { state.updates.push([id, v]); return v; },
    delete: async (id: string) => { state.devices = state.devices.filter((d) => d.id !== id); return true; },
  });
  return {
    ...real, requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    adminPb: async () => ({ collection: col, filter: (s: string, p: Record<string, unknown> = {}) => s.replace(/\{:(\w+)\}/g, (_m, k) => JSON.stringify(p[k])) }),
    audit: async (e: any) => { state.audits.push(e); return {}; },
  };
});
vi.mock('@/app/api/os/people/_lib', () => ({
  ROLES: ['partner', 'associate', 'paralegal', 'knowledge', 'admin'],
  linkOrigin: () => 'https://app.example',
  issueAccountLink: async () => ({ code: 'SECRET-CODE-1234567890', id: 'inv1', expires: '2026-10-16T00:00:00Z' }),
  emailAccountLink: async () => ({ sent: state.emailed }),
  initialsOf: (n: string) => n.slice(0, 2).toUpperCase(),
  findLink: async () => state.link,
}));

import { POST } from '@/app/api/os/people/[id]/route';
import { POST as REDEEM } from '@/app/api/os/people/redeem/route';

const call = async (id: string, body: unknown) => {
  const res = await POST(new Request('http://localhost/api/os/people/' + id, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: res.status, json: await res.json() };
};

beforeEach(() => {
  state.me = { id: 'me', firm: 'f1', role: 'admin', name: 'Ada Admin' };
  state.users = {
    a1: { id: 'a1', firm: 'f1', role: 'associate', name: 'Amy', email: 'amy@x.com', disabled: false },
    d1: { id: 'd1', firm: 'f1', role: 'associate', name: 'Dan', email: 'dan@x.com', disabled: true },
    o1: { id: 'o1', firm: 'f2', role: 'associate', name: 'Other', email: 'o@y.com', disabled: false },
  };
  state.updates = [];
  state.emailed = true;
  state.devices = [{ id: 'p1', user: 'a1' }, { id: 'p2', user: 'a1' }, { id: 'p3', user: 'o1' }];
  state.audits = [];
});

describe('POST /api/os/people/:id', () => {
  it('emails the reset link and never returns it', async () => {
    const r = await call('a1', { action: 'reset' });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ expires: expect.any(String), emailed: true });
    expect(JSON.stringify(r.json)).not.toContain('SECRET-CODE');
  });

  it('still hides the link when the email fails', async () => {
    state.emailed = false;
    const r = await call('a1', { action: 'reset' });
    expect(r.json.emailed).toBe(false);
    expect(r.json.link).toBeUndefined();
  });

  it('refuses reset for a deactivated account', async () => {
    expect((await call('d1', { action: 'reset' })).status).toBe(409);
  });

  it('refuses reset and role changes from a partner', async () => {
    state.me = { id: 'p1', firm: 'f1', role: 'partner', name: 'Pat' };
    expect((await call('a1', { action: 'reset' })).status).toBe(403);
    expect((await call('a1', { action: 'role', role: 'partner' })).status).toBe(403);
    expect(state.updates).toEqual([]);
  });

  it('signs a deactivated person out of every phone, and says so in the audit', async () => {
    expect((await call('a1', { action: 'deactivate' })).status).toBe(200);
    expect(state.devices.map((d) => d.id)).toEqual(['p3']);
    const a = state.audits.find((e) => e.type === 'people.deactivated');
    expect(a.summary).toContain('2 phone(s) signed out');
    expect(a.detail).toMatchObject({ devices_removed: 2 });
  });

  it('lets an admin change a role, and hides other firms', async () => {
    expect((await call('a1', { action: 'role', role: 'paralegal' })).status).toBe(200);
    expect(state.updates).toEqual([['a1', { role: 'paralegal' }]]);
    expect((await call('o1', { action: 'reset' })).status).toBe(404);
  });
});

describe('POST /api/os/people/redeem (reset link)', () => {
  const redeem = async (user: string) => {
    state.link = { id: 'inv1', kind: 'reset', firm: 'f1', user, email: 'x@x.com' };
    const res = await REDEEM(new Request('http://localhost/api/os/people/redeem', { method: 'POST', body: JSON.stringify({ code: 'c'.repeat(32), name: 'Amy', password: 'long-enough-pw' }) }));
    return res.status;
  };

  it('sets the password without touching disabled', async () => {
    expect(await redeem('a1')).toBe(200);
    const write = state.updates.find(([id]) => id === 'a1')![1];
    expect(write.password).toBe('long-enough-pw');
    expect('disabled' in write).toBe(false);
  });

  it('refuses a deactivated account', async () => {
    expect(await redeem('d1')).toBe(403);
    expect(state.updates.some(([id]) => id === 'd1')).toBe(false);
  });
});
