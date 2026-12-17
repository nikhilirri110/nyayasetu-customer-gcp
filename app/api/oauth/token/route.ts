// POST /api/oauth/token — OAuth 2.1 token endpoint.
//   grant_type=authorization_code (PKCE S256 verified) → access + refresh token
//   grant_type=refresh_token → rotated access + refresh token
// Access tokens are `cgpt_` integration tokens (30 days); refresh tokens use a
// distinct `cgptr_` prefix (90 days) so they are never accepted as bearer tokens.
// Both are hashed `api_tokens` rows the lawyer can see and revoke in Settings.
import { randomBytes } from 'node:crypto';
import { adminPb, audit, sha256 } from '@/lib/os/server';
import { accountUsable, issueToken, redeemCode } from '@/lib/os/tokens';
import type { UserRecord } from '@/lib/os/types';
import {
  ACCESS_DAYS, REFRESH_DAYS, REFRESH_PREFIX, clientAuthOk, clientCredentials, findClient, json, oauthError,
  parseScopes, pkceS256, preflight, readParams, redirectAllowed, safeEqual, type OAuthClient, rateLimited,
} from '../_lib/oauth';

async function issuePair(user: UserRecord, client: OAuthClient, scopes: string[]) {
  const access = await issueToken(user, { name: client.client_name, kind: 'oauth', client: client.client_name, days: ACCESS_DAYS, scopes });
  const raw = REFRESH_PREFIX + randomBytes(32).toString('base64url');
  const pb = await adminPb();
  await pb.collection('api_tokens').create({
    user: user.id, name: `refresh:${client.client_name}`, kind: 'oauth', client: client.client_name, prefix: raw.slice(0, 12),
    token_hash: sha256(raw), scopes: [...scopes, `client_id:${client.client_id}`],
    expires: new Date(Date.now() + REFRESH_DAYS * 86400000).toISOString(), revoked: false,
  });
  return json({
    access_token: access.token,
    token_type: 'Bearer',
    expires_in: ACCESS_DAYS * 86400,
    refresh_token: raw,
    scope: scopes.join(' '),
  });
}

export async function POST(req: Request) {
  const limited = rateLimited(req, 'token');
  if (limited) return limited;
  const p = await readParams(req);
  const grant = p.grant_type;
  const { clientId, secret } = clientCredentials(req, p);
  const client = await findClient(clientId);
  if (!client) return oauthError('invalid_client', 'Unknown client', 401);
  if (!clientAuthOk(client, secret)) return oauthError('invalid_client', 'Client authentication failed', 401);

  if (grant === 'authorization_code') {
    if (!p.code || !p.code_verifier || !p.redirect_uri) return oauthError('invalid_request', 'code, code_verifier and redirect_uri are required');
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(p.code_verifier)) return oauthError('invalid_grant', 'Malformed code_verifier');
    const hit = await redeemCode(p.code, 'oauth');
    if (!hit) return oauthError('invalid_grant', 'Authorization code is invalid, expired or already used');
    const d = hit.data as { client_id?: string; redirect_uri?: string; code_challenge?: string; scope?: string };
    if (d.client_id !== client.client_id) return oauthError('invalid_grant', 'Code was issued to a different client');
    if (d.redirect_uri !== p.redirect_uri || !redirectAllowed(client, p.redirect_uri)) return oauthError('invalid_grant', 'redirect_uri does not match the authorization request');
    if (!d.code_challenge || !safeEqual(pkceS256(p.code_verifier), d.code_challenge)) return oauthError('invalid_grant', 'PKCE verification failed');
    const scopes = parseScopes(d.scope);
    await audit({
      firm: hit.user.firm, actor: hit.user, actorType: 'integration', actorLabel: `${hit.user.name} via ${client.client_name}`,
      type: 'oauth.token', summary: `${client.client_name} received access for ${hit.user.name}`, detail: { client_id: client.client_id, scopes },
      resourceType: 'oauth_client', resourceId: client.id,
    });
    return issuePair(hit.user, client, scopes);
  }

  if (grant === 'refresh_token') {
    const raw = p.refresh_token || '';
    if (!raw.startsWith(REFRESH_PREFIX)) return oauthError('invalid_grant', 'Invalid refresh token');
    const pb = await adminPb();
    let rec: any;
    try {
      rec = await pb.collection('api_tokens').getFirstListItem(pb.filter('token_hash = {:h}', { h: sha256(raw) }));
    } catch { return oauthError('invalid_grant', 'Invalid refresh token'); }
    const bound = (rec.scopes || []).find((s: string) => s.startsWith('client_id:'))?.slice(10);
    if (rec.revoked || bound !== client.client_id || !String(rec.name).startsWith('refresh:')) return oauthError('invalid_grant', 'Refresh token revoked or issued to another client');
    if (rec.expires && Date.parse(String(rec.expires).replace(' ', 'T')) < Date.now()) return oauthError('invalid_grant', 'Refresh token expired');
    let user: UserRecord;
    try { user = await pb.collection('users').getOne<UserRecord>(rec.user); } catch { return oauthError('invalid_grant', 'User no longer exists'); }
    if (!await accountUsable(user)) return oauthError('invalid_grant', 'This account or firm is not active');
    // Rotate: the presented refresh token is single-use.
    await pb.collection('api_tokens').update(rec.id, { revoked: true, last_used: new Date().toISOString() });
    const granted: string[] = (rec.scopes || []).filter((s: string) => !s.startsWith('client_id:'));
    const narrowed = p.scope ? parseScopes(p.scope).filter((s) => granted.includes(s)) : granted;
    return issuePair(user, client, narrowed.length ? narrowed : granted);
  }

  return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
}

export const OPTIONS = preflight;
