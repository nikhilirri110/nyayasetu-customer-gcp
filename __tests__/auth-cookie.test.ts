import { describe, it, expect, vi } from 'vitest';
import { AUTH_COOKIE_NAME, parseAuthCookie, syncAuthCookie } from '@/lib/auth-cookie';

/**
 * Server components read PocketBase through the `pb_auth` cookie. Before this,
 * nothing ever wrote that cookie — auth lived only in localStorage — so every
 * server-side read ran anonymously and any collection whose rules require auth
 * answered 404 for every record. Symptom: reopening an existing chat showed
 * "chat not found" for chats that were perfectly intact.
 */

describe('parseAuthCookie', () => {
  it('reads the token and record the SDK writes', () => {
    const raw = JSON.stringify({ token: 'jwt.abc.def', record: { id: 'u1', email: 'a@b.c' } });
    expect(parseAuthCookie(raw)).toEqual({ token: 'jwt.abc.def', record: { id: 'u1', email: 'a@b.c' } });
  });

  // Older SDK versions (and our own previous inline parser) used `model`.
  it('accepts the legacy `model` key so cookies written before this still work', () => {
    const raw = JSON.stringify({ token: 'jwt.abc.def', model: { id: 'u1' } });
    expect(parseAuthCookie(raw)).toEqual({ token: 'jwt.abc.def', record: { id: 'u1' } });
  });

  it('returns a null record when only a token is present', () => {
    expect(parseAuthCookie(JSON.stringify({ token: 't' }))).toEqual({ token: 't', record: null });
  });

  it('returns null for a cookie with no usable token', () => {
    expect(parseAuthCookie(JSON.stringify({ token: '' }))).toBeNull();
    expect(parseAuthCookie(JSON.stringify({ record: { id: 'u1' } }))).toBeNull();
  });

  it('returns null rather than throwing on malformed or missing values', () => {
    expect(parseAuthCookie('not json')).toBeNull();
    expect(parseAuthCookie('')).toBeNull();
    expect(parseAuthCookie(undefined)).toBeNull();
    expect(parseAuthCookie('[1,2,3]')).toBeNull();
    expect(parseAuthCookie('"a string"')).toBeNull();
  });
});

describe('syncAuthCookie', () => {
  /** Stands in for pb.authStore. */
  function fakeStore(isValid: boolean) {
    return {
      isValid,
      exportToCookie: vi.fn(
        (opts: any, key: string) => `${key}=${isValid ? 'value' : ''}; Path=${opts.path}; SameSite=${opts.sameSite}`,
      ),
    };
  }

  it('writes the cookie under the exact name the server reads', () => {
    const store = fakeStore(true);
    const jar: string[] = [];
    syncAuthCookie(store as any, { write: (c) => jar.push(c), secure: true });

    expect(store.exportToCookie).toHaveBeenCalledOnce();
    expect(store.exportToCookie.mock.calls[0][1]).toBe(AUTH_COOKIE_NAME);
    expect(jar[0]).toContain(`${AUTH_COOKIE_NAME}=`);
  });

  // httpOnly cookies cannot be set from document.cookie — leaving the SDK
  // default on would silently write nothing at all.
  it('turns off httpOnly, since the browser writes this cookie itself', () => {
    const store = fakeStore(true);
    syncAuthCookie(store as any, { write: () => {}, secure: true });
    expect(store.exportToCookie.mock.calls[0][0].httpOnly).toBe(false);
  });

  // SameSite=Strict withholds the cookie on cross-site navigation, so a shared
  // chat link opened from email would render server-side as signed-out.
  it('uses SameSite=Lax so shared links arrive authenticated', () => {
    const store = fakeStore(true);
    syncAuthCookie(store as any, { write: () => {}, secure: true });
    expect(store.exportToCookie.mock.calls[0][0].sameSite).toBe('Lax');
  });

  it('drops Secure on plain http so the cookie is still stored in local dev', () => {
    const store = fakeStore(true);
    syncAuthCookie(store as any, { write: () => {}, secure: false });
    expect(store.exportToCookie.mock.calls[0][0].secure).toBe(false);
  });

  it('expires the cookie on sign-out instead of leaving a stale token behind', () => {
    const store = fakeStore(false);
    const jar: string[] = [];
    syncAuthCookie(store as any, { write: (c) => jar.push(c), secure: true });

    expect(store.exportToCookie).not.toHaveBeenCalled();
    expect(jar[0]).toContain(`${AUTH_COOKIE_NAME}=`);
    expect(jar[0]).toContain('Max-Age=0');
  });

  it('never throws — a cookie failure must not break sign-in', () => {
    const store = { isValid: true, exportToCookie: () => { throw new Error('quota'); } };
    expect(() => syncAuthCookie(store as any, { write: () => {}, secure: true })).not.toThrow();
  });
});
