/**
 * The bridge between browser auth and server-side PocketBase reads.
 *
 * The PocketBase JS SDK keeps auth in localStorage, which server components
 * cannot see. They read a `pb_auth` cookie instead — so the browser has to
 * mirror the auth store into that cookie on every change. Without it every
 * server-side read is anonymous, and any collection whose rules require auth
 * answers 404 for every record (PocketBase reports a rule miss as "not found").
 *
 * Deliberately free of `pocketbase` and `next/headers` imports so both the
 * client and server halves can use it, and so it stays unit-testable.
 */

/** Must match the SDK's default `exportToCookie` key. */
export const AUTH_COOKIE_NAME = 'pb_auth';

export type AuthCookiePayload = { token: string; record: any };

/** Anything with the two `pb.authStore` members we touch. */
type AuthStoreLike = {
  isValid: boolean;
  exportToCookie: (options: Record<string, unknown>, key: string) => string;
};

/**
 * Parse the cookie value written by `exportToCookie`. Tolerates the legacy
 * `model` key, since cookies written by older SDK versions outlive a deploy.
 * Returns null for anything without a usable token — a cookie we can't read is
 * the same as no cookie, and must never throw on a page render.
 */
export function parseAuthCookie(raw: string | undefined | null): AuthCookiePayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const token = typeof parsed.token === 'string' ? parsed.token : '';
    if (!token) return null;
    return { token, record: parsed.record ?? parsed.model ?? null };
  } catch {
    return null;
  }
}

/**
 * Mirror the auth store into the cookie (or expire it on sign-out).
 * `write` receives a `document.cookie`-style assignment string.
 */
export function syncAuthCookie(
  store: AuthStoreLike,
  { write, secure }: { write: (cookie: string) => void; secure: boolean },
): void {
  try {
    if (!store.isValid) {
      write(`${AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secure ? '; Secure' : ''}`);
      return;
    }
    write(
      store.exportToCookie(
        {
          // document.cookie cannot set httpOnly; leaving the SDK default on
          // means the browser silently discards the whole assignment.
          httpOnly: false,
          // Strict would withhold the cookie on cross-site navigation, so a
          // shared chat link opened from email would render as signed-out.
          sameSite: 'Lax',
          secure,
          path: '/',
        },
        AUTH_COOKIE_NAME,
      ),
    );
  } catch {
    // A cookie we failed to write degrades server reads to anonymous; it must
    // never take down sign-in itself.
  }
}
