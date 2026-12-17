// PATCH /api/os/matters/:id: matter-level actions. { action: 'archive' | 'unarchive' }
// Archived matters leave lists, Today and Nyaya Setu's awareness; nothing is deleted
// and a restore puts back the status the matter had. Partners and admins on the
// team (or the responsible partner) only. Integration tokens cannot reach this path.
import { z } from 'zod';
import { requireMatter, audit, handle, HttpError } from '@/lib/os/server';
import { archivePatch, unarchivePatch } from '@/lib/os/matter-archive';
import { terms } from '@/lib/os/country';

const Body = z.object({ action: z.enum(['archive', 'unarchive']) });

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  if (!['partner', 'admin'].includes(user.role) && matter.responsible_partner !== user.id) {
    throw new HttpError(403, `Only a partner or admin on the ${terms().matter} can archive or restore it`);
  }
  const { action } = Body.parse(await req.json().catch(() => ({})));
  const patch = action === 'archive' ? archivePatch(matter) : unarchivePatch(matter);
  const rec = await pb.collection('matters').update(matter.id, patch);
  await audit({
    firm: user.firm, matter: matter.id, actor: user, resourceType: 'matter', resourceId: matter.id,
    type: action === 'archive' ? 'matter.archived' : 'matter.unarchived',
    summary: action === 'archive' ? `Archived ${matter.name}` : `Restored ${matter.name} from the archive (${String(patch.status).replace('_', ' ')})`,
    detail: { from: matter.status, to: patch.status },
  });
  return Response.json({ id: rec.id, status: rec.status });
});
