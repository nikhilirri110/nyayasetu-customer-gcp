// POST /api/os/compliance/:id — update a go-live control's status/evidence (admins, partners).
import { z } from 'zod';
import { adminPb, requireUser, audit, handle, HttpError } from '@/lib/os/server';

const Body = z.object({ status: z.enum(['Not Started', 'In Progress', 'Implemented', 'Verified', 'Not Applicable']).optional(), evidence: z.string().max(4000).optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  if (!['admin', 'partner'].includes(user.role)) throw new HttpError(403, 'Admins and partners only');
  const pb = await adminPb();
  const c = await pb.collection('compliance_controls').getOne<any>(id);
  if (c.firm !== user.firm) throw new HttpError(404, 'Not found');
  const b = Body.parse(await req.json());
  await pb.collection('compliance_controls').update(id, b);
  await audit({ firm: user.firm, actor: user, type: 'compliance.updated', summary: `${c.control_id}: ${b.status ? `status → ${b.status}` : 'evidence updated'}`, resourceType: 'compliance_control', resourceId: id });
  return Response.json({ ok: true });
});
