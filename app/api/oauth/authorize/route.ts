// /api/oauth/authorize — backs the consent page at /oauth/authorize.
//   GET  ?client_id&redirect_uri  → public client info for the consent card
//        (validates the redirect before the page ever redirects anywhere).
//   POST {…authorization request, decision} with the lawyer's PocketBase
//        session (Bearer) → { redirect } carrying a one-time code or an error.
// Integration tokens cannot grant new access: a real signed-in session is required.
import { z } from 'zod';
import { audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { issueCode } from '@/lib/os/tokens';
import { findClient, originOf, parseScopes, redirectAllowed, SCOPE_LABEL } from '../_lib/oauth';

export const GET = handle(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const client = await findClient(q.get('client_id') || '');
  if (!client) throw new HttpError(400, 'This app is not registered with Nyaya Setu. Reconnect it from the app.');
  const redirect = q.get('redirect_uri') || '';
  if (!redirect || !redirectAllowed(client, redirect)) throw new HttpError(400, 'The app sent a redirect address it did not register. Nothing was shared.');
  const scopes = parseScopes(q.get('scope'));
  return Response.json({
    client_name: client.client_name,
    client_uri: client.meta?.client_uri || null,
    redirect_host: new URL(redirect).host || new URL(redirect).protocol,
    scopes: scopes.map((s) => ({ id: s, label: SCOPE_LABEL[s] })),
  });
});

const Body = z.object({
  client_id: z.string().min(1).max(100),
  redirect_uri: z.string().min(1).max(500),
  response_type: z.string().optional(),
  code_challenge: z.string().max(200).optional(),
  code_challenge_method: z.string().optional(),
  state: z.string().max(2000).optional(),
  scope: z.string().max(500).optional(),
  resource: z.string().max(500).optional(),
  decision: z.enum(['approve', 'deny']),
});

export const POST = handle(async (req: Request) => {
  if (/^Bearer\s+cgpt/i.test(req.headers.get('authorization') || '')) throw new HttpError(403, 'Sign in to Nyaya Setu to approve a connection');
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const client = await findClient(b.client_id);
  if (!client) throw new HttpError(400, 'Unknown client');
  if (!redirectAllowed(client, b.redirect_uri)) throw new HttpError(400, 'Redirect URI not registered for this client');

  const origin = originOf(req);
  const back = new URL(b.redirect_uri);
  const done = (params: Record<string, string>) => {
    for (const [k, v] of Object.entries(params)) back.searchParams.set(k, v);
    if (b.state) back.searchParams.set('state', b.state);
    back.searchParams.set('iss', origin);
    return Response.json({ redirect: back.toString() });
  };

  if ((b.response_type || 'code') !== 'code') return done({ error: 'unsupported_response_type', error_description: 'Only the authorization code flow is supported' });
  if (!b.code_challenge || b.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(b.code_challenge)) {
    return done({ error: 'invalid_request', error_description: 'PKCE with code_challenge_method=S256 is required' });
  }
  if (b.resource) {
    const expected = `${origin}/api/mcp`;
    if (b.resource.replace(/\/$/, '') !== expected) return done({ error: 'invalid_target', error_description: `Unknown resource; use ${expected}` });
  }
  if (b.decision === 'deny') {
    await audit({ firm: user.firm, actor: user, type: 'oauth.denied', summary: `${user.name} declined to connect ${client.client_name}`, resourceType: 'oauth_client', resourceId: client.id });
    return done({ error: 'access_denied', error_description: 'The lawyer declined the connection' });
  }

  const scopes = parseScopes(b.scope);
  const code = await issueCode(user.id, 'oauth', {
    client_id: client.client_id, redirect_uri: b.redirect_uri, code_challenge: b.code_challenge, scope: scopes.join(' '),
  }, 10);
  await audit({
    firm: user.firm, actor: user, type: 'oauth.consent', summary: `${user.name} connected ${client.client_name}`,
    detail: { client_id: client.client_id, scopes, redirect_host: back.host }, resourceType: 'oauth_client', resourceId: client.id,
  });
  return done({ code });
});
