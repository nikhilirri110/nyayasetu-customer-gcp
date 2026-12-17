// The private calendar feed (ICS): Nyaya Setu hearings, deadlines and tasks in
// any calendar app, without connecting an account. Opt-in.
// GET    -> { on, redact }
// POST   { redact? } -> { url }   a new link (the old one stops working); shown once
// PATCH  { redact }               hide client and matter names in the feed
// DELETE                          turn the feed off
// Only a hash of the token is stored (users.ics_token_hash, hidden).
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { adminPb, audit, handle, requireUser, sha256 } from '@/lib/os/server';
import { siteBase } from '@/lib/os/connectors/oauth';

async function me(id: string) {
  return (await adminPb()).collection('users').getOne<any>(id, { fields: 'id,ics_token_hash,ics_redact' });
}

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const u = await me(user.id);
  return Response.json({ on: !!u.ics_token_hash, redact: !!u.ics_redact });
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = z.object({ redact: z.boolean().optional() }).parse(await req.json().catch(() => ({})));
  const token = randomBytes(24).toString('base64url');
  const u = await me(user.id);
  await (await adminPb()).collection('users').update(user.id, { ics_token_hash: sha256(token), ...(b.redact !== undefined ? { ics_redact: b.redact } : {}) });
  await audit({ firm: user.firm, actor: user, type: 'calendar.feed', summary: `${user.name} ${u.ics_token_hash ? 'replaced' : 'turned on'} their private calendar feed link`, resourceType: 'user', resourceId: user.id });
  return Response.json({ url: `${siteBase(req)}/api/calendar/ics/${user.id}.${token}` });
});

export const PATCH = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = z.object({ redact: z.boolean() }).parse(await req.json());
  await (await adminPb()).collection('users').update(user.id, { ics_redact: b.redact });
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  await (await adminPb()).collection('users').update(user.id, { ics_token_hash: '' });
  await audit({ firm: user.firm, actor: user, type: 'calendar.feed', summary: `${user.name} turned off their private calendar feed`, resourceType: 'user', resourceId: user.id });
  return Response.json({ ok: true });
});
