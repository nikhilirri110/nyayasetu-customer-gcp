// POST /api/os/matters/:id/hearing-prep { hearing } -> { job }
// Nyaya Setu builds the bundle for one hearing: chronology with quotes, pleadings and
// prior orders, exhibit index, open issues, authorities on the matter, and what
// looks missing or conflicting. A draft work product (export to Word as usual).
import { z } from 'zod';
import { handle, HttpError, requireMatter } from '@/lib/os/server';
import { queueJob } from '@/lib/os/jobs';
import { terms } from '@/lib/os/country';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const { hearing } = z.object({ hearing: z.string().min(1).max(30) }).parse(await req.json());
  const h = await pb.collection('deadlines').getOne<any>(hearing).catch(() => null);
  if (!h || h.matter !== matter.id) throw new HttpError(404, `That hearing is not on this ${terms().matter}`);
  const job = await queueJob(user, 'hearing_prep', { matter: matter.id, ref: h.id });
  return Response.json({ job: job.id });
});
