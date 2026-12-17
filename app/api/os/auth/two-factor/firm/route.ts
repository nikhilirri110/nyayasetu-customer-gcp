// Admin → People: two-step sign-in for the whole firm.
// GET                                → {required, people: {[userId]: boolean}}   (admins and partners)
// POST {action:'require', on}        → {required}   admins only; turning it on needs the admin's own two-step sign-in first
// POST {action:'reset', user}        → {ok}         admins only: clears a person's authenticator (lost phone).
//                                                   If the firm requires it they set it up again at next sign-in.
// Every change goes to the audit trail.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { requireSession } from '../../../tokens/_session';
import { ACCOUNT_ADMINS, requireRole } from '../../../library/_lib/server';
import { CLEARED, firmRequires, hasTwoFactor, loadUser } from '@/lib/os/two-factor';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('require'), on: z.boolean() }),
  z.object({ action: z.literal('reset'), user: z.string().regex(/^[a-z0-9]{1,30}$/) }),
]);

export const GET = handle(async (req: Request) => {
  const { user } = await requireSession(req);
  requireRole(user, ACCOUNT_ADMINS, 'Viewing sign-in security');
  const pb = await adminPb();
  const people = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,totp_enabled' });
  return Response.json({ required: await firmRequires(user.firm), people: Object.fromEntries(people.map((p) => [p.id, !!p.totp_enabled])) });
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireSession(req);
  if (user.role !== 'admin') throw new HttpError(403, 'Only an admin can change sign-in security');
  const b = Body.parse(await req.json().catch(() => ({})));
  const pb = await adminPb();

  if (b.action === 'require') {
    if (b.on && !hasTwoFactor(await loadUser(user.id))) throw new HttpError(409, 'Turn on two-step sign-in for yourself first, in Settings.');
    await pb.collection('firms').update(user.firm, { require_2fa: b.on });
    await audit({
      firm: user.firm, actor: user, type: 'firm.2fa_required',
      summary: b.on ? `${user.name} required two-step sign-in for everyone` : `${user.name} stopped requiring two-step sign-in`,
      detail: { on: b.on }, resourceType: 'firm', resourceId: user.firm,
    });
    return Response.json({ required: b.on });
  }

  // reset
  if (b.user === user.id) throw new HttpError(400, 'Change your own two-step sign-in in Settings');
  let target: any;
  try { target = await loadUser(b.user); } catch { throw new HttpError(404, 'Not found'); }
  if (target.firm !== user.firm) throw new HttpError(404, 'Not found');
  await pb.collection('users').update(target.id, CLEARED);
  await audit({
    firm: user.firm, actor: user, type: 'user.2fa_reset',
    summary: `${user.name} reset two-step sign-in for ${target.name || target.email}`,
    resourceType: 'user', resourceId: target.id,
  });
  return Response.json({ ok: true });
});
