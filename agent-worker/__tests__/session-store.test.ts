import { describe, it, expect, vi } from 'vitest';
import { decideResume, PocketBaseSessionStore, type StoredSession } from '../src/session-store.js';
import { config } from '../src/config.js';

const base: StoredSession = {
  id: 'rec1',
  chat_id: 'chat1',
  session_id: 'sess-1',
  model: 'claude-sonnet-5',
  message_count: 4,
  entries_bytes: 10_000,
  updated: new Date().toISOString(),
};

describe('decideResume', () => {
  it('resumes when the model matches and exactly one new user message was added', () => {
    const d = decideResume({ stored: base, model: 'claude-sonnet-5', messageCount: 5 });
    expect(d).toEqual({ resume: true, sessionId: 'sess-1' });
  });

  it('starts fresh when there is no stored session', () => {
    expect(decideResume({ stored: null, model: 'claude-sonnet-5', messageCount: 1 }).resume).toBe(false);
  });

  it('starts fresh when the router changed the model', () => {
    const d = decideResume({ stored: base, model: 'claude-opus-5', messageCount: 5 });
    expect(d.resume).toBe(false);
    expect((d as any).reason).toMatch(/model changed/);
  });

  it('starts fresh when the history was edited or branched', () => {
    expect(decideResume({ stored: base, model: 'claude-sonnet-5', messageCount: 3 }).resume).toBe(false);
    expect(decideResume({ stored: base, model: 'claude-sonnet-5', messageCount: 7 }).resume).toBe(false);
  });

  it('starts fresh for plan execution and approved connector actions', () => {
    expect(decideResume({ stored: base, model: 'claude-sonnet-5', messageCount: 5, executePlan: true }).resume).toBe(false);
    expect(
      decideResume({ stored: base, model: 'claude-sonnet-5', messageCount: 5, approvedConnectorAction: true }).resume,
    ).toBe(false);
  });

  it('starts fresh when the stored transcript is too large or too old', () => {
    expect(
      decideResume({ stored: { ...base, entries_bytes: config.sessionMaxBytes + 1 }, model: 'claude-sonnet-5', messageCount: 5 })
        .resume,
    ).toBe(false);
    const old = new Date(Date.now() - config.sessionMaxAgeMs - 60_000).toISOString();
    expect(decideResume({ stored: { ...base, updated: old }, model: 'claude-sonnet-5', messageCount: 5 }).resume).toBe(false);
  });
});

function fakePb() {
  const rows: any[] = [];
  let nextId = 1;
  const col = {
    create: vi.fn(async (data: any) => {
      const r = { id: String(nextId++), created: new Date(Date.now() + rows.length).toISOString(), ...data };
      rows.push(r);
      return r;
    }),
    getFullList: vi.fn(async (opts: any) => {
      const f: string = opts?.filter ?? '';
      const sid = /session_id = "([^"]+)"/.exec(f)?.[1];
      const sub = /subpath = "([^"]*)"/.exec(f)?.[1];
      const nonEmpty = /subpath != ""/.test(f);
      let out = rows.filter((r) => (!sid || r.session_id === sid) && (sub == null || r.subpath === sub) && (!nonEmpty || r.subpath));
      if (opts?.sort?.startsWith('seq')) out = [...out].sort((a, b) => a.seq - b.seq);
      return out;
    }),
    delete: vi.fn(async (id: string) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
      return true;
    }),
  };
  return { pb: { collection: () => col } as any, rows, col };
}

describe('PocketBaseSessionStore', () => {
  it('appends batches with increasing seq and loads them back in order, deduping by uuid', async () => {
    const { pb } = fakePb();
    const store = new PocketBaseSessionStore(pb);
    const key = { projectKey: 'ignored', sessionId: 's1' };
    await store.append(key, [{ type: 'user', uuid: 'a' }, { type: 'assistant', uuid: 'b' }]);
    await store.append(key, [{ type: 'assistant', uuid: 'b' }, { type: 'user', uuid: 'c' }]); // 'b' replayed
    await store.append({ ...key, subpath: 'subagents/agent-1' }, [{ type: 'user', uuid: 'x' }]);
    expect(store.appendedBytes).toBeGreaterThan(0);

    const loaded = await store.load(key);
    expect(loaded?.map((e) => e.uuid)).toEqual(['a', 'b', 'c']);
    expect(await store.listSubkeys(key)).toEqual(['subagents/agent-1']);
    expect(await store.load({ projectKey: 'x', sessionId: 'nope' })).toBeNull();
  });

  it('continues seq numbering after a load so resumed appends sort after the old ones', async () => {
    const { pb, rows } = fakePb();
    const a = new PocketBaseSessionStore(pb);
    const key = { projectKey: 'p', sessionId: 's2' };
    await a.append(key, [{ type: 'user', uuid: '1' }]);
    await a.append(key, [{ type: 'user', uuid: '2' }]);
    const b = new PocketBaseSessionStore(pb); // a new worker instance on the next run
    await b.load(key);
    await b.append(key, [{ type: 'user', uuid: '3' }]);
    const seqs = rows.filter((r) => r.session_id === 's2').map((r) => r.seq);
    expect(seqs).toEqual([0, 1, 2]);
  });

  it('delete removes every batch of the session', async () => {
    const { pb, rows } = fakePb();
    const store = new PocketBaseSessionStore(pb);
    await store.append({ projectKey: 'p', sessionId: 's3' }, [{ type: 'user', uuid: '1' }]);
    await store.append({ projectKey: 'p', sessionId: 's3', subpath: 'sub' }, [{ type: 'user', uuid: '2' }]);
    await store.delete({ projectKey: 'p', sessionId: 's3' });
    expect(rows.filter((r) => r.session_id === 's3')).toHaveLength(0);
  });
});
