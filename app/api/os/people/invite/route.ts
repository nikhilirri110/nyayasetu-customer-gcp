// POST   /api/os/people/invite: closed. Only the platform owner adds people to a
//        firm (/api/os/platform/firms/:id/people), within the firm's seats.
// DELETE /api/os/people/invite?id= — revoke an open invite or reset link.
import { requireUser, adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { ACCOUNT_ADMINS, requireRole } from '../../library/_lib/server';

export const POST = handle(async (req: Request) => {
  await requireUser(req);
  throw new HttpError(403, 'People are added by CouncilGPT. Ask your Nyaya Setu contact to add someone.');
});

export const DELETE = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  requireRole(user, ACCOUNT_ADMINS, 'Revoking an invite');
  const id = new URL(req.url).searchParams.get('id') || '';
  const pb = await adminPb();
  let inv: any;
  try { inv = await pb.collection('invites').getOne(id); } catch { throw new HttpError(404, 'Not found'); }
  if (inv.firm !== user.firm) throw new HttpError(404, 'Not found');
  await pb.collection('invites').update(id, { revoked: true });
  await audit({ firm: user.firm, actor: user, type: 'people.link_revoked', summary: `Revoked ${inv.kind === 'reset' ? 'reset link' : 'invite'} for ${inv.email}`, resourceType: 'invite', resourceId: id });
  return Response.json({ ok: true });
});
