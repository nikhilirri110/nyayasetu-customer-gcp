/**
 * Google connector OAuth (Gmail, Google Calendar) — incremental, per-provider
 * consent that is SEPARATE from the "Continue with Google" login flow in
 * lib/pocketbase.ts. Login uses PocketBase's built-in OAuth2 provider (fixed
 * scopes configured in the PB admin). Connectors need Gmail/Calendar API
 * scopes, so they run their own client_id/secret + token exchange and persist
 * tokens server-side (see lib/pocketbase-admin.ts) instead of the browser.
 *
 * Provider id space / signed state are shared with lib/microsoft-connectors.ts
 * — see lib/connectors/shared.ts.
 */
import { getPocketBaseAdmin } from '@/lib/pocketbase-admin';
import { signState, type ConnectorProvider } from '@/lib/connectors/shared';

export {
  CONNECTOR_PROVIDERS,
  isConnectorProvider,
  vendorOf,
  type ConnectorProvider,
  type ConnectorVendor,
} from '@/lib/connectors/shared';

type GoogleConnectorProvider = 'gmail' | 'google_calendar' | 'google_meet' | 'google_drive' | 'google_sheets';

// Read + write per provider, short of permanent delete / full account control.
const PROVIDER_SCOPES: Record<GoogleConnectorProvider, string[]> = {
  gmail: [
    'https://www.googleapis.com/auth/gmail.modify',
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
  google_calendar: [
    'https://www.googleapis.com/auth/calendar',
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
  // The standalone Meet API only manages spaces/recordings/transcripts that
  // LISA itself creates — there's no broader "list all my meetings" scope.
  // Meet links attached to Calendar events are already covered by the
  // google_calendar connector above (Calendar API conferenceData).
  google_meet: [
    'https://www.googleapis.com/auth/meetings.space.created',
    'https://www.googleapis.com/auth/meetings.space.readonly',
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
  google_drive: [
    'https://www.googleapis.com/auth/drive',
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
  google_sheets: [
    'https://www.googleapis.com/auth/spreadsheets',
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
};

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

const CLIENT_ID = process.env.GOOGLE_CONNECTOR_CLIENT_ID || '';
const CLIENT_SECRET = process.env.GOOGLE_CONNECTOR_CLIENT_SECRET || '';
const STATE_SECRET = process.env.CONNECTOR_STATE_SECRET || '';

function redirectUri(): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}/api/connectors/google/callback`;
}

export function connectorsConfigured(): boolean {
  return Boolean(CLIENT_ID && CLIENT_SECRET && STATE_SECRET);
}

export function buildAuthorizeUrl(uid: string, provider: GoogleConnectorProvider, loginHint?: string): string {
  if (!connectorsConfigured()) throw new Error('Google connectors are not configured');
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: PROVIDER_SCOPES[provider].join(' '),
    state: signState(uid, provider),
  });
  // Pre-selects the account the user already signed into LISA with, so Google
  // skips the account-chooser screen and goes straight to the permission grant.
  if (loginHint) params.set('login_hint', loginHint);
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  token_type: string;
};

export async function exchangeCodeForTokens(code: string): Promise<TokenResponse> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) {
    throw new Error(`Google token exchange failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    throw new Error(`Google token refresh failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

export async function fetchGoogleAccountEmail(accessToken: string): Promise<string | null> {
  const res = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const info = (await res.json()) as { email?: string };
  return info.email || null;
}

/** Best-effort revoke at Google; a failure here should never block local disconnect. */
export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    await fetch(GOOGLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    });
  } catch (err) {
    console.warn('[google-connectors] revoke failed (continuing with local disconnect):', err);
  }
}

type ConnectorRecord = {
  id: string;
  user: string;
  provider: ConnectorProvider;
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  scope: string;
  account_email: string;
};

/**
 * Returns a valid access token for the user's connected Gmail/Calendar
 * provider, refreshing and persisting a new one first if the current token is
 * expired/near expiry. For future features that call the Gmail/Calendar APIs
 * on the user's behalf. Returns null if the provider isn't connected or
 * refresh fails.
 */
export async function getValidAccessToken(
  userId: string,
  provider: GoogleConnectorProvider
): Promise<string | null> {
  return (await resolveAccessToken(userId, provider)).token;
}

/**
 * The same work as getValidAccessToken, but reporting WHY it failed.
 *
 * The health check needs the vendor's error text to tell a revoked grant
 * (`invalid_grant` — the user must reconnect) apart from a transient outage
 * (which they must not be nagged about). getValidAccessToken deliberately
 * keeps returning a bare token so its many callers stay unchanged.
 */
export async function resolveAccessToken(
  userId: string,
  provider: GoogleConnectorProvider
): Promise<{ token: string | null; error?: string; record?: ConnectorRecord }> {
  const admin = await getPocketBaseAdmin();
  if (!admin) return { token: null, error: 'PocketBase superuser client unavailable' };

  let record: ConnectorRecord;
  try {
    record = await admin
      .collection('connectors')
      .getFirstListItem<ConnectorRecord>(`user = "${userId}" && provider = "${provider}"`);
  } catch {
    return { token: null }; // not connected — nothing to report
  }

  const expiresAt = Date.parse(record.token_expires_at);
  const expiringSoon = !Number.isFinite(expiresAt) || expiresAt - Date.now() < 5 * 60 * 1000;
  if (!expiringSoon) return { token: record.access_token, record };

  if (!record.refresh_token) return { token: record.access_token || null, record };

  try {
    const refreshed = await refreshAccessToken(record.refresh_token);
    await admin.collection('connectors').update(record.id, {
      access_token: refreshed.access_token,
      token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    });
    return { token: refreshed.access_token, record };
  } catch (err) {
    console.error('[google-connectors] refresh failed:', err);
    return { token: null, error: (err as Error).message, record };
  }
}
