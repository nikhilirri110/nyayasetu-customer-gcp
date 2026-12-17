// GET /api/os/data (firm admins): the Data tab. Your exports, deleted matters
// waiting for their purge (restorable), matters on legal hold, and the firm's
// other matters (to place a hold). Matters you are walled from are left out.
import { adminPb, handle, HttpError, requireUser } from '@/lib/os/server';
import { exportView } from '@/lib/os/data-exit-server';
import { GRACE_DAYS } from '@/lib/os/data-exit';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (user.role !== 'admin') throw new HttpError(403, 'Only a firm admin can do this');
  const pb = await adminPb();
  const [exports, matters, people] = await Promise.all([
    pb.collection('data_exports').getList<any>(1, 20, { filter: pb.filter('firm = {:f} && requested_by = {:u}', { f: user.firm, u: user.id }), sort: '-created' }),
    pb.collection('matters').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name,number,status,walled_users,deleted_at,deleted_by,purge_after,legal_hold,legal_hold_note,legal_hold_at,legal_hold_by', sort: 'name', batch: 500 }),
    pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name', batch: 500 }),
  ]);
  const name = new Map(people.map((p) => [p.id, p.name as string]));
  const seen = matters.filter((m) => !(m.walled_users || []).includes(user.id));
  const row = (m: any) => ({
    id: m.id, name: m.name, number: m.number, status: m.status,
    deleted_at: m.deleted_at || '', deleted_by: name.get(m.deleted_by) || '', purge_after: m.purge_after || '',
    legal_hold: m.legal_hold === true, legal_hold_note: m.legal_hold_note || '', legal_hold_at: m.legal_hold_at || '', legal_hold_by: name.get(m.legal_hold_by) || '',
  });
  return Response.json({
    graceDays: GRACE_DAYS,
    exports: exports.items.map(exportView),
    deleted: seen.filter((m) => m.status === 'deleted').map(row),
    matters: seen.filter((m) => m.status !== 'deleted').map(row),
    walled: matters.length - seen.length,
  });
});
