// POST /api/os/data/exports/:id/link: a one-time download link (five minutes)
// for the person who asked for the export. Access is checked again: a
// requester who left the matter team, was walled, or is no longer an admin
// gets nothing.
import { adminPb, handle, HttpError, requireUser } from '@/lib/os/server';
import { exportRefusal } from '@/lib/os/data-exit';
import { expired, issueTicket, loadMatter } from '@/lib/os/data-exit-server';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  if (!/^[a-z0-9]{1,30}$/.test(id)) throw new HttpError(404, 'Export not found');
  const pb = await adminPb();
  const rec = await pb.collection('data_exports').getOne<any>(id).catch(() => null);
  if (!rec || rec.firm !== user.firm || rec.requested_by !== user.id) throw new HttpError(404, 'Export not found');
  if (rec.scope === 'matter') {
    const refusal = exportRefusal(user, await loadMatter(rec.matter));
    if (refusal) throw new HttpError(403, refusal);
  } else if (user.role !== 'admin') throw new HttpError(403, 'Only a firm admin can download the firm export');
  if (rec.status !== 'ready' || expired(rec)) throw new HttpError(410, 'This export has expired. Start a new one.');
  const ticket = await issueTicket(rec.id);
  return Response.json({ url: `/api/os/data/exports/${rec.id}/download?t=${encodeURIComponent(ticket)}` });
});
