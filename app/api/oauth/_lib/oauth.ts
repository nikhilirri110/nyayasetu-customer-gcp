// (server-only) OAuth 2.1 helpers for the remote MCP connector (ChatGPT,
// Claude.ai, Claude Code). The authorization server and the protected
// resource are the same Nyaya Setu deployment; access tokens are ordinary
// revocable `cgpt_` integration tokens, so every connector call runs through
// the same matter boundary, policy and audit as the web app.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { adminPb, sha256 } from '@/lib/os/server';
import { terms } from '@/lib/os/country';

export const SCOPES = ['matters:read', 'lisa:ask', 'lisa:objective'] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_LABEL: Record<Scope, string> = {
  get 'matters:read'() { return `Read your ${terms().matters}, issues, evidence and work product`; },
  'lisa:ask': 'Ask Nyaya Setu, search the record, review and draft',
  'lisa:objective': 'Propose objectives. Plans still need your approval in Nyaya Setu.',
};

export const ACCESS_DAYS = 30;
export const REFRESH_DAYS = 90;
/** Refresh tokens use a distinct prefix so they can never be presented as a bearer access token. */
export const REFRESH_PREFIX = 'cgptr_';

/** Public origin of this deployment (honours a reverse proxy). */
export function originOf(req: Request): string {
  // Set OS_PUBLIC_ORIGIN when a proxy rewrites Host; otherwise the request origin is used.
  const env = process.env.OS_PUBLIC_ORIGIN;
  if (env) return env.replace(/\/$/, '');
  const url = new URL(req.url);
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host;
  const proto = (req.headers.get('x-forwarded-proto') || url.protocol.replace(':', '')).split(',')[0].trim();
  return `${proto}://${host.split(',')[0].trim()}`;
}

export function mcpResource(req: Request) {
  return `${originOf(req)}/api/mcp`;
}

export function resourceMetadataUrl(req: Request) {
  return `${originOf(req)}/.well-known/oauth-protected-resource`;
}

export const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version',
  'Access-Control-Max-Age': '86400',
};

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store', Pragma: 'no-cache', ...extra } });
}

export function oauthError(error: string, description: string, status = 400) {
  return json({ error, error_description: description }, status);
}

export function preflight() {
  return new Response(null, { status: 204, headers: CORS });
}

/** Parse an OAuth request body: form-encoded (spec) or JSON (tolerated). */
export async function readParams(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get('content-type') || '';
  const text = await req.text();
  if (type.includes('application/json')) {
    try {
      const o = JSON.parse(text || '{}');
      return Object.fromEntries(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, Array.isArray(v) ? v.join(' ') : String(v)]));
    } catch { return {}; }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

export interface OAuthClient {
  id: string;
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  secret_hash: string;
  meta: { token_endpoint_auth_method?: string; grant_types?: string[]; scope?: string; client_uri?: string; logo_uri?: string } | null;
}

export async function findClient(clientId: string): Promise<OAuthClient | null> {
  if (!clientId || clientId.length > 100) return null;
  const pb = await adminPb();
  try {
    return await pb.collection('oauth_clients').getFirstListItem<OAuthClient>(pb.filter('client_id = {:c}', { c: clientId }));
  } catch {
    return null;
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** A redirect URI is acceptable if HTTPS, or HTTP on loopback (native apps, Claude Code), or a private-use scheme. */
export function validRedirectUri(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:') return LOOPBACK.has(u.hostname);
  // Private-use URI scheme (RFC 8252 §7.1), e.g. com.example.app:/callback
  return /^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/i.test(u.protocol) && !/^(javascript|data|file|vbscript):$/i.test(u.protocol);
}

/** Exact match, except loopback redirects may use any port (RFC 8252 §7.3). */
export function redirectAllowed(client: OAuthClient, redirectUri: string): boolean {
  const list = client.redirect_uris || [];
  if (list.includes(redirectUri)) return true;
  let r: URL;
  try { r = new URL(redirectUri); } catch { return false; }
  if (r.protocol !== 'http:' || !LOOPBACK.has(r.hostname)) return false;
  return list.some((x) => {
    try {
      const u = new URL(x);
      return u.protocol === 'http:' && LOOPBACK.has(u.hostname) && u.pathname === r.pathname && u.search === r.search;
    } catch { return false; }
  });
}

export function parseScopes(raw: string | undefined | null): Scope[] {
  const asked = String(raw || '').split(/\s+/).filter(Boolean);
  if (!asked.length) return [...SCOPES];
  const ok = asked.filter((s): s is Scope => (SCOPES as readonly string[]).includes(s));
  return ok.length ? Array.from(new Set(ok)) : [...SCOPES];
}

export function pkceS256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function newClientId() {
  return 'cgc_' + randomBytes(12).toString('base64url');
}

export function newSecret() {
  return 'cgcs_' + randomBytes(32).toString('base64url');
}

/** Authenticate a confidential client (client_secret_basic / client_secret_post). Public clients pass with PKCE. */
export function clientCredentials(req: Request, params: Record<string, string>): { clientId: string; secret?: string } {
  const auth = req.headers.get('authorization') || '';
  if (/^Basic\s+/i.test(auth)) {
    try {
      const [id, secret] = Buffer.from(auth.replace(/^Basic\s+/i, ''), 'base64').toString('utf8').split(':');
      return { clientId: decodeURIComponent(id || ''), secret: decodeURIComponent(secret || '') };
    } catch { /* fall through */ }
  }
  return { clientId: params.client_id || '', secret: params.client_secret };
}

export function clientAuthOk(client: OAuthClient, secret?: string) {
  if (!client.secret_hash) return true; // public client (PKCE is mandatory)
  return !!secret && safeEqual(sha256(secret), client.secret_hash);
}

/** Simple in-memory fixed-window rate limit per client IP (per server instance). */
const hits = new Map<string, { n: number; reset: number }>();
export function rateLimited(req: Request, bucket: string, limit = 20, windowMs = 60_000): Response | null {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset <= now) {
    hits.set(key, { n: 1, reset: now + windowMs });
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    return null;
  }
  if (++h.n <= limit) return null;
  return json({ error: 'slow_down', error_description: 'Too many requests. Try again in a minute.' }, 429, { 'Retry-After': String(Math.ceil((h.reset - now) / 1000)) });
}
