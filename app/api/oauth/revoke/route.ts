// POST /api/oauth/revoke — RFC 7009 token revocation (access or refresh token).
// Always 200 for unknown tokens, per spec.
import { adminPb, sha256 } from '@/lib/os/server';
import { clientAuthOk, clientCredentials, findClient, json, oauthError, preflight, readParams, REFRESH_PREFIX } from '../_lib/oauth';

export async function POST(req: Request) {
  const p = await readParams(req);
  const { clientId, secret } = clientCredentials(req, p);
  const client = await findClient(clientId);
  if (!client || !clientAuthOk(client, secret)) return oauthError('invalid_client', 'Client authentication failed', 401);
  const raw = p.token || '';
  if (raw.startsWith('cgpt_') || raw.startsWith(REFRESH_PREFIX)) {
    const pb = await adminPb();
    try {
      const rec = await pb.collection('api_tokens').getFirstListItem<any>(pb.filter('token_hash = {:h} && kind = "oauth"', { h: sha256(raw) }));
      if (rec.client === client.client_name) await pb.collection('api_tokens').update(rec.id, { revoked: true });
    } catch { /* unknown token: nothing to do */ }
  }
  return json({});
}

export const OPTIONS = preflight;
