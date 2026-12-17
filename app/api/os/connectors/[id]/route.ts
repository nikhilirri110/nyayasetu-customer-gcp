// PATCH  /api/os/connectors/:id { action: 'sync' }: check the mailbox and calendar now.
// DELETE /api/os/connectors/:id: disconnect. Revokes the token at Google (best
// effort; Microsoft grants are removed in the account's app settings), then
// deletes the connection and Nyaya Setu's copy of its triage and calendar. Documents
// already imported into matters stay there.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { revoke } from '@/lib/os/connectors/oauth';
import { sealedTokens } from '@/lib/os/connectors/store';
import type { ConnectorRecord, UserRecord } from '@/lib/os/types';

const ENGINE_URL = process.env.ENGINE_URL || 'http://127.0.0.1:8787';

async function own(user: UserRecord, id: string) {
  const pb = await adminPb();
  const c = await pb.collection('connectors').getOne<ConnectorRecord & { secret?: string }>(id).catch(() => null);
  if (!c || c.user !== user.id || c.firm !== user.firm) throw new HttpError(404, 'Connection not found');
  return { pb, c };
}

const Patch = z.object({ action: z.literal('sync') });

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await requireUser(req);
  const { id } = await ctx.params;
  Patch.parse(await req.json());
  const { pb, c } = await own(user, id);
  if (c.status === 'needs_reconnect') throw new HttpError(409, 'This connection needs you to connect again.');
  const now = new Date().toISOString();
  await pb.collection('connectors').update(c.id, { next_mail_sync: now, next_cal_sync: now });
  void fetch(`${ENGINE_URL}/kick`, { method: 'POST' }).catch(() => {});
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await requireUser(req);
  const { id } = await ctx.params;
  const { pb, c } = await own(user, id);
  const tokens = sealedTokens({ secret: c.secret, user: c.user, vendor: c.vendor });
  const revoked = tokens ? await revoke(c.vendor, tokens.refresh_token || tokens.access_token) : false;
  await pb.collection('connectors').delete(c.id);
  await audit({ firm: user.firm, actor: user, type: 'connector.disconnected', summary: `${user.name} disconnected ${c.vendor === 'google' ? 'Google' : 'Microsoft'}${c.account_email ? ` (${c.account_email})` : ''}`, resourceType: 'connector', resourceId: c.id, detail: { vendor: c.vendor, revoked } });
  return Response.json({ ok: true, revoked });
});
