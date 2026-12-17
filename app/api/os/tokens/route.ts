// /api/os/tokens — the lawyer's integration tokens (Settings → Connected apps).
//   GET                         → active tokens (never the secret); OAuth rows folded into one row per app
//   POST {name}                 → create a personal token; the raw token is returned once
//   DELETE ?id=… | ?client=…    → revoke one token, or every token of an OAuth app
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { issueToken, revokeToken } from '@/lib/os/tokens';
import { requireSession } from './_session';

const live = (t: any) => !t.revoked && !(t.expires && Date.parse(String(t.expires).replace(' ', 'T')) < Date.now());

export const GET = handle(async (req: Request) => {
  const { user } = await requireSession(req);
  const pb = await adminPb();
  const rows = await pb.collection('api_tokens').getFullList<any>({
    filter: pb.filter('user = {:u} && revoked = false', { u: user.id }), sort: '-created',
    fields: 'id,name,kind,client,prefix,scopes,expires,last_used,created,revoked',
  });
  const active = rows.filter(live);
  const tokens = active.filter((t) => t.kind !== 'oauth').map((t) => ({
    id: t.id, name: t.name, kind: t.kind, prefix: t.prefix, expires: t.expires, last_used: t.last_used || null, created: t.created,
  }));
  // One row per OAuth app: latest activity across its access + refresh tokens.
  const apps = new Map<string, any>();
  for (const t of active.filter((x) => x.kind === 'oauth')) {
    const key = t.client || String(t.name).replace(/^refresh:/, '');
    const a = apps.get(key) || { client: key, created: t.created, last_used: null as string | null, expires: t.expires, scopes: [] as string[] };
    if (t.created < a.created) a.created = t.created;
    if (t.last_used && (!a.last_used || t.last_used > a.last_used)) a.last_used = t.last_used;
    if (t.expires > a.expires) a.expires = t.expires;
    for (const s of t.scopes || []) if (!String(s).startsWith('client_id:') && !a.scopes.includes(s)) a.scopes.push(s);
    apps.set(key, a);
  }
  return Response.json({ tokens, apps: [...apps.values()] });
});

const Create = z.object({ name: z.string().trim().min(1).max(80), days: z.number().int().min(1).max(365).optional() });

export const POST = handle(async (req: Request) => {
  const { user } = await requireSession(req);
  const b = Create.parse(await req.json());
  const t = await issueToken(user, { name: b.name, kind: 'personal', days: b.days ?? 90 });
  await audit({ firm: user.firm, actor: user, type: 'token.created', summary: `${user.name} created an access token "${b.name}"`, resourceType: 'api_token', resourceId: t.id });
  return Response.json({ id: t.id, token: t.token, prefix: t.prefix, expires: t.expires });
});

export const DELETE = handle(async (req: Request) => {
  const { user } = await requireSession(req);
  const q = new URL(req.url).searchParams;
  const id = q.get('id');
  const client = q.get('client');
  if (id) {
    await revokeToken(id, user.id);
    await audit({ firm: user.firm, actor: user, type: 'token.revoked', summary: `${user.name} revoked an access token`, resourceType: 'api_token', resourceId: id });
    return Response.json({ revoked: 1 });
  }
  if (client) {
    const pb = await adminPb();
    const rows = await pb.collection('api_tokens').getFullList<any>({ filter: pb.filter('user = {:u} && kind = "oauth" && client = {:c} && revoked = false', { u: user.id, c: client }) });
    for (const r of rows) await pb.collection('api_tokens').update(r.id, { revoked: true });
    await audit({ firm: user.firm, actor: user, type: 'token.revoked', summary: `${user.name} disconnected ${client}`, detail: { client, tokens: rows.length } });
    return Response.json({ revoked: rows.length });
  }
  throw new HttpError(400, 'id or client required');
});
