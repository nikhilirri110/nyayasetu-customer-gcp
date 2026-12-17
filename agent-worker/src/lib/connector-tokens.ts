/**
 * Worker-side access to the user's connected Google/Microsoft accounts.
 *
 * The app stores connector OAuth tokens in the PocketBase `connectors`
 * collection (written by the app's per-vendor OAuth callback routes under
 * app/api/connectors, via the PocketBase superuser client — the collection has
 * no client write rule). This module is the worker's read side: it loads a row, refreshes the
 * access token when it is expired or nearly so, persists the new one, and hands
 * the bare token to tools/connector-tools.ts.
 *
 * Two things force a superuser client rather than the run's per-user client:
 * `access_token`/`refresh_token` are `hidden: true` fields, so PocketBase strips
 * them from any non-superuser read, and the collection has no update rule.
 *
 * Deliberately duplicated from the app's lib/connectors/*.ts rather than
 * imported — agent-worker is a separate package with no path into the Next.js
 * tree (same reason capabilities.ts and limits.ts are duplicated). The refresh
 * request bodies must stay in sync with those files.
 */
import type PocketBase from 'pocketbase';
import { config } from '../config.js';
import { getAdmin } from '../pocketbase.js';
import { isGrantRevoked, markConnectorHealthy, markConnectorRevoked } from './connector-health.js';

export const CONNECTOR_PROVIDERS = [
  'gmail',
  'google_calendar',
  'google_meet',
  'google_drive',
  'google_sheets',
  'outlook_mail',
  'outlook_calendar',
] as const;
export type ConnectorProvider = (typeof CONNECTOR_PROVIDERS)[number];

export type ConnectorVendor = 'google' | 'microsoft';

export function vendorOf(provider: ConnectorProvider): ConnectorVendor {
  return provider === 'outlook_mail' || provider === 'outlook_calendar' ? 'microsoft' : 'google';
}

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
function microsoftTokenUrl(): string {
  return `https://login.microsoftonline.com/${config.microsoftConnectorTenant}/oauth2/v2.0/token`;
}

/** True when this vendor's client credentials are configured on the worker. */
export function vendorConfigured(vendor: ConnectorVendor): boolean {
  return vendor === 'google'
    ? Boolean(config.googleConnectorClientId && config.googleConnectorClientSecret)
    : Boolean(config.microsoftConnectorClientId && config.microsoftConnectorClientSecret);
}

interface ConnectorRecord {
  id: string;
  user: string;
  provider: ConnectorProvider;
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  scope: string;
  account_email: string;
  /** Set when the vendor reported the grant dead — see lib/connector-health.ts. */
  needs_reconnect?: boolean;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
  token_type?: string;
}

/** A connected provider as advertised to the agent (never includes the token). */
export interface ConnectedAccount {
  provider: ConnectorProvider;
  accountEmail: string;
}

/**
 * Which providers this user has connected AND the worker can actually refresh.
 * A row whose vendor is unconfigured here is filtered out: exposing a Gmail tool
 * we cannot mint a token for would just fail at call time.
 */
export async function listConnectedProviders(userId: string | undefined): Promise<ConnectedAccount[]> {
  if (!userId) return [];
  const admin = await getAdmin();
  if (!admin) return [];

  try {
    const rows = await admin.collection('connectors').getFullList<ConnectorRecord>({
      filter: `user = "${userId}"`,
      fields: 'provider,account_email',
    });
    return rows
      .filter((r) => (CONNECTOR_PROVIDERS as readonly string[]).includes(r.provider))
      .filter((r) => vendorConfigured(vendorOf(r.provider)))
      .map((r) => ({ provider: r.provider, accountEmail: r.account_email || '' }));
  } catch (err) {
    console.warn('[connectors] could not list connected providers:', (err as Error).message);
    return [];
  }
}

async function refreshGoogle(refreshToken: string): Promise<TokenResponse> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.googleConnectorClientId,
      client_secret: config.googleConnectorClientSecret,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed: ${res.status} ${await res.text()}`);
  return res.json() as Promise<TokenResponse>;
}

/**
 * Scopes re-requested on refresh. MUST mirror PROVIDER_SCOPES in the app's
 * lib/connectors/microsoft-connectors.ts, because those are what the user
 * actually consented to — asking for anything broader here gets the refresh
 * rejected as needing fresh consent.
 *
 * Unlike Google, Microsoft REJECTS a refresh_token grant that omits `scope`
 * (AADSTS900144: "The request body must contain the following parameter:
 * 'scope'"), so this is required, not decorative. `offline_access` must stay in
 * the list or the response comes back without a new refresh_token and the
 * connection dies at the next expiry.
 */
const MICROSOFT_REFRESH_SCOPES: Record<'outlook_mail' | 'outlook_calendar', string> = {
  outlook_mail: 'openid profile email offline_access User.Read Mail.ReadWrite Mail.Send',
  outlook_calendar: 'openid profile email offline_access User.Read Calendars.ReadWrite',
};

async function refreshMicrosoft(refreshToken: string, provider: ConnectorProvider): Promise<TokenResponse> {
  const scope = MICROSOFT_REFRESH_SCOPES[provider as 'outlook_mail' | 'outlook_calendar'];
  const res = await fetch(microsoftTokenUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.microsoftConnectorClientId,
      client_secret: config.microsoftConnectorClientSecret,
      grant_type: 'refresh_token',
      ...(scope ? { scope } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Microsoft token refresh failed: ${res.status} ${await res.text()}`);
  return res.json() as Promise<TokenResponse>;
}

/** Refresh five minutes before the stored expiry — a run can outlive a hair-thin margin. */
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

export function isExpiring(tokenExpiresAt: string, now = Date.now()): boolean {
  const expiresAt = Date.parse(tokenExpiresAt);
  return !Number.isFinite(expiresAt) || expiresAt - now < EXPIRY_MARGIN_MS;
}

/**
 * In-flight refreshes, keyed `<user>:<provider>`. A single agent turn can fire
 * several connector tools in parallel; without this they would each POST the
 * same refresh_token. Google tolerates that, but Microsoft rotates the refresh
 * token on every exchange, so concurrent refreshes race to persist different
 * rows and the loser's token is silently invalidated.
 */
const inFlight = new Map<string, Promise<string | null>>();

/**
 * A usable access token for `provider` on behalf of `userId`, refreshing and
 * persisting first when the stored one is expired or within the margin.
 * Returns null when the provider isn't connected, the vendor isn't configured,
 * or the refresh fails — callers surface that as a tool error, never a throw.
 */
export async function getValidAccessToken(
  userId: string | undefined,
  provider: ConnectorProvider,
): Promise<string | null> {
  if (!userId) return null;
  if (!vendorConfigured(vendorOf(provider))) return null;

  const key = `${userId}:${provider}`;
  const existing = inFlight.get(key);
  if (existing) return existing;

  const work = loadAndRefresh(userId, provider).finally(() => inFlight.delete(key));
  inFlight.set(key, work);
  return work;
}

async function loadAndRefresh(userId: string, provider: ConnectorProvider): Promise<string | null> {
  const admin = await getAdmin();
  if (!admin) {
    console.warn('[connectors] no PocketBase superuser client — cannot read connector tokens');
    return null;
  }

  let record: ConnectorRecord;
  try {
    record = await admin
      .collection('connectors')
      .getFirstListItem<ConnectorRecord>(`user = "${userId}" && provider = "${provider}"`);
  } catch {
    return null; // not connected
  }

  if (!isExpiring(record.token_expires_at)) return record.access_token || null;
  // Expired with no way to renew: hand back whatever we have and let the API
  // call fail with the vendor's own 401, which is a clearer signal than null.
  if (!record.refresh_token) return record.access_token || null;

  try {
    const refreshed =
      vendorOf(provider) === 'microsoft'
        ? await refreshMicrosoft(record.refresh_token, provider)
        : await refreshGoogle(record.refresh_token);

    await persistRefreshed(admin, record, refreshed);
    // A previously-revoked connector that refreshes again has been reconnected.
    await markConnectorHealthy(admin, record);
    return refreshed.access_token;
  } catch (err) {
    const message = (err as Error).message;
    console.error(`[connectors] refresh failed for ${provider}:`, message);
    // Only a revoked GRANT is the user's to fix. A 500 or a timeout is ours,
    // and telling them to redo the OAuth flow over it would be noise.
    if (isGrantRevoked(message)) {
      await markConnectorRevoked(admin, {
        connectorId: record.id,
        userId,
        provider,
        error: message,
      });
    }
    return null;
  }
}

async function persistRefreshed(
  admin: PocketBase,
  record: ConnectorRecord,
  refreshed: TokenResponse,
): Promise<void> {
  try {
    await admin.collection('connectors').update(record.id, {
      access_token: refreshed.access_token,
      // Google usually omits refresh_token on a refresh (keep the stored one);
      // Microsoft rotates it and MUST be persisted or the next refresh 400s.
      refresh_token: refreshed.refresh_token || record.refresh_token,
      token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    });
  } catch (err) {
    // The token itself is valid — only the write-back failed. Don't fail the
    // tool call over bookkeeping; the next run just refreshes again.
    console.warn('[connectors] could not persist refreshed token:', (err as Error).message);
  }
}
