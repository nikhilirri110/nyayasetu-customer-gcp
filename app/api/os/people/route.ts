// GET /api/os/people — firm accounts (with status) and, for account admins, open links.
import { requireUser, adminPb, handle } from '@/lib/os/server';
import { ACCOUNT_ADMINS } from '../library/_lib/server';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const pb = await adminPb();
  const users = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), sort: 'name', fields: 'id,name,email,role,title,office,initials,disabled,created' });
  const canManage = ACCOUNT_ADMINS.includes(user.role);
  let invites: any[] = [];
  if (canManage) {
    const now = new Date().toISOString().replace('T', ' ');
    invites = (await pb.collection('invites').getFullList<any>({
      filter: pb.filter('firm = {:f} && used = false && revoked = false && expires > {:now}', { f: user.firm, now }), sort: '-created', expand: 'invited_by',
    })).map((i) => ({ id: i.id, kind: i.kind, email: i.email, name: i.name, role: i.role, user: i.user, expires: i.expires, created: i.created, invitedBy: i.expand?.invited_by?.name || '' }));
  }
  const firm = await pb.collection('firms').getOne<any>(user.firm, { fields: 'seats,plan,status' }).catch(() => null);
  return Response.json({ users, invites, canManage, me: user.id, seats: Number(firm?.seats || 0), plan: firm?.plan || '' });
});
