// POST /api/oauth/register — RFC 7591 Dynamic Client Registration.
// ChatGPT, Claude.ai and Claude Code register themselves here. Public clients
// (token_endpoint_auth_method "none") are allowed; PKCE S256 is mandatory at
// /oauth/authorize. Registering grants nothing: a named lawyer must still sign
// in and consent before any token is issued.
import { adminPb, sha256 } from '@/lib/os/server';
import { json, newClientId, newSecret, oauthError, preflight, validRedirectUri, SCOPES, rateLimited } from '../_lib/oauth';

export async function POST(req: Request) {
  const limited = rateLimited(req, 'register');
  if (limited) return limited;
  let body: any;
  try { body = await req.json(); } catch { return oauthError('invalid_client_metadata', 'Body must be JSON'); }
  const redirect_uris: unknown = body?.redirect_uris;
  if (!Array.isArray(redirect_uris) || !redirect_uris.length || redirect_uris.length > 10) {
    return oauthError('invalid_redirect_uri', 'redirect_uris must be a non-empty array (max 10)');
  }
  for (const u of redirect_uris) {
    if (typeof u !== 'string' || u.length > 500 || !validRedirectUri(u)) {
      return oauthError('invalid_redirect_uri', `Redirect URI not allowed: ${String(u).slice(0, 120)} (HTTPS, or HTTP on localhost only)`);
    }
  }
  const method = String(body.token_endpoint_auth_method || 'none');
  if (!['none', 'client_secret_post', 'client_secret_basic'].includes(method)) {
    return oauthError('invalid_client_metadata', 'Unsupported token_endpoint_auth_method');
  }
  const grant_types: string[] = Array.isArray(body.grant_types) && body.grant_types.length ? body.grant_types.map(String) : ['authorization_code', 'refresh_token'];
  if (grant_types.some((g) => !['authorization_code', 'refresh_token'].includes(g))) {
    return oauthError('invalid_client_metadata', 'Only authorization_code and refresh_token grants are supported');
  }
  const response_types: string[] = Array.isArray(body.response_types) && body.response_types.length ? body.response_types.map(String) : ['code'];
  if (response_types.some((r) => r !== 'code')) return oauthError('invalid_client_metadata', 'Only the "code" response type is supported');

  const client_name = String(body.client_name || 'MCP client').replace(/[\u0000-\u001f]/g, '').slice(0, 120);
  const scope = String(body.scope || SCOPES.join(' ')).slice(0, 300);
  const client_id = newClientId();
  const secret = method === 'none' ? '' : newSecret();
  const pb = await adminPb();
  await pb.collection('oauth_clients').create({
    client_id, client_name, redirect_uris, secret_hash: secret ? sha256(secret) : '',
    meta: {
      token_endpoint_auth_method: method, grant_types, response_types, scope,
      client_uri: typeof body.client_uri === 'string' ? body.client_uri.slice(0, 300) : undefined,
      logo_uri: typeof body.logo_uri === 'string' ? body.logo_uri.slice(0, 300) : undefined,
      software_id: typeof body.software_id === 'string' ? body.software_id.slice(0, 120) : undefined,
    },
  });
  const issued = Math.floor(Date.now() / 1000);
  return json({
    client_id,
    client_id_issued_at: issued,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_name, redirect_uris, grant_types, response_types, scope,
    token_endpoint_auth_method: method,
  }, 201);
}

export const OPTIONS = preflight;
