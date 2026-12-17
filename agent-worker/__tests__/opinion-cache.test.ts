import { describe, it, expect, vi } from 'vitest';
import { createOpinionCache } from '../src/tools/opinion-cache.js';

function fakePb(records: Record<string, { id: string; opinionId: number; text: string }> = {}) {
  const calls = { get: 0, create: 0, update: 0 };
  const pb = {
    collection() {
      return {
        async getFirstListItem(filter: string) {
          calls.get++;
          const m = /opinionId\s*=\s*(\d+)/.exec(filter);
          const rec = m ? records[m[1]] : undefined;
          if (!rec) throw Object.assign(new Error('not found'), { status: 404 });
          return rec;
        },
        async create(data: any) {
          calls.create++;
          records[String(data.opinionId)] = { id: `r${data.opinionId}`, ...data };
          return records[String(data.opinionId)];
        },
        async update(id: string, data: any) {
          calls.update++;
          return { id, ...data };
        },
      };
    },
  };
  return { pb, calls, records };
}

describe('createOpinionCache', () => {
  it('serves a repeat read from memory without touching PocketBase', async () => {
    const { pb, calls } = fakePb();
    const cache = createOpinionCache({ getPb: async () => pb as any });

    await cache.put(42, 'the opinion text');
    const first = await cache.get(42);
    const second = await cache.get(42);

    expect(first).toBe('the opinion text');
    expect(second).toBe('the opinion text');
    expect(calls.get).toBe(0); // never needed PocketBase — memory had it
  });

  it('falls back to PocketBase when memory is cold, then serves from memory', async () => {
    const { pb, calls } = fakePb({ '7': { id: 'r7', opinionId: 7, text: 'persisted text' } });
    const cache = createOpinionCache({ getPb: async () => pb as any });

    expect(await cache.get(7)).toBe('persisted text');
    expect(calls.get).toBe(1);

    expect(await cache.get(7)).toBe('persisted text');
    expect(calls.get).toBe(1); // warmed into memory, no second round-trip
  });

  it('returns null for an opinion nobody has cached', async () => {
    const { pb } = fakePb();
    const cache = createOpinionCache({ getPb: async () => pb as any });

    expect(await cache.get(999)).toBeNull();
  });

  it('persists a stored opinion to PocketBase', async () => {
    const { pb, calls, records } = fakePb();
    const cache = createOpinionCache({ getPb: async () => pb as any });

    await cache.put(11, 'stored');

    expect(calls.create).toBe(1);
    expect(records['11'].text).toBe('stored');
  });

  it('degrades to memory-only when the collection is missing, without throwing', async () => {
    // This is what a deploy that has not run setup:pb looks like.
    const brokenPb = {
      collection() {
        return {
          getFirstListItem: async () => {
            throw Object.assign(new Error('collection not found'), { status: 404 });
          },
          create: async () => {
            throw Object.assign(new Error('collection not found'), { status: 404 });
          },
          update: async () => {
            throw new Error('collection not found');
          },
        };
      },
    };
    const cache = createOpinionCache({ getPb: async () => brokenPb as any });

    await expect(cache.put(5, 'text')).resolves.toBeUndefined();
    expect(await cache.get(5)).toBe('text'); // memory tier still works
    expect(await cache.get(6)).toBeNull();
  });

  it('degrades to memory-only when PocketBase is entirely unavailable', async () => {
    const cache = createOpinionCache({ getPb: async () => null });

    await expect(cache.put(1, 'text')).resolves.toBeUndefined();
    expect(await cache.get(1)).toBe('text');
    expect(await cache.get(2)).toBeNull();
  });

  it('bounds memory so a long-lived instance cannot grow without limit', async () => {
    const { pb } = fakePb();
    const cache = createOpinionCache({ getPb: async () => pb as any, memoryMax: 2 });

    await cache.put(1, 'one');
    await cache.put(2, 'two');
    await cache.put(3, 'three');

    expect(cache.memorySize()).toBeLessThanOrEqual(2);
  });
});
