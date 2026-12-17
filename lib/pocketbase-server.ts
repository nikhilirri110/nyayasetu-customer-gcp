import PocketBase from 'pocketbase';
import { cookies } from 'next/headers';
import { pocketbaseUrl } from '@/lib/assistant-utils';
import { AUTH_COOKIE_NAME, parseAuthCookie } from '@/lib/auth-cookie';

/**
 * A PocketBase client for server components, authenticated as the signed-in
 * user via the `pb_auth` cookie the browser mirrors (see lib/auth-cookie.ts).
 *
 * Falls back to an anonymous client when the cookie is missing or unreadable —
 * callers must treat a failed read as "can't see it" rather than "deleted",
 * because PocketBase answers 404 for records its view rules reject.
 */
export async function serverPocketBase(): Promise<PocketBase> {
  const pb = new PocketBase(pocketbaseUrl);
  try {
    const cookieStore = await cookies();
    const auth = parseAuthCookie(cookieStore.get(AUTH_COOKIE_NAME)?.value);
    if (auth) pb.authStore.save(auth.token, auth.record);
  } catch {
    // No cookie, or an unreadable one: continue unauthenticated.
  }
  return pb;
}
