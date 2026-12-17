// A lawyer's mailbox and calendar connection, from the engine's side: open the
// sealed tokens, refresh the access token when it is close to expiry (and seal
// the new one), and mark the connection "needs reconnect" when the vendor has
// revoked it. The app does the first sign-in (lib/os/connectors/oauth.ts);
// every vendor API call after that happens here.
import { db } from '../pb.js';
import { open, seal } from './secret-box.js';
import { appUrl, htmlFrom, sendMail } from './notify.js';

export type Vendor = 'google' | 'microsoft';
export interface Tokens { access_token: string; refresh_token: string; expires_at: number; scope: string }
export interface Connector {
  id: string; firm: string; user: string; vendor: Vendor; account_email: string; features: string[]; status: string;
  secret: string; mail_cursor: string; mail_since: string; last_mail_sync: string; next_mail_sync: string;
  last_cal_sync: string; next_cal_sync: string; lease_until: string; settings: any;
}

export class ReconnectNeeded extends Error {}
/** A problem on our side (expired app secret, wrong CONNECTOR_ENC_KEY): every connection fails, and reconnecting does not help. */
export class ConnectorConfigError extends Error {}

/** Token endpoint answer -> what it means. Only a revoked grant needs the lawyer; a bad client is ours to fix. */
export function classifyTokenError(status: number, error: string): 'reconnect' | 'config' | 'transient' {
  if (['invalid_grant', 'interaction_required', 'consent_required'].includes(error)) return 'reconnect';
  if (['invalid_client', 'unauthorized_client', 'invalid_request', 'unsupported_grant_type'].includes(error)) return 'config';
  return 'transient';
}

const env = (k: string) => (process.env[k] || '').trim();
export const secretContext = (user: string, vendor: Vendor) => `connector:${user}:${vendor}`;
const msTenant = () => (env('MICROSOFT_CONNECTOR_TENANT') || 'common').replace(/^\/+|\/+$/g, '') || 'common';

export const connectorsConfigured = () => !!env('CONNECTOR_ENC_KEY');

async function refresh(c: Connector, t: Tokens): Promise<Tokens> {
  const google = c.vendor === 'google';
  const res = await fetch(google ? 'https://oauth2.googleapis.com/token' : `https://login.microsoftonline.com/${msTenant()}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token', refresh_token: t.refresh_token,
      client_id: env(google ? 'GOOGLE_CONNECTOR_CLIENT_ID' : 'MICROSOFT_CONNECTOR_CLIENT_ID'),
      client_secret: env(google ? 'GOOGLE_CONNECTOR_CLIENT_SECRET' : 'MICROSOFT_CONNECTOR_CLIENT_SECRET'),
      // Microsoft wants the scopes again, and rotates the refresh token.
      ...(google ? {} : { scope: t.scope || 'offline_access' }),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) {
    // invalid_grant: revoked, password changed, or consent removed. The lawyer must connect again.
    const kind = classifyTokenError(res.status, String(j.error || ''));
    if (kind === 'reconnect') throw new ReconnectNeeded(`${google ? 'Google' : 'Microsoft'} ended this connection (${j.error}). Connect again in Settings.`);
    if (kind === 'config') {
      console.error(`[connector] ${google ? 'Google' : 'Microsoft'} rejected the app credentials (${j.error}): check the connector client id and secret. Connections left as they are.`);
      throw new ConnectorConfigError(`Token refresh failed (${j.error}): the app's ${google ? 'Google' : 'Microsoft'} credentials need attention`);
    }
    throw new Error(`Token refresh failed (${j.error || res.status})`);
  }
  return { access_token: j.access_token, refresh_token: j.refresh_token || t.refresh_token, expires_at: Date.now() + Number(j.expires_in || 3600) * 1000, scope: j.scope || t.scope };
}

const inflight = new Map<string, Promise<string>>();

/** A valid access token for this connection (refreshed and re-sealed when needed). */
export async function accessToken(c: Connector): Promise<string> {
  const ctx = secretContext(c.user, c.vendor);
  let t: Tokens;
  try { t = open<Tokens>(c.secret, ctx); } catch {
    // Usually CONNECTOR_ENC_KEY changed, which breaks every connection at once: an alert for us, not a reconnect for the lawyer.
    console.error(`[connector] ${c.id}: sealed tokens could not be opened; check CONNECTOR_ENC_KEY`);
    throw new ConnectorConfigError('The saved sign-in could not be read on the server');
  }
  if (t.expires_at - Date.now() > 5 * 60_000) return t.access_token;
  const running = inflight.get(c.id);
  if (running) return running;
  const p = (async () => {
    try {
      const next = await refresh(c, t);
      const sealed = seal(next, ctx);
      await (await db()).collection('connectors').update(c.id, { secret: sealed });
      c.secret = sealed;
      return next.access_token;
    } catch (err: any) {
      if (err instanceof ReconnectNeeded) await markReconnect(c, err.message);
      throw err;
    } finally { inflight.delete(c.id); }
  })();
  inflight.set(c.id, p);
  return p;
}

export async function markReconnect(c: Pick<Connector, 'id' | 'firm' | 'user'> & Partial<Pick<Connector, 'vendor' | 'account_email'>>, message: string) {
  const pb = await db();
  const before = await pb.collection('connectors').getOne<any>(c.id, { fields: 'status,vendor,account_email' }).catch(() => null);
  await pb.collection('connectors').update(c.id, { status: 'needs_reconnect', last_error: message.slice(0, 900) }).catch(() => {});
  await pb.collection('connector_events').create({ firm: c.firm, user: c.user, connector: c.id, kind: 'token_refresh', ok: false, detail: { error: message.slice(0, 300) } }).catch(() => {});
  // Tell the lawyer once, when the connection changes into needs_reconnect.
  if (before && before.status !== 'needs_reconnect') await notifyReconnect({ ...c, vendor: c.vendor || before.vendor, account_email: c.account_email || before.account_email }).catch((e) => console.warn('[connector] reconnect notice failed:', String(e?.message || e).slice(0, 160)));
}

/** An open task in the app (Today and the daily brief) and one email, asking the lawyer to connect again. */
export async function notifyReconnect(c: Pick<Connector, 'id' | 'firm' | 'user'> & Partial<Pick<Connector, 'vendor' | 'account_email'>>) {
  const pb = await db();
  const name = c.vendor === 'microsoft' ? 'Microsoft 365' : 'Google';
  const title = `Reconnect your ${name} account${c.account_email ? ` (${c.account_email})` : ''}`.slice(0, 490);
  const href = `${appUrl()}/settings`;
  const detail = `${name} ended Nyaya Setu's access, so new email and calendar events are not being read. Open Settings, Mail and calendar, and connect again.`;
  const existing = await pb.collection('tasks').getList(1, 1, { filter: pb.filter('assignee = {:u} && origin_id = {:c} && status = "open"', { u: c.user, c: c.id }), fields: 'id' }).catch(() => null);
  if (!existing?.items.length) await pb.collection('tasks').create({ firm: c.firm, assignee: c.user, title, detail: `${detail}\n${href}`, status: 'open', priority: 'high', due: new Date().toISOString(), origin_id: c.id });
  const user = await pb.collection('users').getOne<any>(c.user, { fields: 'id,name,email,disabled' }).catch(() => null);
  if (user?.email && !user.disabled) await sendMail({ address: user.email, name: user.name }, title, `${detail}\n\n${href}`, htmlFrom(title, [{ text: detail }, { text: 'Open Settings', href }], 'Sent by Nyaya Setu because a mail or calendar connection stopped working.'));
}

export async function loadConnector(id: string): Promise<Connector> {
  return (await db()).collection('connectors').getOne<Connector>(id);
}

/** A connection of this lawyer's that has the feature, active. */
export async function connectorFor(user: string, feature: 'mail' | 'calendar' | 'calendar_write' | 'drive'): Promise<Connector | null> {
  const pb = await db();
  const rows = await pb.collection('connectors').getFullList<Connector>({ filter: pb.filter('user = {:u} && status = "active"', { u: user }) });
  return rows.find((c) => (c.features || []).includes(feature)) || null;
}

/** fetch() against a vendor API with the connection's token; one retry after a 401 with a fresh token. */
export async function vendorFetch(c: Connector, url: string, init: RequestInit = {}, retried = false): Promise<Response> {
  const token = await accessToken(c);
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers, signal: init.signal || AbortSignal.timeout(30_000) });
  if (res.status === 401 && !retried) {
    const t = open<Tokens>(c.secret, secretContext(c.user, c.vendor));
    c.secret = seal({ ...t, expires_at: 0 }, secretContext(c.user, c.vendor));
    return vendorFetch(c, url, init, true);
  }
  return res;
}

export class VendorError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Rate limited by the vendor (Gmail per-user quota, Graph throttling): wait and try again. */
export const isRateLimit = (status: number, msg: string) => status === 429 || (status === 403 && /quota|rate.?limit|userRateLimitExceeded/i.test(msg));

export async function vendorJson<T = any>(c: Connector, url: string, init: RequestInit = {}, attempt = 1): Promise<T> {
  const res = await vendorFetch(c, url, init);
  if (!res.ok) {
    if ((res.status === 429 || res.status === 403) && attempt <= 4) {
      const body = await res.clone().text().catch(() => '');
      if (isRateLimit(res.status, body)) {
        const wait = Number(res.headers.get('retry-after')) * 1000 || 1500 * 2 ** (attempt - 1);
        await new Promise((r) => setTimeout(r, Math.min(wait, 20_000)));
        return vendorJson<T>(c, url, init, attempt + 1);
      }
    }
    let msg = res.statusText || 'request failed';
    // The vendor's error message only: provider bodies stay out of logs.
    try { const j: any = await res.json(); msg = j?.error?.message || j?.error_description || (typeof j?.error === 'string' ? j.error : msg); } catch { /* not json */ }
    throw new VendorError(res.status, `${c.vendor === 'google' ? 'Google' : 'Microsoft'} ${res.status}: ${String(msg).slice(0, 200)}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}
