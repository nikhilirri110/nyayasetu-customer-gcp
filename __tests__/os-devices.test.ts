import { beforeEach, describe, expect, it, vi } from 'vitest';

// Phone registry for push: a token belongs to one lawyer at a time, and only
// that lawyer can change or remove the row.
const state = vi.hoisted(() => ({
  me: { id: 'u1', firm: 'f1', name: 'Ada Lawyer' } as any,
  devices: {} as Record<string, any>,
  audits: [] as any[],
  seq: 0,
}));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  const col = () => ({
    getList: async (_p: number, _n: number, o: { filter: string }) => {
      const { t } = JSON.parse(o.filter);
      return { items: Object.values(state.devices).filter((d: any) => d.token === t).map((d: any) => ({ ...d })) };
    },
    getFullList: async (o: { filter: string; sort?: string }) => {
      const { u } = JSON.parse(o.filter);
      const rows = Object.values(state.devices).filter((d: any) => d.user === u).map((d: any) => ({ ...d }));
      return o.sort === '-last_seen' ? rows.sort((a: any, b: any) => String(b.last_seen).localeCompare(String(a.last_seen))) : rows;
    },
    getOne: async (id: string) => {
      const d = state.devices[id];
      if (!d) throw Object.assign(new Error('missing'), { status: 404 });
      return { ...d };
    },
    create: async (v: any) => {
      const id = `d${++state.seq}`;
      state.devices[id] = { id, ...v };
      return { ...state.devices[id] };
    },
    update: async (id: string, v: any) => {
      state.devices[id] = { ...state.devices[id], ...v };
      return { ...state.devices[id] };
    },
    delete: async (id: string) => { delete state.devices[id]; return true; },
  });
  return {
    ...real,
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    adminPb: async () => ({ collection: col, filter: (_s: string, p: any) => JSON.stringify(p) }),
    audit: async (e: any) => { state.audits.push(e); return {}; },
  };
});

import { POST as REGISTER } from '@/app/api/os/devices/route';
import { DELETE, POST as UPDATE } from '@/app/api/os/devices/[id]/route';

const body = { platform: 'ios', token: 'apns-token-aaaaaaaa', app_version: '1.0.0', locale: 'en-IN' };
const register = async (b: unknown) => {
  const res = await REGISTER(new Request('http://localhost/api/os/devices', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) }));
  return { status: res.status, json: await res.json() as any };
};
const update = async (id: string, b: unknown) => {
  const res = await UPDATE(new Request(`http://localhost/api/os/devices/${id}`, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) }), { params: Promise.resolve({ id }) });
  return { status: res.status, json: await res.json() as any };
};
const remove = async (id: string) => {
  const res = await DELETE(new Request(`http://localhost/api/os/devices/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) });
  return { status: res.status, json: await res.json() as any };
};

beforeEach(() => {
  state.me = { id: 'u1', firm: 'f1', name: 'Ada Lawyer' };
  state.devices = {};
  state.audits = [];
  state.seq = 0;
});

describe('POST /api/os/devices', () => {
  it('registers_device_and_upserts_by_token', async () => {
    const a = await register(body);
    expect(a.status).toBe(200);
    expect(state.devices[a.json.id]).toMatchObject({ firm: 'f1', user: 'u1', platform: 'ios', token: body.token, app_version: '1.0.0', locale: 'en-IN', push_enabled: true });
    expect(state.devices[a.json.id].last_seen).toEqual(expect.any(String));

    const b = await register({ ...body, app_version: '1.0.1' });
    expect(b.json.id).toBe(a.json.id);
    expect(Object.keys(state.devices)).toHaveLength(1);
    expect(state.devices[a.json.id].app_version).toBe('1.0.1');

    // Re-registering the same phone keeps what the lawyer already chose.
    await update(a.json.id, { push_enabled: false, prefs: { deadline: false } });
    await register(body);
    expect(state.devices[a.json.id]).toMatchObject({ push_enabled: false, prefs: { deadline: false } });

    // Every launch registers again; only the first one is worth an audit row.
    expect(state.audits.map((e) => e.type)).toEqual(['device.registered']);
    expect(JSON.stringify(state.audits)).not.toContain(body.token);
  });

  it('reassigns_token_to_new_user', async () => {
    const a = await register(body);
    await update(a.json.id, { push_enabled: false, prefs: { approval: false, muted_matters: ['m1'] } });

    state.me = { id: 'u2', firm: 'f2', name: 'Bo Other' };
    const b = await register(body);
    expect(b.json.id).toBe(a.json.id);
    expect(Object.keys(state.devices)).toHaveLength(1);
    // The new owner starts clean: the previous owner's choices do not carry over.
    expect(state.devices[a.json.id]).toMatchObject({ user: 'u2', firm: 'f2', push_enabled: true, prefs: {} });

    // A phone changing hands is audited for the new owner.
    expect(state.audits.map((e) => [e.type, e.actor.id])).toEqual([['device.registered', 'u1'], ['device.registered', 'u2']]);

    // The first lawyer can no longer touch it.
    state.me = { id: 'u1', firm: 'f1', name: 'Ada Lawyer' };
    expect((await update(a.json.id, { push_enabled: false })).status).toBe(404);
  });

  it('rejects_unknown_platform_400', async () => {
    expect((await register({ ...body, platform: 'windows' })).status).toBe(400);
    expect((await register({ ...body, token: '' })).status).toBe(400);
    expect(Object.keys(state.devices)).toHaveLength(0);
  });

  it('answers malformed JSON with 400, not 500', async () => {
    expect((await register('{"platform": "ios", ')).status).toBe(400);
    expect((await update('d1', 'not json')).status).toBe(400);
    expect(Object.keys(state.devices)).toHaveLength(0);
  });

  it('keeps at most 20 phones per lawyer, dropping the longest unseen', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let i = 0; i < 22; i++) {
        vi.setSystemTime(new Date(Date.UTC(2026, 9, 1, 0, i)));
        await register({ ...body, token: `apns-token-${String(i).padStart(4, '0')}` });
      }
    } finally { vi.useRealTimers(); }
    const tokens = Object.values(state.devices).map((d: any) => d.token).sort();
    expect(tokens).toHaveLength(20);
    expect(tokens).not.toContain('apns-token-0000');
    expect(tokens).not.toContain('apns-token-0001');
    expect(tokens).toContain('apns-token-0021');
  });
});

describe('POST /api/os/devices/:id', () => {
  it('prefs_update_only_by_owner_else_404', async () => {
    const a = await register(body);
    const ok = await update(a.json.id, { push_enabled: false, prefs: { approval: false, muted_matters: ['m1', 'm2'] } });
    expect(ok).toEqual({ status: 200, json: { ok: true } });
    expect(state.devices[a.json.id]).toMatchObject({ push_enabled: false, prefs: { approval: false, muted_matters: ['m1', 'm2'] } });

    // A later change to one kind leaves the others alone.
    await update(a.json.id, { prefs: { lisa_reply: false } });
    expect(state.devices[a.json.id].prefs).toEqual({ approval: false, lisa_reply: false, muted_matters: ['m1', 'm2'] });

    expect((await update(a.json.id, { prefs: { colour: true } })).status).toBe(400);

    state.me = { id: 'u2', firm: 'f1', name: 'Bo Same Firm' };
    expect((await update(a.json.id, { push_enabled: true })).status).toBe(404);
    expect((await update('nope', { push_enabled: true })).status).toBe(404);
    expect(state.devices[a.json.id].push_enabled).toBe(false);
  });
});

describe('DELETE /api/os/devices/:id', () => {
  it('delete_only_by_owner_else_404', async () => {
    const a = await register(body);

    state.me = { id: 'u2', firm: 'f1', name: 'Bo Same Firm' };
    expect((await remove(a.json.id)).status).toBe(404);
    expect(state.devices[a.json.id]).toBeDefined();

    state.me = { id: 'u1', firm: 'f1', name: 'Ada Lawyer' };
    expect(await remove(a.json.id)).toEqual({ status: 200, json: { ok: true } });
    expect(state.devices[a.json.id]).toBeUndefined();
    expect(state.audits.at(-1)).toMatchObject({ type: 'device.removed', resourceId: a.json.id });
    expect((await remove(a.json.id)).status).toBe(404);
  });
});
