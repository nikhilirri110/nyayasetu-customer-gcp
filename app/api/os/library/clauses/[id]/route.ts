// POST   /api/os/library/clauses/:id {action:'used'|'approve'|'unapprove'}
// DELETE /api/os/library/clauses/:id — curators only.
import { z } from 'zod';
import { requireUser, adminPb, audit, handle } from '@/lib/os/server';
import { CURATORS, firmRecord, requireRole } from '../../_lib/server';

const Body = z.object({ action: z.enum(['used', 'approve', 'unapprove']) });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const { action } = Body.parse(await req.json());
  const pb = await adminPb();
  const c = await firmRecord<any>(pb, 'clauses', id, user);
  if (action === 'used') {
    await pb.collection('clauses').update(id, { 'usage_count+': 1 });
    return Response.json({ ok: true });
  }
  requireRole(user, CURATORS, 'Approving a clause');
  await pb.collection('clauses').update(id, { approved: action === 'approve' });
  await audit({ firm: user.firm, actor: user, type: `library.clause.${action === 'approve' ? 'approved' : 'unapproved'}`, summary: `${action === 'approve' ? 'Approved' : 'Withdrew approval for'} clause "${c.title}"`, resourceType: 'clause', resourceId: id });
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  requireRole(user, CURATORS, 'Deleting a clause');
  const pb = await adminPb();
  const c = await firmRecord<any>(pb, 'clauses', id, user);
  await pb.collection('clauses').delete(id);
  await audit({ firm: user.firm, actor: user, type: 'library.clause.deleted', summary: `Deleted clause "${c.title}"`, resourceType: 'clause', resourceId: id });
  return Response.json({ ok: true });
});
