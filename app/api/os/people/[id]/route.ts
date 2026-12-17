// POST /api/os/people/:id — account admin actions on a firm user:
//   {action:'role', role}  change role (admins only)
//   {action:'deactivate'}  lock the account: users.disabled=true (the users
//                          authRule refuses sign-in and session refresh), a
//                          random password (invalidates live sessions), all
//                          integration tokens revoked and every phone signed
//                          out of push notices. Matter teams are kept so
//                          reactivation restores access unchanged.
//   {action:'reactivate'}  closed here: bringing someone back takes a seat, so
//                          only the platform owner does it
//   {action:'reset'}       admins only, active accounts only: a one-time
//                          set-password link (24 h) emailed to the person. The
//                          link is never returned ({expires, emailed}); if the
//                          email fails, the platform owner can issue one.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { requireUser, adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { ACCOUNT_ADMINS, requireRole } from '../../library/_lib/server';
import { emailAccountLink, issueAccountLink, linkOrigin, ROLES } from '../_lib';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('role'), role: z.enum(ROLES) }),
  z.object({ action: z.literal('deactivate') }),
  z.object({ action: z.literal('reactivate') }),
  z.object({ action: z.literal('reset') }),
]);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  requireRole(user, ACCOUNT_ADMINS, 'Managing accounts');
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  let target: any;
  try { target = await pb.collection('users').getOne(id); } catch { throw new HttpError(404, 'Not found'); }
  if (target.firm !== user.firm) throw new HttpError(404, 'Not found');
  const touchesAdmin = target.role === 'admin' || (b.action === 'role' && b.role === 'admin');
  if (touchesAdmin && user.role !== 'admin') throw new HttpError(403, 'Only an admin can change an admin account');
  // A reset link or a new role is a way into someone else's matters: admins only.
  if ((b.action === 'role' || b.action === 'reset') && user.role !== 'admin') throw new HttpError(403, b.action === 'role' ? 'Only an admin can change roles' : 'Only an admin can reset a password');

  const lastAdmin = async () => {
    const admins = await pb.collection('users').getList(1, 1, { filter: pb.filter('firm = {:f} && role = "admin" && disabled = false && id != {:id}', { f: user.firm, id }), fields: 'id' });
    return admins.totalItems === 0;
  };

  if (b.action === 'role') {
    if (target.role === 'admin' && b.role !== 'admin' && await lastAdmin()) throw new HttpError(409, 'The firm needs at least one admin');
    await pb.collection('users').update(id, { role: b.role });
    await audit({ firm: user.firm, actor: user, type: 'people.role_changed', summary: `${target.name}: ${target.role} → ${b.role}`, resourceType: 'user', resourceId: id });
    return Response.json({ ok: true });
  }
  if (b.action === 'deactivate') {
    if (id === user.id) throw new HttpError(409, 'You cannot deactivate yourself');
    if (target.role === 'admin' && await lastAdmin()) throw new HttpError(409, 'The firm needs at least one admin');
    const pw = randomBytes(32).toString('base64url');
    await pb.collection('users').update(id, { disabled: true, password: pw, passwordConfirm: pw });
    const tokens = await pb.collection('api_tokens').getFullList<any>({ filter: pb.filter('user = {:u} && revoked = false', { u: id }), fields: 'id' });
    for (const t of tokens) await pb.collection('api_tokens').update(t.id, { revoked: true });
    const links = await pb.collection('invites').getFullList<any>({ filter: pb.filter('email = {:e} && used = false && revoked = false', { e: target.email }), fields: 'id' });
    for (const l of links) await pb.collection('invites').update(l.id, { revoked: true });
    const phones = await pb.collection('devices').getFullList<any>({ filter: pb.filter('user = {:u}', { u: id }), fields: 'id' });
    for (const d of phones) { try { await pb.collection('devices').delete(d.id); } catch { /* already gone */ } }
    await audit({
      firm: user.firm, actor: user, type: 'people.deactivated', resourceType: 'user', resourceId: id,
      summary: `Deactivated ${target.name} (sessions ended, ${tokens.length} integration token(s) revoked, ${phones.length} phone(s) signed out)`,
      detail: { tokens_revoked: tokens.length, devices_removed: phones.length },
    });
    return Response.json({ ok: true });
  }
  if (b.action === 'reactivate') throw new HttpError(403, 'People are added back by CouncilGPT. Ask your Nyaya Setu contact.');
  // reset → a one-time set-password link, emailed to the account holder only
  if (target.disabled) throw new HttpError(409, 'This account is deactivated. Ask your Nyaya Setu contact to reactivate it.');
  const { code, expires } = await issueAccountLink({ firm: user.firm, kind: 'reset', email: target.email, name: target.name, user: id, by: user, hours: 24 });
  let firmName = 'your firm';
  try { firmName = (await pb.collection('firms').getOne<any>(user.firm, { fields: 'name' })).name || firmName; } catch { /* keep the generic name */ }
  const link = `${linkOrigin(req)}/invite/${code}`;
  const mail = await emailAccountLink({ kind: 'reset', email: target.email, name: target.name, firmName, link, expires, sentBy: user.name || 'Your firm administrator' });
  await audit({
    firm: user.firm, actor: user, type: 'people.reset_link', resourceType: 'user', resourceId: id,
    summary: `${user.name} issued a password reset link for ${target.name} (${mail.sent ? 'emailed to them' : 'email failed'})`,
  });
  return Response.json({ expires, emailed: mail.sent });
});
