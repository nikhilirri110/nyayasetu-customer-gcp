'use client';
// Live data hooks over PocketBase realtime. Every Nyaya Setu screen reads
// through these, so the UI moves as Nyaya Setu works — no refresh, no polling.
import { useEffect, useRef, useState, useCallback } from 'react';
import { pb, currentUser } from './pb';
import type { UserRecord } from './types';

type Opts = { filter?: string; sort?: string; expand?: string; enabled?: boolean; limit?: number };

/** A live list: initial fetch + realtime updates for records matching `filter`. */
export function useLiveList<T extends { id: string }>(collection: string, opts: Opts = {}) {
  const { filter = '', sort = '-created', expand, enabled = true, limit } = opts;
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = `${collection}|${filter}|${sort}|${expand}|${limit}`;
  const reload = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      try {
        const q = { filter, sort, expand } as any;
        const list = limit
          ? (await pb().collection(collection).getList<T>(1, limit, q)).items
          : await pb().collection(collection).getFullList<T>(q);
        if (!cancelled) { setItems(list); setError(null); }
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Failed to load');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    reload.current = load;
    load();
    // Debounced refetch on any change in the collection that matches our filter:
    // keeps sort/expand exact and is cheap at matter scale.
    const unsub = pb().collection(collection).subscribe('*', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(load, 150);
    }, { filter: filter || undefined } as any).catch(() => null); // realtime can drop mid-navigation; the next load() still refreshes
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      unsub.then((u) => u?.()).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  return { items, loading, error, reload: () => reload.current() };
}

/** A single live record. */
export function useLiveRecord<T extends { id: string }>(collection: string, id: string | null | undefined, expand?: string) {
  const [record, setRecord] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) { setLoading(false); return; }
    let cancelled = false;
    const load = () => pb().collection(collection).getOne<T>(id, { expand }).then((r) => { if (!cancelled) { setRecord(r); setError(null); } }).catch((e) => { if (!cancelled) setError(e?.message || 'Not found'); }).finally(() => { if (!cancelled) setLoading(false); });
    load();
    const unsub = pb().collection(collection).subscribe(id, (e) => {
      if (e.action === 'delete') setRecord(null);
      else if (expand) load();
      else setRecord(e.record as unknown as T);
    }).catch(() => null);
    return () => { cancelled = true; unsub.then((u) => u?.()).catch(() => {}); };
  }, [collection, id, expand]);
  return { record, loading, error };
}

/** Signed-in user (reactive to auth changes). */
export function useUser(): UserRecord | null {
  const [user, setUser] = useState<UserRecord | null>(null);
  useEffect(() => {
    setUser(currentUser());
    return pb().authStore.onChange(() => setUser(currentUser()));
  }, []);
  return user;
}

/** Firm directory (small): id → user. */
export function useDirectory() {
  const { items } = useLiveList<UserRecord>('users', { sort: 'name' });
  const byId = useCallback((id?: string) => items.find((u) => u.id === id), [items]);
  return { users: items, byId };
}

/** Ticks every `ms` — for relative timestamps and elapsed timers. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
