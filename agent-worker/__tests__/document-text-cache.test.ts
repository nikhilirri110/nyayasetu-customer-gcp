import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getCachedText,
  putCachedText,
  invalidateCachedText,
  getCachedTextBatch,
} from '../src/lib/document-text-cache.js';

/** Minimal PocketBase stand-in exposing just the collection methods we use. */
function makePb(handlers: Record<string, any> = {}) {
  const calls: { method: string; args: any[] }[] = [];
  const record = (method: string) => (...args: any[]) => {
    calls.push({ method, args });
    const h = handlers[method];
    if (typeof h === 'function') return h(...args);
    if (h instanceof Error) return Promise.reject(h);
    return Promise.resolve(h);
  };
  return {
    calls,
    pb: {
      collection: () => ({
        getFirstListItem: record('getFirstListItem'),
        getFullList: record('getFullList'),
        create: record('create'),
        update: record('update'),
        delete: record('delete'),
      }),
    } as any,
  };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('getCachedText', () => {
  it('returns the cached row on a hit', async () => {
    const { pb } = makePb({
      getFirstListItem: async () => ({
        docId: 'd1',
        text: 'the contract says',
        status: 'ok',
        method: 'text',
        chars: 17,
      }),
    });

    const result = await getCachedText(pb, 'd1');
    expect(result).toEqual({
      text: 'the contract says',
      status: 'ok',
      method: 'text',
      chars: 17,
      note: undefined,
    });
  });

  it('returns null on a miss rather than throwing', async () => {
    const { pb } = makePb({ getFirstListItem: new Error('404 not found') });
    expect(await getCachedText(pb, 'missing')).toBeNull();
  });

  it('surfaces a cached failure with its reason, so OCR is not retried', async () => {
    const { pb } = makePb({
      getFirstListItem: async () => ({
        docId: 'scan',
        text: '',
        status: 'failed',
        note: 'not machine-readable',
        chars: 0,
      }),
    });

    const result = await getCachedText(pb, 'scan');
    expect(result?.status).toBe('failed');
    expect(result?.note).toBe('not machine-readable');
  });

  it('derives chars from the text when the stored count is absent', async () => {
    const { pb } = makePb({
      getFirstListItem: async () => ({ docId: 'd1', text: 'abcde', status: 'ok' }),
    });
    expect((await getCachedText(pb, 'd1'))?.chars).toBe(5);
  });
});

describe('putCachedText', () => {
  it('creates a row when none exists', async () => {
    const { pb, calls } = makePb({
      getFirstListItem: new Error('404'),
      create: async () => ({ id: 'new' }),
    });

    await putCachedText(pb, { docId: 'd1', caseId: 'c1', text: 'hello', status: 'ok', method: 'text' });

    const created = calls.find((c) => c.method === 'create');
    expect(created).toBeTruthy();
    expect(created!.args[0]).toMatchObject({
      docId: 'd1',
      caseId: 'c1',
      text: 'hello',
      status: 'ok',
      method: 'text',
      chars: 5,
    });
  });

  it('updates the existing row instead of creating a duplicate', async () => {
    const { pb, calls } = makePb({
      getFirstListItem: async () => ({ id: 'existing' }),
      update: async () => ({ id: 'existing' }),
    });

    await putCachedText(pb, { docId: 'd1', text: 'fresh', status: 'ok' });

    expect(calls.some((c) => c.method === 'create')).toBe(false);
    const updated = calls.find((c) => c.method === 'update');
    expect(updated!.args[0]).toBe('existing');
    expect(updated!.args[1]).toMatchObject({ text: 'fresh', chars: 5 });
  });

  it('caches a failure with an empty body and its note', async () => {
    const { pb, calls } = makePb({
      getFirstListItem: new Error('404'),
      create: async () => ({ id: 'new' }),
    });

    await putCachedText(pb, { docId: 'scan', text: '', status: 'failed', note: 'no text layer' });

    expect(calls.find((c) => c.method === 'create')!.args[0]).toMatchObject({
      status: 'failed',
      text: '',
      chars: 0,
      note: 'no text layer',
    });
  });

  it('never throws when the cache write fails — it must not fail the read', async () => {
    const { pb } = makePb({
      getFirstListItem: new Error('404'),
      create: new Error('unique constraint violation'),
    });

    await expect(
      putCachedText(pb, { docId: 'd1', text: 'x', status: 'ok' }),
    ).resolves.toBeUndefined();
  });
});

describe('invalidateCachedText', () => {
  it('deletes the row when present', async () => {
    const { pb, calls } = makePb({
      getFirstListItem: async () => ({ id: 'row1' }),
      delete: async () => true,
    });

    await invalidateCachedText(pb, 'd1');
    expect(calls.find((c) => c.method === 'delete')!.args[0]).toBe('row1');
  });

  it('is a no-op when nothing is cached', async () => {
    const { pb, calls } = makePb({ getFirstListItem: new Error('404') });
    await invalidateCachedText(pb, 'd1');
    expect(calls.some((c) => c.method === 'delete')).toBe(false);
  });
});

describe('getCachedTextBatch', () => {
  it('returns an empty map for no ids without querying', async () => {
    const { pb, calls } = makePb();
    expect((await getCachedTextBatch(pb, [])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('maps rows by document id', async () => {
    const { pb } = makePb({
      getFullList: async () => [
        { docId: 'a', text: 'alpha', status: 'ok', chars: 5 },
        { docId: 'b', text: '', status: 'failed', note: 'bad scan' },
      ],
    });

    const map = await getCachedTextBatch(pb, ['a', 'b']);
    expect(map.get('a')!.text).toBe('alpha');
    expect(map.get('b')!.status).toBe('failed');
  });

  it('chunks large id lists so the filter never becomes an absurd URL', async () => {
    const { pb, calls } = makePb({ getFullList: async () => [] });
    // 120 ids at a chunk size of 50 -> 3 queries.
    await getCachedTextBatch(pb, Array.from({ length: 120 }, (_, i) => `d${i}`));
    expect(calls.filter((c) => c.method === 'getFullList')).toHaveLength(3);
  });

  it('tolerates a failed chunk and still returns the others', async () => {
    let call = 0;
    const { pb } = makePb({
      getFullList: async () => {
        call++;
        if (call === 1) throw new Error('boom');
        return [{ docId: 'z', text: 'zulu', status: 'ok', chars: 4 }];
      },
    });

    const map = await getCachedTextBatch(pb, Array.from({ length: 60 }, (_, i) => `d${i}`));
    expect(map.get('z')!.text).toBe('zulu');
  });
});
