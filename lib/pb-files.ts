import PocketBase from 'pocketbase'
import { pb } from './pocketbase'

/**
 * Vault files live in the `documents` collection with the file field marked
 * `protected`, so a bare /api/files/... URL is rejected — a caller has to
 * present a PocketBase file token, which PB then evaluates against the
 * collection's viewRule (case membership).
 *
 * Those tokens last 180 seconds (the collection's fileToken.duration). That is
 * far shorter than the lifetime of a URL sitting in component state or returned
 * in a JSON response, which is why nothing here bakes a token into a stored
 * URL. Instead the URL stays stable and plain, and the token is attached at the
 * moment bytes are actually requested — see `withFileToken`.
 */
const TOKEN_LIFETIME_MS = 180_000
// Hand back a token only while it has comfortably more life than a slow
// download needs; otherwise it can lapse mid-transfer on a large file.
const REFRESH_MARGIN_MS = 45_000

let cached: { token: string; expiresAt: number } | null = null
let inFlight: Promise<string> | null = null

async function mintToken(client: PocketBase): Promise<string> {
  const now = Date.now()
  if (cached && cached.expiresAt > now) return cached.token
  // Collapse concurrent callers onto a single request. A vault page that opens
  // several files at once would otherwise mint one token per file.
  if (!inFlight) {
    inFlight = client.files
      .getToken()
      .then((token) => {
        cached = { token, expiresAt: Date.now() + TOKEN_LIFETIME_MS - REFRESH_MARGIN_MS }
        return token
      })
      .finally(() => {
        inFlight = null
      })
  }
  return inFlight
}

/**
 * Attach a file token to a PocketBase /api/files URL, immediately before
 * fetching it.
 *
 * @param client  Defaults to the browser's shared, authenticated client. Server
 *                routes must pass their own per-request client — the singleton
 *                carries no auth there, and a token minted from it would be
 *                anonymous.
 */
export async function withFileToken(
  url: string,
  client: PocketBase = pb
): Promise<string> {
  if (!url || !url.includes('/api/files/')) return url
  if (/[?&]token=/.test(url)) return url
  if (!client.authStore.isValid) return url
  try {
    const token = await mintToken(client)
    if (!token) return url
    return `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
  } catch {
    // Leave the URL alone and let the caller's fetch surface the real failure,
    // rather than masking a PB outage as a malformed-URL error.
    return url
  }
}

/** Drop the cached token — call on sign-out so it can't outlive the session. */
export function clearFileTokenCache(): void {
  cached = null
  inFlight = null
}
