// POST /api/os/matters/:id/graph: ask Nyaya Setu to build (or refresh) the matter's
// knowledge graph. The engine picks up the queued record; only documents that
// changed since the last build are read again.
import { requireMatter, handle } from '@/lib/os/server';
import { queueGraphBuild } from '@/lib/os/graph-server';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const r = await queueGraphBuild(pb, matter, user);
  return Response.json({ id: r.id, status: r.status });
});
