/**
 * PocketBase client helpers for the worker.
 *
 * The worker acts on behalf of the user who created the run: the producer (the
 * Next.js app) stores the user's PocketBase token on the run record, and we load
 * it back here. This mirrors the existing per-request auth model in the app
 * (lib/assistant-utils.ts setupPocketBaseAuth). An optional admin token is used
 * as a fallback to read the run record itself if the user token has expired.
 */
import PocketBase from 'pocketbase';
import { config } from './config.js';

/** Decodes a PocketBase JWT payload to extract the user id (no signature check). */
function userIdFromToken(token: string): string | undefined {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return undefined;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
    return payload?.id || payload?.sub;
  } catch {
    return undefined;
  }
}

/** A client authenticated as the run's user (acts with their permissions). */
export function pbForUser(token: string): PocketBase {
  const pb = new PocketBase(config.pocketbaseUrl);
  const id = userIdFromToken(token);
  pb.authStore.save(token, id ? ({ id } as any) : null);
  return pb;
}

/** A client authenticated as admin via a STATIC token. Note: PocketBase superuser
 * tokens expire (~24h), so this will stop working on a long-lived worker — prefer
 * getAdmin() with email/password. Returns null when no token is configured. */
export function pbAdmin(): PocketBase | null {
  if (!config.pocketbaseAdminToken) return null;
  const pb = new PocketBase(config.pocketbaseUrl);
  pb.authStore.save(config.pocketbaseAdminToken, null);
  return pb;
}

function tokenExpiringSoon(token: string, withinSec = 3600): boolean {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
    return (p?.exp ?? 0) - Math.floor(Date.now() / 1000) < withinSec;
  } catch {
    return true;
  }
}

let cachedAdmin: PocketBase | null = null;
let adminAuthInFlight: Promise<void> | null = null;

/**
 * Admin (superuser) client for the worker's own bookkeeping writes. Authenticates
 * with email/password and CACHES the client, re-authenticating automatically when
 * the token is missing or within an hour of expiry — so it never silently dies
 * the way a static 24h token does. Falls back to the static-token client, then to
 * null when nothing is configured. Never throws.
 */
export async function getAdmin(): Promise<PocketBase | null> {
  const { pocketbaseAdminEmail: email, pocketbaseAdminPassword: password, pocketbaseUrl } = config;
  if (!email || !password) return pbAdmin();

  if (!cachedAdmin) cachedAdmin = new PocketBase(pocketbaseUrl);
  const fresh = cachedAdmin.authStore.isValid && !tokenExpiringSoon(cachedAdmin.authStore.token);
  if (fresh) return cachedAdmin;

  // De-dupe concurrent re-auths (many runs can hit this at once).
  if (!adminAuthInFlight) {
    adminAuthInFlight = cachedAdmin
      .collection('_superusers')
      .authWithPassword(email, password)
      .then(() => undefined)
      .catch((err) => {
        console.warn('[pbAdmin] superuser auth failed:', (err as Error).message);
        cachedAdmin?.authStore.clear();
      })
      .finally(() => {
        adminAuthInFlight = null;
      });
  }
  await adminAuthInFlight;
  // If auth failed, fall back to a static token if one exists; else null.
  return cachedAdmin.authStore.isValid ? cachedAdmin : pbAdmin();
}

export { userIdFromToken };
