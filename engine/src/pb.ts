import PocketBase from 'pocketbase';
import { config, assertLocal } from './config.js';

let client: PocketBase | null = null;
let expiry = 0;
let checked = 0;

/**
 * Superuser client (the engine is a trusted service identity).
 * PocketBase re-saves the superuser when it starts, which ends every session.
 * A dead session is not an error: lookups answer 404 and lists come back
 * empty, so Nyaya Setu found no documents on any matter until the engine restarted
 * (12 Oct). At most once a minute the session is refreshed; if that fails,
 * the engine signs in again.
 */
export async function db(): Promise<PocketBase> {
  assertLocal();
  if (client && Date.now() < expiry) {
    if (Date.now() - checked < 60_000) return client;
    checked = Date.now();
    try { await client.collection('_superusers').authRefresh(); return client; } catch { client = null; }
  }
  const c = new PocketBase(config.pbUrl);
  c.autoCancellation(false);
  await c.collection('_superusers').authWithPassword(config.pbAdminEmail, config.pbAdminPassword);
  client = c;
  expiry = Date.now() + 45 * 60 * 1000;
  checked = Date.now();
  return c;
}

export function f(pb: PocketBase, expr: string, params: Record<string, unknown>) {
  return pb.filter(expr, params);
}

export async function getAll<T>(collection: string, filter: string, sort = 'created', extra: Record<string, unknown> = {}): Promise<T[]> {
  const pb = await db();
  return pb.collection(collection).getFullList<T>({ filter, sort, ...extra });
}

export async function firstOrNull<T>(collection: string, filter: string, sort = '-created'): Promise<T | null> {
  const pb = await db();
  const res = await pb.collection(collection).getList<T>(1, 1, { filter, sort });
  return res.items[0] ?? null;
}
