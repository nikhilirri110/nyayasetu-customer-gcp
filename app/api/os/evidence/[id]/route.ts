// POST /api/os/evidence/:id — mark a piece of evidence as human-reviewed.
import { adminPb, requireMatter, audit, handle, HttpError } from '@/lib/os/server';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const pb0 = await adminPb();
  const ev = await pb0.collection('evidence').getOne<any>(id).catch(() => { throw new HttpError(404, 'Evidence not found'); });
  const { user, pb, matter } = await requireMatter(req, ev.matter);
  const reviewed = !ev.human_reviewed;
  await pb.collection('evidence').update(ev.id, { human_reviewed: reviewed, reviewed_by: reviewed ? user.id : '', reviewed_at: reviewed ? new Date().toISOString() : '' });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: reviewed ? 'evidence.reviewed' : 'evidence.unreviewed', summary: `${user.name} ${reviewed ? 'reviewed' : 'cleared review of'} ${ev.locator || 'evidence'}${ev.citation ? ` (${ev.citation})` : ''}`, resourceType: 'evidence', resourceId: ev.id });
  return Response.json({ ok: true, human_reviewed: reviewed });
});
