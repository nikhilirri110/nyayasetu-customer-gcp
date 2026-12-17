// PATCH  /api/os/library/playbooks/:id — edit name / practice / description / positions.
// DELETE /api/os/library/playbooks/:id — curators only; refused while matters use it.
import { z } from 'zod';
import { requireUser, adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { CURATORS, firmRecord, requireRole } from '../../_lib/server';
import { Position } from '../../_lib/schemas';
import { terms } from '@/lib/os/country';

const Patch = z.object({
  name: z.string().trim().min(1).max(300).optional(),
  practice: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  positions: z.array(Position).max(300).optional(),
});

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  requireRole(user, CURATORS, 'Editing a firm playbook');
  const pb = await adminPb();
  const before = await firmRecord<any>(pb, 'playbooks', id, user);
  const b = Patch.parse(await req.json());
  await pb.collection('playbooks').update(id, b);
  await audit({
    firm: user.firm, actor: user, type: 'library.playbook.updated',
    summary: `Edited playbook "${b.name || before.name}" (${Object.keys(b).join(', ')}${b.positions ? `; ${b.positions.length} positions` : ''})`,
    resourceType: 'playbook', resourceId: id,
  });
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  requireRole(user, CURATORS, 'Deleting a playbook');
  const pb = await adminPb();
  const rec = await firmRecord<any>(pb, 'playbooks', id, user);
  const linked = await pb.collection('matters').getList(1, 1, { filter: pb.filter('playbook = {:id}', { id }), fields: 'id' });
  if (linked.totalItems) throw new HttpError(409, `In use on ${linked.totalItems} ${terms().matter}${linked.totalItems === 1 ? '' : 's'}`);
  await pb.collection('playbooks').delete(id);
  await audit({ firm: user.firm, actor: user, type: 'library.playbook.deleted', summary: `Deleted playbook "${rec.name}"`, resourceType: 'playbook', resourceId: id });
  return Response.json({ ok: true });
});
