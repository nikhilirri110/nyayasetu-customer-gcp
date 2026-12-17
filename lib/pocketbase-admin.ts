/**
 * PocketBase superuser client for privileged server-side writes.
 *
 * The `connectors` collection stores Google OAuth tokens and is locked down so
 * that no user-authenticated client can create/update/delete rows directly
 * (only read their own, with the token fields hidden). Writing a row is only
 * possible through this superuser client, used exclusively by the
 * /api/connectors/* server routes. The `global` capabilities record is
 * similarly written only through this client from /api/capabilities.
 *
 * Prefers the re-authenticating email/password client already used by
 * agent-worker (agent-worker/src/pocketbase.ts getAdmin), since PocketBase
 * superuser tokens eventually expire and this app is long-lived. Falls back to
 * a static POCKETBASE_ADMIN_TOKEN (same var name/value agent-worker already
 * uses against the same PocketBase instance) when no email/password is set —
 * that token needs manual rotation once it expires.
 */
import PocketBase from 'pocketbase';
import { pocketbaseUrl } from '@/lib/assistant-utils';

const ADMIN_EMAIL = process.env.POCKETBASE_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.POCKETBASE_ADMIN_PASSWORD || '';
const ADMIN_TOKEN = process.env.POCKETBASE_ADMIN_TOKEN || '';

let cachedAdmin: PocketBase | null = null;
let authInFlight: Promise<void> | null = null;

function tokenExpiringSoon(token: string, withinSec = 3600): boolean {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
    return (payload?.exp ?? 0) - Math.floor(Date.now() / 1000) < withinSec;
  } catch {
    return true;
  }
}

function staticTokenAdmin(): PocketBase | null {
  if (!ADMIN_TOKEN || tokenExpiringSoon(ADMIN_TOKEN)) return null;
  const pb = new PocketBase(pocketbaseUrl);
  pb.authStore.save(ADMIN_TOKEN, null);
  return pb;
}

/** Returns an authenticated superuser PocketBase client, or null if not configured/failed. */
export async function getPocketBaseAdmin(): Promise<PocketBase | null> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return staticTokenAdmin();

  if (!cachedAdmin) cachedAdmin = new PocketBase(pocketbaseUrl);
  if (cachedAdmin.authStore.isValid && !tokenExpiringSoon(cachedAdmin.authStore.token)) {
    return cachedAdmin;
  }

  if (!authInFlight) {
    authInFlight = cachedAdmin
      .collection('_superusers')
      .authWithPassword(ADMIN_EMAIL, ADMIN_PASSWORD)
      .then(() => undefined)
      .catch((err) => {
        console.error('[pocketbase-admin] superuser auth failed:', (err as Error).message);
        cachedAdmin?.authStore.clear();
      })
      .finally(() => {
        authInFlight = null;
      });
  }
  await authInFlight;
  return cachedAdmin.authStore.isValid ? cachedAdmin : staticTokenAdmin();
}
