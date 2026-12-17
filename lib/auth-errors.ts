/**
 * Deciding when a failed request actually means "the session is dead".
 *
 * Getting this wrong is expensive: clearing `pb.authStore` signs the user out
 * of the whole app. The old rule — "any rejection from users/auth-refresh means
 * the token expired" — logged people out whenever a refresh was aborted by a
 * page reload (reload ~10 times quickly and you land on /login), whenever the
 * network blipped, and whenever one collection rule returned 403.
 *
 * PocketBase distinguishes these clearly:
 *   401 → missing / invalid / expired auth token   → the session IS dead
 *   403 → authenticated, but not allowed this record → session is fine
 *   0   → request aborted (navigation) or network failure → session is fine
 *   429/5xx → server-side, transient                → session is fine
 */

/** Pull a numeric HTTP status off a PocketBase or fetch error, if it has one. */
function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const err = error as { status?: unknown; response?: { status?: unknown } };
  if (typeof err.status === 'number') return err.status;
  if (typeof err.response?.status === 'number') return err.response.status;
  return undefined;
}

/** True when the request never reached the server (navigation abort, offline). */
export function isTransportFailure(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof TypeError) return true; // fetch() rejects with TypeError when offline
  if (typeof error !== 'object') return false;
  const err = error as { isAbort?: unknown; name?: unknown };
  if (err.isAbort === true) return true;
  if (err.name === 'AbortError') return true;
  return statusOf(error) === 0;
}

/**
 * True only when the server told us, unambiguously, that we are not
 * authenticated. Everything else keeps the session — a stale token that really
 * is dead will surface as a 401 on the next request anyway.
 */
export function isAuthRejection(error: unknown): boolean {
  if (!error) return false;
  if (isTransportFailure(error)) return false;
  return statusOf(error) === 401;
}
