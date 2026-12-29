import { adminPb, handle, HttpError } from '@/lib/os/server';
import { requireConsoleAdmin } from '../../../../_auth';
import { refreshRollout } from '@/lib/os/type3-updates';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string; sub: string }> }) => {
  await requireConsoleAdmin(req);
  const { id, sub } = await ctx.params;
  if (!/^[a-z0-9]{15}$/.test(id) || !/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(sub)) throw new HttpError(400, 'Invalid update target.');
  const pb = await adminPb();
  const rollout = await pb.collection('ns_update_rollouts').getOne(id).catch(() => null);
  if (!rollout) throw new HttpError(404, 'No such update rollout.');
  const target = await pb.collection('ns_update_targets').getFirstListItem(
    pb.filter('rollout = {:rollout} && firm_sub = {:sub}', { rollout: id, sub })).catch(() => null);
  if (!target || target.status !== 'failed') throw new HttpError(409, 'Only a failed firm update can be retried.');
  if (Number(target.attempt || 0) >= 3) throw new HttpError(409, 'This firm has reached three update attempts. Start a fresh approval rollout after reviewing the failure.');
  await pb.collection('ns_update_targets').update(target.id, {
    status: 'approved', started_at: '', finished_at: '', lease_owner: '', lease_expires: '', last_error: '',
  });
  await refreshRollout(id);
  return Response.json({ queued: true }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
});
