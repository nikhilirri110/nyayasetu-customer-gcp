// POST /api/os/deadlines/:id/calendar: "Add to my calendar". Puts this hearing
// or deadline into the lawyer's own Google or Outlook calendar. Only on click,
// and only with a calendar connection that has "Add events" turned on.
import { adminPb, handle, HttpError, requireUser, teamMatter } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const d = await (await adminPb()).collection('deadlines').getOne<any>(id).catch(() => null);
  if (!d) throw new HttpError(404, 'Not found');
  await teamMatter(user, d.matter);
  return Response.json(await quick<{ id: string; url: string }>('calendar_add', user, { deadline: id }));
});
