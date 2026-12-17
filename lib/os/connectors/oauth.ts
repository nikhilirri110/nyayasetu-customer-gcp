// (server-only) A lawyer connects their own Google or Microsoft mailbox and
// calendar, the way Claude and ChatGPT connectors work: Nyaya Setu owns one
// OAuth app per vendor (the ones the v4 connectors used, so the registered
// callback paths /api/connectors/{google,microsoft}/callback stay valid), the
// lawyer consents in the vendor's window and can disconnect at any time.
//
// Least privilege: mail is read plus drafts (never send), calendar is read
// only unless the lawyer turns on "add to my calendar".
//
// The OAuth `state` is signed (CONNECTOR_STATE_SECRET) and carries who asked,
// what for and the site address the flow started on, so the callback needs no
// cookie and uses the same redirect address. PKCE: the code verifier is derived
// from the state's nonce, so nothing has to be stored between the two requests.
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export type Vendor = 'google' | 'microsoft';
export type Feature = 'mail' | 'calendar' | 'calendar_write' | 'drive';
export const FEATURES: Feature[] = ['mail', 'calendar', 'calendar_write', 'drive'];

const env = (k: string) => (process.env[k] || '').trim();

const GOOGLE = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
  userinfo: 'https://openidconnect.googleapis.com/v1/userinfo',
};
const msTenant = () => (env('MICROSOFT_CONNECTOR_TENANT') || 'common').replace(/^\/+|\/+$/g, '') || 'common';
const MS = {
  auth: () => `https://login.microsoftonline.com/${msTenant()}/oauth2/v2.0/authorize`,
  token: () => `https://login.microsoftonline.com/${msTenant()}/oauth2/v2.0/token`,
  me: 'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName',
};

/** Exact scopes per feature. Shown to the lawyer before they connect. */
export function scopesFor(vendor: Vendor, features: Feature[]): string[] {
  const f = new Set(features);
  if (vendor === 'google') {
    return [
      'openid', 'https://www.googleapis.com/auth/userinfo.email',
      ...(f.has('mail') ? ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose'] : []),
      ...(f.has('calendar') || f.has('calendar_write') ? ['https://www.googleapis.com/auth/calendar.readonly'] : []),
      ...(f.has('calendar_write') ? ['https://www.googleapis.com/auth/calendar.events'] : []),
      // Only the files the lawyer picks in Google's picker, never the rest of their Drive.
      ...(f.has('drive') ? ['https://www.googleapis.com/auth/drive.file'] : []),
    ];
  }
  return [
    'openid', 'profile', 'email', 'offline_access', 'User.Read',
    ...(f.has('mail') ? ['Mail.ReadWrite'] : []),
    ...(f.has('calendar_write') ? ['Calendars.ReadWrite'] : f.has('calendar') ? ['Calendars.Read'] : []),
  ];
}

export function vendorConfigured(vendor: Vendor): boolean {
  const base = !!env('CONNECTOR_STATE_SECRET') && !!env('CONNECTOR_ENC_KEY');
  return vendor === 'google'
    ? base && !!env('GOOGLE_CONNECTOR_CLIENT_ID') && !!env('GOOGLE_CONNECTOR_CLIENT_SECRET')
    : base && !!env('MICROSOFT_CONNECTOR_CLIENT_ID') && !!env('MICROSOFT_CONNECTOR_CLIENT_SECRET');
}

const clientId = (v: Vendor) => env(v === 'google' ? 'GOOGLE_CONNECTOR_CLIENT_ID' : 'MICROSOFT_CONNECTOR_CLIENT_ID');
const clientSecret = (v: Vendor) => env(v === 'google' ? 'GOOGLE_CONNECTOR_CLIENT_SECRET' : 'MICROSOFT_CONNECTOR_CLIENT_SECRET');

/** The site address this request came in on (behind Traefik or the tunnel too). CONNECTOR_REDIRECT_BASE wins. */
export function siteBase(req: Request): string {
  const fixed = env('CONNECTOR_REDIRECT_BASE');
  if (fixed) return fixed.replace(/\/+$/, '');
  const h = req.headers;
  const host = (h.get('x-forwarded-host') || h.get('host') || new URL(req.url).host).split(',')[0].trim();
  const proto = (h.get('x-forwarded-proto') || new URL(req.url).protocol.replace(':', '')).split(',')[0].trim();
  return `${/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'http' : proto}://${host}`;
}

export const redirectUri = (base: string, vendor: Vendor) => `${base}/api/connectors/${vendor}/callback`;

export interface StateClaims {
  uid: string;
  firm: string;
  vendor: Vendor;
  features: Feature[];
  base: string;
  backfill: number;
  nonce: string;
  exp: number;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const stateSecret = () => {
  const s = env('CONNECTOR_STATE_SECRET');
  if (!s) throw new Error('CONNECTOR_STATE_SECRET is not set on this server');
  return s;
};

export function signState(c: Omit<StateClaims, 'nonce' | 'exp'>, now = Date.now()): string {
  const claims: StateClaims = { ...c, nonce: randomBytes(16).toString('hex'), exp: Math.floor(now / 1000) + 10 * 60 };
  const body = b64(JSON.stringify(claims));
  return `${body}.${b64(createHmac('sha256', stateSecret()).update(body).digest())}`;
}

export function verifyState(state: string, now = Date.now()): StateClaims | null {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig) return null;
  let secret: string;
  try { secret = stateSecret(); } catch { return null; }
  const want = Buffer.from(b64(createHmac('sha256', secret).update(body).digest()));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString()) as StateClaims;
    if (!c?.uid || !c.firm || (c.vendor !== 'google' && c.vendor !== 'microsoft') || !Array.isArray(c.features)) return null;
    if (c.exp < Math.floor(now / 1000)) return null;
    return c;
  } catch { return null; }
}

/** PKCE: verifier from the nonce (recomputable at the callback), challenge = S256(verifier). */
export const pkceVerifier = (nonce: string) => b64(createHmac('sha256', stateSecret()).update(`pkce:${nonce}`).digest());
const pkceChallenge = (verifier: string) => b64(createHash('sha256').update(verifier).digest());

export function authorizeUrl(c: Omit<StateClaims, 'nonce' | 'exp'>, loginHint?: string): string {
  const state = signState(c);
  const claims = verifyState(state)!;
  const params = new URLSearchParams({
    client_id: clientId(c.vendor),
    redirect_uri: redirectUri(c.base, c.vendor),
    response_type: 'code',
    scope: scopesFor(c.vendor, c.features).join(' '),
    state,
    code_challenge: pkceChallenge(pkceVerifier(claims.nonce)),
    code_challenge_method: 'S256',
    prompt: c.vendor === 'google' ? 'consent' : 'select_account',
  });
  if (c.vendor === 'google') { params.set('access_type', 'offline'); params.set('include_granted_scopes', 'false'); }
  else params.set('response_mode', 'query');
  if (loginHint) params.set('login_hint', loginHint);
  return `${c.vendor === 'google' ? GOOGLE.auth : MS.auth()}?${params}`;
}

export interface Tokens { access_token: string; refresh_token: string; expires_at: number; scope: string }

export async function exchangeCode(claims: StateClaims, code: string): Promise<Tokens> {
  const v = claims.vendor;
  const res = await fetch(v === 'google' ? GOOGLE.token : MS.token(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: clientId(v), client_secret: clientSecret(v), redirect_uri: redirectUri(claims.base, v),
      grant_type: 'authorization_code', code_verifier: pkceVerifier(claims.nonce),
      ...(v === 'microsoft' ? { scope: scopesFor(v, claims.features).join(' ') } : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const j: any = await res.json().catch(() => ({}));
  // The vendor's error code only: never the response body (it can echo the code).
  if (!res.ok || !j.access_token) throw new Error(`${v === 'google' ? 'Google' : 'Microsoft'} did not accept the sign-in (${j.error || res.status})`);
  return { access_token: j.access_token, refresh_token: j.refresh_token || '', expires_at: Date.now() + Number(j.expires_in || 3600) * 1000, scope: String(j.scope || '') };
}

export async function accountEmail(vendor: Vendor, accessToken: string): Promise<string> {
  const res = await fetch(vendor === 'google' ? GOOGLE.userinfo : MS.me, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return '';
  const j: any = await res.json().catch(() => ({}));
  return String(j.email || j.mail || j.userPrincipalName || '').toLowerCase();
}

/** Best effort: a failed revoke never blocks the local disconnect. Microsoft has no token revoke endpoint for this flow. */
export async function revoke(vendor: Vendor, token: string): Promise<boolean> {
  if (vendor !== 'google' || !token) return false;
  try {
    const r = await fetch(GOOGLE.revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }), signal: AbortSignal.timeout(10_000) });
    return r.ok;
  } catch { return false; }
}

/** The small page the vendor's popup lands on: tells the opener (Settings) and closes. */
export function popupPage(ok: boolean, message: string): Response {
  const safe = message.replace(/[<>&"']/g, '');
  const payload = JSON.stringify({ type: 'cgpt-connector', ok, message: safe });
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${ok ? 'Connected' : 'Not connected'}</title></head>
<body style="font:15px system-ui,sans-serif;color:#333;display:grid;place-items:center;height:100vh;margin:0;padding:0 16px;text-align:center">
<p>${safe}</p>
<script>try{window.opener&&window.opener.postMessage(${payload},window.location.origin)}catch(e){}setTimeout(function(){window.close()},${ok ? 600 : 4000});</script>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
