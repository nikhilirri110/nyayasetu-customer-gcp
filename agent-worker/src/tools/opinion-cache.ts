/**
 * Two-tier cache for CourtListener opinion text.
 *
 * Opinions are immutable public record, so a cache hit is always safe and always
 * saves an upstream request. That matters more than usual here: the account's free
 * tier allows only 125 requests/DAY across every user and instance combined, so a
 * re-fetch of something we already have is quota that a real question can't use.
 *
 * Tier 1 is an in-process Map — fast, and it neutralizes the agent's habit of
 * re-requesting the same opinion within a single run. But Cloud Run recycles and
 * scales instances constantly (there is no shared filesystem), so tier 1 alone
 * loses everything on every scale event. Tier 2 persists to PocketBase, shared by
 * every instance and surviving restarts.
 *
 * Every PocketBase interaction is best-effort: this is an optimization, and it must
 * NEVER fail an opinion read. In particular, if the `courtlistener_opinions`
 * collection does not exist yet (a deploy that has not run setup:pb), the cache
 * quietly degrades to memory-only rather than breaking case-law research.
 */
import type PocketBase from 'pocketbase';

export const OPINION_COLLECTION = 'courtlistener_opinions';

/** The slice of the PocketBase client this module uses (kept narrow for testing). */
interface PbLike {
  collection(name: string): {
    getFirstListItem(filter: string, opts?: Record<string, unknown>): Promise<any>;
    create(data: Record<string, unknown>): Promise<any>;
    update(id: string, data: Record<string, unknown>): Promise<any>;
  };
}

export interface OpinionCacheOptions {
  getPb: () => Promise<PocketBase | PbLike | null>;
  /** Max opinions held in process. Opinions are large, so this stays modest. */
  memoryMax?: number;
}

export function createOpinionCache(opts: OpinionCacheOptions) {
  const memoryMax = opts.memoryMax ?? 64;
  const memory = new Map<number, string>();

  function remember(id: number, text: string): void {
    if (memory.has(id)) memory.delete(id);
    else if (memory.size >= memoryMax) {
      // Map preserves insertion order, so the first key is the oldest.
      const oldest = memory.keys().next().value;
      if (oldest !== undefined) memory.delete(oldest);
    }
    memory.set(id, text);
  }

  async function get(id: number): Promise<string | null> {
    const hit = memory.get(id);
    if (hit !== undefined) return hit;

    try {
      const pb = await opts.getPb();
      if (!pb) return null;
      const rec = await (pb as PbLike)
        .collection(OPINION_COLLECTION)
        .getFirstListItem(`opinionId = ${Number(id)}`, { $autoCancel: false });
      const text = typeof rec?.text === 'string' ? rec.text : '';
      if (!text) return null;
      remember(id, text);
      return text;
    } catch {
      // Miss, missing collection, auth failure, network — all mean "no cached copy".
      return null;
    }
  }

  async function put(id: number, text: string): Promise<void> {
    remember(id, text);
    try {
      const pb = await opts.getPb();
      if (!pb) return;
      await (pb as PbLike).collection(OPINION_COLLECTION).create({
        opinionId: Number(id),
        text,
        chars: text.length,
      });
    } catch {
      // Already cached by another instance, or the collection isn't set up yet.
      // Memory tier already has it; nothing here is worth failing a read over.
    }
  }

  return { get, put, memorySize: () => memory.size };
}
