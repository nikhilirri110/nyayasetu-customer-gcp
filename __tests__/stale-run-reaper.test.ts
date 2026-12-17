import { describe, it, expect, vi } from 'vitest';
import { reapStaleRuns, findActiveRunId } from '@/lib/agent-runs-server';

/**
 * Minimal PocketBase mock for the agent_runs collection. `getFullList` returns
 * the runs the test pre-flags as stale (we assert the FILTER separately rather
 * than re-implementing PocketBase's date parsing); `update` mutates in place so
 * a reaped run drops out of the subsequent `getList` active query.
 */
function makePb(runs: any[]) {
  const updates: Array<{ id: string; data: any }> = [];
  const captured: { getFullList: any[]; getList: any[] } = { getFullList: [], getList: [] };
  const api = {
    getFullList: vi.fn(async (opts: any) => {
      captured.getFullList.push(opts);
      return runs.filter((r) => r.__stale && (r.status === 'queued' || r.status === 'running'));
    }),
    update: vi.fn(async (id: string, data: any) => {
      updates.push({ id, data });
      const r = runs.find((x) => x.id === id);
      if (r) Object.assign(r, data);
      return { id, ...data };
    }),
    getList: vi.fn(async (_page: number, per: number, opts: any) => {
      captured.getList.push(opts);
      const active = runs.filter((r) => r.status === 'queued' || r.status === 'running');
      return { items: active.slice(0, per) };
    }),
  };
  const pb = { collection: () => api } as any;
  return { pb, updates, captured, api };
}

describe('reapStaleRuns', () => {
  it('fails every orphaned (stale, non-terminal) run and reports the count', async () => {
    const runs = [
      { id: 'r1', status: 'running', __stale: true },
      { id: 'r2', status: 'queued', __stale: true },
      { id: 'r3', status: 'running', __stale: false }, // fresh — must be untouched
      { id: 'r4', status: 'completed', __stale: true }, // terminal — must be untouched
    ];
    const { pb, updates } = makePb(runs);

    const reaped = await reapStaleRuns(pb, { chatId: 'chat-1' });

    expect(reaped).toBe(2);
    expect(updates.map((u) => u.id).sort()).toEqual(['r1', 'r2']);
    for (const u of updates) {
      expect(u.data.status).toBe('failed');
      expect(u.data.error).toMatch(/worker stopped responding/i);
      expect(u.data.finished_at).toBeTruthy();
    }
  });

  it('scopes the query to the chat and only non-terminal statuses past the cutoff', async () => {
    const { pb, captured } = makePb([]);
    await reapStaleRuns(pb, { chatId: 'chat-xyz' });
    const filter = captured.getFullList[0].filter as string;
    expect(filter).toContain('chat_id = "chat-xyz"');
    expect(filter).toContain('status = "queued"');
    expect(filter).toContain('status = "running"');
    expect(filter).toContain('updated < "');
  });

  it('omits the chat scope for a global sweep', async () => {
    const { pb, captured } = makePb([]);
    await reapStaleRuns(pb);
    expect(captured.getFullList[0].filter).not.toContain('chat_id');
  });

  it('never throws and still counts successes when one update fails', async () => {
    const runs = [
      { id: 'ok', status: 'running', __stale: true },
      { id: 'boom', status: 'running', __stale: true },
    ];
    const { pb, api } = makePb(runs);
    api.update.mockImplementation(async (id: string) => {
      if (id === 'boom') throw new Error('record rule denied');
      return { id };
    });
    const reaped = await reapStaleRuns(pb, { chatId: 'c' });
    expect(reaped).toBe(1); // only 'ok' succeeded; the throw was swallowed
  });
});

describe('findActiveRunId', () => {
  it('reaps stale runs first, so an orphaned run is no longer returned as active', async () => {
    const runs = [{ id: 'dead', status: 'running', __stale: true }];
    const { pb, captured } = makePb(runs);

    const active = await findActiveRunId(pb, 'chat-1');

    // The reaper ran (getFullList) BEFORE the active query (getList)...
    expect(captured.getFullList.length).toBe(1);
    expect(captured.getList.length).toBe(1);
    // ...and since 'dead' got flipped to failed, no active run is handed back.
    expect(active).toBeNull();
  });

  it('returns a genuinely active run untouched', async () => {
    const runs = [{ id: 'live', status: 'running', __stale: false }];
    const { pb, updates } = makePb(runs);
    const active = await findActiveRunId(pb, 'chat-1');
    expect(active).toBe('live');
    expect(updates).toHaveLength(0);
  });
});
