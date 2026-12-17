import { describe, expect, it, vi, beforeEach } from 'vitest';

// H-1/H-13: connecting again after needs_reconnect closes the engine's reconnect
// task and drops the stale mail cursor so sync restarts cleanly.
const state = vi.hoisted(() => ({
  existing: null as any,
  tasks: [] as any[],
  updates: [] as [string, string, any][],
}));

vi.mock('@/lib/os/server', () => {
  const col = (name: string) => ({
    getFirstListItem: async () => { if (!state.existing) throw new Error('missing'); return state.existing; },
    getFullList: async (o: any) => (name === 'tasks' ? state.tasks.filter((t) => o.filter.includes(t.origin_id) && t.status === 'open') : []),
    update: async (id: string, v: any) => { state.updates.push([name, id, v]); return { id, ...v }; },
    create: async (v: any) => ({ id: 'new', ...v }),
  });
  return { adminPb: async () => ({ collection: col, filter: (s: string, p: Record<string, string>) => s.replace(/\{:(\w+)\}/g, (_, k) => `"${p[k]}"`) }) };
});
vi.mock('@/lib/os/secret-box', () => ({ open: () => ({ refresh_token: 'old' }), seal: () => 'sealed' }));

import { reconnectCursor, saveConnection } from '@/lib/os/connectors/store';

const claims = { uid: 'u1', firm: 'f1', vendor: 'google', features: ['mail', 'calendar'], backfill: 0 } as any;
const tokens = { access_token: 'a', refresh_token: 'r', expires_at: 0, scope: 's' };

beforeEach(() => { state.existing = null; state.tasks = []; state.updates = []; });

describe('saveConnection reconnect', () => {
  it('closes the open reconnect task and clears the mail cursor', async () => {
    state.existing = { id: 'c1', user: 'u1', vendor: 'google', account_email: 'a@x.com', status: 'needs_reconnect', mail_cursor: '123|tok', last_mail_sync: '2026-10-01T00:00:00.000Z', secret: 's' };
    state.tasks = [{ id: 't1', origin_id: 'c1', status: 'open' }, { id: 't2', origin_id: 'other', status: 'open' }];
    await saveConnection(claims, tokens, 'a@x.com');
    const conn = state.updates.find(([n]) => n === 'connectors')![2];
    expect(conn).toMatchObject({ status: 'active', mail_cursor: '', mail_since: '2026-10-01T00:00:00.000Z' });
    const closed = state.updates.filter(([n]) => n === 'tasks');
    expect(closed.map(([, id]) => id)).toEqual(['t1']);
    expect(closed[0][2]).toMatchObject({ status: 'done' });
  });

  it('keeps the cursor and leaves tasks alone for an active connection on the same mailbox', async () => {
    state.existing = { id: 'c1', user: 'u1', vendor: 'google', account_email: 'a@x.com', status: 'active', mail_cursor: '123', secret: 's' };
    state.tasks = [{ id: 't1', origin_id: 'c1', status: 'open' }];
    await saveConnection(claims, tokens, 'a@x.com');
    expect(state.updates.find(([n]) => n === 'connectors')![2].mail_cursor).toBeUndefined();
    expect(state.updates.some(([n]) => n === 'tasks')).toBe(false);
  });
});

describe('reconnectCursor', () => {
  const now = new Date('2026-10-15T00:00:00.000Z');
  it('falls back to the backfill window when there was never a sync', () => {
    expect(reconnectCursor({ status: 'needs_reconnect', last_mail_sync: '' }, true, now, 2)).toEqual({ mail_cursor: '', mail_since: '2026-10-13T00:00:00.000Z' });
  });
  it('restarts from now for a different mailbox', () => {
    expect(reconnectCursor({ status: 'needs_reconnect', last_mail_sync: '2026-10-01T00:00:00.000Z' }, false, now, 0)).toEqual({ mail_cursor: '', mail_since: now.toISOString() });
  });
});
