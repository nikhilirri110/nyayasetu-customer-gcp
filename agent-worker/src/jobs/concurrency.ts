/**
 * Small concurrency primitives shared by background jobs.
 *
 * createAsyncCache: memoise an async loader by key so the SAME expensive load
 * (e.g. downloading + text-extracting a document) runs once even when many
 * callers request it concurrently. In-flight promises are shared; a rejection
 * is cached too, so a broken load isn't retried in a hot loop.
 *
 * runPool: a bounded-concurrency worker pool. Unlike lockstep batching (run N,
 * await ALL N, repeat) a pool keeps `limit` workers continuously pulling from
 * the queue, so a single slow item never stalls the others behind a barrier.
 */

export function createAsyncCache<T>(
  loader: (key: string) => Promise<T>,
): (key: string) => Promise<T> {
  const cache = new Map<string, Promise<T>>();
  return (key: string) => {
    let hit = cache.get(key);
    if (!hit) {
      hit = loader(key);
      cache.set(key, hit);
    }
    return hit;
  };
}

export async function runPool<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
  opts: { signal?: { aborted: boolean } } = {},
): Promise<void> {
  const total = items.length;
  if (total === 0) return;
  const width = Math.max(1, Math.min(Math.floor(limit) || 1, total));
  let next = 0;

  async function runner(): Promise<void> {
    while (true) {
      if (opts.signal?.aborted) return;
      const i = next++;
      if (i >= total) return;
      await worker(items[i], i);
    }
  }

  await Promise.all(Array.from({ length: width }, () => runner()));
}
