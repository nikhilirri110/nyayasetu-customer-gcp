// /api/os/devices/:id: one phone, touched only by the lawyer it belongs to
// (anyone else gets 404, the same answer as for a phone that does not exist).
//   POST {push_enabled?, prefs?} → {ok:true}   prefs merge into what is stored; muted_matters is replaced whole
//   DELETE                       → {ok:true}   the phone stops getting notices (sign out)
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, jsonBody, requireUser } from '@/lib/os/server';
import type { DeviceRecord } from '@/lib/os/types';

const kind = z.boolean().optional();
const Update = z.object({
  push_enabled: z.boolean().optional(),
  // One switch per kind of notice; a kind that is absent is on.
  prefs: z.object({
    approval: kind, lisa_reply: kind, plan_step: kind, deadline: kind, lead: kind, browser: kind,
    conversation_ready: kind, causelist: kind, client_call: kind,
    muted_matters: z.array(z.string().regex(/^[a-z0-9]{1,30}$/)).max(500).optional(),
  }).strict().optional(),
}).strict();

async function ownDevice(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user } = await requireUser(req);
  const { id } = await ctx.params;
  const pb = await adminPb();
  const row = /^[a-z0-9]{1,30}$/.test(id) ? await pb.collection('devices').getOne<DeviceRecord>(id).catch(() => null) : null;
  if (!row || row.user !== user.id) throw new HttpError(404, 'Device not found');
  return { user, pb, row };
}

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const b = Update.parse(await jsonBody(req));
  const { pb, row } = await ownDevice(req, ctx);
  const patch: Record<string, unknown> = {};
  if (b.push_enabled !== undefined) patch.push_enabled = b.push_enabled;
  if (b.prefs) patch.prefs = { ...(row.prefs || {}), ...b.prefs };
  if (Object.keys(patch).length) await pb.collection('devices').update(row.id, patch);
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user, pb, row } = await ownDevice(req, ctx);
  await pb.collection('devices').delete(row.id);
  await audit({
    firm: user.firm, actor: user, type: 'device.removed', summary: `${user.name} turned off notifications on a phone`,
    detail: { platform: row.platform }, resourceType: 'device', resourceId: row.id,
  });
  return Response.json({ ok: true });
});
