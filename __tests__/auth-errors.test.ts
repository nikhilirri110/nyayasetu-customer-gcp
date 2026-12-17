import { describe, it, expect } from 'vitest';
import { isAuthRejection } from '@/lib/auth-errors';

/**
 * Rapid page reloads abort the in-flight `users/auth-refresh` request. The old
 * code treated ANY rejection from that call as "token expired" and wiped the
 * auth store, so ~10 consecutive refreshes reliably logged the user out.
 * Only a definitive 401 from PocketBase means the session is actually dead.
 */
describe('isAuthRejection', () => {
  it('treats a 401 as a dead session', () => {
    expect(isAuthRejection({ status: 401 })).toBe(true);
  });

  it('does NOT treat a request aborted by navigation as a dead session', () => {
    expect(isAuthRejection({ status: 0, isAbort: true, name: 'ClientResponseError' })).toBe(false);
  });

  it('does NOT treat a DOM AbortError as a dead session', () => {
    const err = new Error('The user aborted a request.');
    err.name = 'AbortError';
    expect(isAuthRejection(err)).toBe(false);
  });

  it('does NOT treat an offline / failed fetch as a dead session', () => {
    expect(isAuthRejection(new TypeError('Failed to fetch'))).toBe(false);
    expect(isAuthRejection({ status: 0 })).toBe(false);
  });

  it('does NOT treat rate limiting or server errors as a dead session', () => {
    expect(isAuthRejection({ status: 429 })).toBe(false);
    expect(isAuthRejection({ status: 500 })).toBe(false);
    expect(isAuthRejection({ status: 502 })).toBe(false);
  });

  it('does NOT treat a 403 as a dead session', () => {
    // PocketBase uses 403 for "this record is not yours", not "you are signed
    // out" — clearing auth there logged users out of the whole app whenever a
    // single collection rule denied one request.
    expect(isAuthRejection({ status: 403 })).toBe(false);
  });

  it('handles nested response status and null input', () => {
    expect(isAuthRejection({ response: { status: 401 } })).toBe(true);
    expect(isAuthRejection(null)).toBe(false);
    expect(isAuthRejection(undefined)).toBe(false);
  });
});
