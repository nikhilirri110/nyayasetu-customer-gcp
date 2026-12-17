import { describe, it, expect } from 'vitest';
import { createAsyncCache, runPool } from '../src/jobs/concurrency.js';

describe('createAsyncCache', () => {
  it('calls the loader once per key even under concurrent access', async () => {
    const calls: string[] = [];
    const get = createAsyncCache(async (key: string) => {
      calls.push(key);
      await new Promise((r) => setTimeout(r, 5));
      return `text:${key}`;
    });

    // Fire many concurrent reads for the same two docs (simulating many cells
    // of the same document being extracted at once).
    const results = await Promise.all([
      get('d1'), get('d2'), get('d1'), get('d1'), get('d2'), get('d1'),
    ]);

    expect(results).toEqual(['text:d1', 'text:d2', 'text:d1', 'text:d1', 'text:d2', 'text:d1']);
    expect(calls.sort()).toEqual(['d1', 'd2']); // one load per distinct key
  });

  it('caches a rejected load (does not re-run a broken loader)', async () => {
    let n = 0;
    const get = createAsyncCache(async () => {
      n++;
      throw new Error('boom');
    });
    await expect(get('x')).rejects.toThrow('boom');
    await expect(get('x')).rejects.toThrow('boom');
    expect(n).toBe(1);
  });
});

describe('runPool', () => {
  it('processes every item exactly once', async () => {
    const items = Array.from({ length: 25 }, (_, i) => i);
    const seen: number[] = [];
    await runPool(items, 6, async (item) => {
      await new Promise((r) => setTimeout(r, 1));
      seen.push(item);
    });
    expect(seen.sort((a, b) => a - b)).toEqual(items);
  });

  it('never exceeds the concurrency limit', async () => {
    const items = Array.from({ length: 30 }, (_, i) => i);
    let active = 0;
    let peak = 0;
    await runPool(items, 5, async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
    });
    expect(peak).toBeLessThanOrEqual(5);
    expect(peak).toBeGreaterThan(1); // actually ran concurrently
  });

  it('handles limit larger than the item count and empty lists', async () => {
    const seen: number[] = [];
    await runPool([1, 2, 3], 10, async (n) => { seen.push(n); });
    expect(seen.sort()).toEqual([1, 2, 3]);
    await expect(runPool([], 4, async () => {})).resolves.toBeUndefined();
  });

  it('stops pulling new work once the signal is aborted', async () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    const signal = { aborted: false };
    let processed = 0;
    await runPool(items, 4, async () => {
      processed++;
      if (processed === 8) signal.aborted = true;
      await new Promise((r) => setTimeout(r, 1));
    }, { signal });
    // A few in-flight workers may finish after the abort flips, but the pool
    // must not drain the whole list.
    expect(processed).toBeLessThan(items.length);
  });
});
