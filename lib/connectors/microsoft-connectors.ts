/**
 * Microsoft connector OAuth (Outlook Mail, Outlook Calendar,
 * OneDrive/SharePoint files, Teams messages) — mirrors lib/google-connectors.ts
 * exactly, against the Microsoft identity platform v2.0 endpoint + Graph API
 * instead of Google's. Separate from the "Continue with Microsoft" login
 * provider (see lib/pocketbase.ts loginWithMicrosoft) for the same reason as
 * Google: login only needs identity, connectors need Microsoft Graph scopes.
 *
 * Provider id space / signed state are shared with lib/google-connectors.ts
 * — see lib/connectors/shared.ts.
 */
import { getPocketBaseAdmin } from '@/lib/pocketbase-admin';
import { signState, type ConnectorProvider } from '@/lib/connectors/shared';

export type MicrosoftConnectorProvider =
  | 'outlook_mail'
  | 'outlook_calendar'
  | 'microsoft_files'
  | 'teams_messages';

// Read + write per provider, short of permanent delete / full account control.
const PROVIDER_SCOPES: Record<MicrosoftConnectorProvider, string[]> = {
  outlook_mail: ['openid', 'profile', 'email', 'offline_access', 'User.Read', 'Mail.ReadWrite', 'Mail.Send'],
  outlook_calendar: ['openid', 'profile', 'email', 'offline_access', 'User.Read', 'Calendars.ReadWrite'],
  microsoft_files: [
    'openid',
    'profile',
    'email',
    'offline_access',
    'User.Read',
    'Files.ReadWrite.All',
    'Sites.ReadWrite.All',
  ],
  teams_messages: [
    'openid',
    'profile',
    'email',
    'offline_access',
    'User.Read',
    'Chat.Read',
    'ChannelMessage.Read.All',
    'Team.ReadBasic.All',
  ],
};

const CLIENT_ID = process.env.MICROSOFT_CONNECTOR_CLIENT_ID || '';
const CLIENT_SECRET = process.env.MICROSOFT_CONNECTOR_CLIENT_SECRET || '';
// "common" accepts both personal Microsoft accounts and work/school (Azure AD)
// accounts — the broadest audience for a legal SaaS with varied client tenants.
// Slashes are stripped because the tenant is pasted between two path segments:
// copying it out of a portal URL with a leading "/" yields a double slash and a
// 404 from the token endpoint, which surfaces as an unexplained login failure.
const TENANT = (process.env.MICROSOFT_CONNECTOR_TENANT || 'common').replace(/^\/+|\/+$/g, '') || 'common';
const STATE_SECRET = process.env.CONNECTOR_STATE_SECRET || '';

const AUTH_URL = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`;
const TOKEN_URL = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`;
const GRAPH_ME_URL = 'https://graph.microsoft.com/v1.0/me';

function redirectUri(): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}/api/connectors/microsoft/callback`;
}

export function connectorsConfigured(): boolean {
  return Boolean(CLIENT_ID && CLIENT_SECRET && STATE_SECRET);
}

export function buildAuthorizeUrl(uid: string, provider: MicrosoftConnectorProvider, loginHint?: string): string {
  if (!connectorsConfigured()) throw new Error('Microsoft connectors are not configured');
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'code',
    response_mode: 'query',
    prompt: 'consent',
    scope: PROVIDER_SCOPES[provider].join(' '),
    state: signState(uid, provider),
  });
  // Pre-selects the account the user already signed into LISA with, so
  // Microsoft skips the account picker and goes straight to the permission grant.
  if (loginHint) params.set('login_hint', loginHint);
  return `${AUTH_URL}?${params.toString()}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  token_type: string;
};

export async function exchangeCodeForTokens(code: string): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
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
    throw new Error(`Microsoft token exchange failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

/**
 * Unlike Google, Microsoft REJECTS a refresh_token grant that omits `scope`
 * (AADSTS900144: "The request body must contain the following parameter:
 * 'scope'"), so we re-send exactly what was consented to. `offline_access` must
 * stay in the list or the response comes back without a new refresh_token —
 * Microsoft rotates it — and the connection dies at the next expiry.
 */
async function refreshAccessToken(
  refreshToken: string,
  provider: MicrosoftConnectorProvider,
): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: 'refresh_token',
      scope: PROVIDER_SCOPES[provider].join(' '),
    }),
  });
  if (!res.ok) {
    throw new Error(`Microsoft token refresh failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

export async function fetchMicrosoftAccountEmail(accessToken: string): Promise<string | null> {
  const res = await fetch(GRAPH_ME_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const info = (await res.json()) as { mail?: string; userPrincipalName?: string };
  return info.mail || info.userPrincipalName || null;
}

/**
 * Microsoft has no simple single-token REST revoke endpoint the way Google
 * does. Disconnecting here only removes our stored copy of the token; the
 * user can fully revoke LISA's access at https://myaccount.microsoft.com/consents
 * if they want to. Kept as an async no-op so the disconnect route's call
 * shape stays uniform across vendors.
 */
export async function revokeMicrosoftToken(_token: string): Promise<void> {
  // Intentionally no-op — see doc comment above.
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
 * Returns a valid access token for the user's connected Microsoft provider,
 * refreshing and persisting a new one first if the current token is
 * expired/near expiry. Graph API tools call this before acting on the user's
 * behalf. Returns null if the provider isn't connected or refresh fails.
 */
export async function getValidAccessToken(
  userId: string,
  provider: MicrosoftConnectorProvider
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
  provider: MicrosoftConnectorProvider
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
    const refreshed = await refreshAccessToken(record.refresh_token, provider);
    await admin.collection('connectors').update(record.id, {
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token || record.refresh_token,
      token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    });
    return { token: refreshed.access_token, record };
  } catch (err) {
    console.error('[microsoft-connectors] refresh failed:', err);
    return { token: null, error: (err as Error).message, record };
  }
}
