// Platform owner: people in a firm. Only here can anyone be added to a firm.
// POST  {name, email, role}                         → one-time invitation link (7 days), within seats
// PATCH {user, action: role|deactivate|reactivate|reset, role?} → account change (+ link for reactivate/reset)
// Every link is emailed to the person and also returned ({link, expires, emailed}).
// PATCH {invite, action: 'revoke'}                  → revoke an open link
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { assertEmailFree, assertSeat, requirePlatform } from '@/lib/os/platform';
import { emailAccountLink, issueAccountLink, linkOrigin, ROLES } from '../../../../people/_lib';

const ACTOR = { actorType: 'system' as const, actorLabel: 'CouncilGPT (platform)' };

async function loadFirm(id: string) {
  const pb = await adminPb();
  try { return await pb.collection('firms').getOne<any>(id); } catch { throw new HttpError(404, 'Firm not found'); }
}

const Add = z.object({
  name: z.string().trim().min(1).max(300),
  email: z.string().trim().toLowerCase().email().max(300),
  role: z.enum(ROLES),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await requirePlatform(req);
  const { id } = await ctx.params;
  const firm = await loadFirm(id);
  if (firm.status === 'suspended' || firm.status === 'cancelled') throw new HttpError(409, `${firm.name} is ${firm.status}. Reactivate the firm first.`);
  const parsed = Add.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the form');
  const b = parsed.data;
  const pb = await adminPb();
  await assertEmailFree(b.email, id);
  // A new link for the same person replaces the old one, so it does not take a second seat.
  const open = await pb.collection('invites').getList(1, 1, { filter: pb.filter('firm = {:f} && email = {:e} && kind = "invite" && used = false && revoked = false', { f: id, e: b.email }), fields: 'id' });
  if (!open.totalItems) await assertSeat(firm);
  const { code, expires, id: inviteId } = await issueAccountLink({ firm: id, kind: 'invite', email: b.email, name: b.name, role: b.role, by: user, hours: 24 * 7 });
  await audit({ firm: id, ...ACTOR, type: 'people.invited', summary: `CouncilGPT invited ${b.name} <${b.email}> as ${b.role}`, resourceType: 'invite', resourceId: inviteId });
  const link = `${linkOrigin(req)}/invite/${code}`;
  const mail = await emailAccountLink({ kind: 'invite', email: b.email, name: b.name, role: b.role, firmName: firm.name, link, expires, sentBy: 'CouncilGPT' });
  return Response.json({ link, expires, emailed: mail.sent });
});

const Change = z.union([
  z.object({ user: z.string().min(1).max(30), action: z.enum(['deactivate', 'reactivate', 'reset']) }),
  z.object({ user: z.string().min(1).max(30), action: z.literal('role'), role: z.enum(ROLES) }),
  z.object({ invite: z.string().min(1).max(30), action: z.literal('revoke') }),
]);

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user: me } = await requirePlatform(req);
  const { id } = await ctx.params;
  const firm = await loadFirm(id);
  const parsed = Change.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the request');
  const b = parsed.data;
  const pb = await adminPb();

  if ('invite' in b) {
    let inv: any;
    try { inv = await pb.collection('invites').getOne(b.invite); } catch { throw new HttpError(404, 'Not found'); }
    if (inv.firm !== id) throw new HttpError(404, 'Not found');
    await pb.collection('invites').update(inv.id, { revoked: true });
    await audit({ firm: id, ...ACTOR, type: 'people.link_revoked', summary: `CouncilGPT revoked the ${inv.kind === 'reset' ? 'reset link' : 'invitation'} for ${inv.email}`, resourceType: 'invite', resourceId: inv.id });
    return Response.json({ ok: true });
  }

  let target: any;
  try { target = await pb.collection('users').getOne(b.user); } catch { throw new HttpError(404, 'Not found'); }
  if (target.firm !== id) throw new HttpError(404, 'Not found');
  const otherAdmins = async () => (await pb.collection('users').getList(1, 1, { filter: pb.filter('firm = {:f} && role = "admin" && disabled = false && id != {:u}', { f: id, u: target.id }), fields: 'id' })).totalItems;

  if (b.action === 'role') {
    if (target.role === 'admin' && b.role !== 'admin' && !(await otherAdmins())) throw new HttpError(409, 'The firm needs at least one admin');
    await pb.collection('users').update(target.id, { role: b.role });
    await audit({ firm: id, ...ACTOR, type: 'people.role_changed', summary: `CouncilGPT changed ${target.name}: ${target.role} to ${b.role}`, resourceType: 'user', resourceId: target.id });
    return Response.json({ ok: true });
  }
  if (b.action === 'deactivate') {
    const pw = randomBytes(32).toString('base64url');
    await pb.collection('users').update(target.id, { disabled: true, suspended_with_firm: false, password: pw, passwordConfirm: pw });
    const tokens = await pb.collection('api_tokens').getFullList<any>({ filter: pb.filter('user = {:u} && revoked = false', { u: target.id }), fields: 'id' });
    for (const t of tokens) await pb.collection('api_tokens').update(t.id, { revoked: true });
    await audit({ firm: id, ...ACTOR, type: 'people.deactivated', summary: `CouncilGPT deactivated ${target.name} (signed out everywhere)`, resourceType: 'user', resourceId: target.id });
    return Response.json({ ok: true });
  }
  if (b.action === 'reactivate') {
    if (firm.status === 'suspended' || firm.status === 'cancelled') throw new HttpError(409, `${firm.name} is ${firm.status}. Reactivate the firm first.`);
    if (target.disabled) await assertSeat(firm);
    await pb.collection('users').update(target.id, { disabled: false, suspended_with_firm: false });
  }
  const { code, expires } = await issueAccountLink({ firm: id, kind: 'reset', email: target.email, name: target.name, user: target.id, by: me, hours: 24 });
  await audit({ firm: id, ...ACTOR, type: b.action === 'reactivate' ? 'people.reactivated' : 'people.reset_link', summary: `CouncilGPT ${b.action === 'reactivate' ? 'reactivated' : 'issued a password reset link for'} ${target.name}`, resourceType: 'user', resourceId: target.id });
  const link = `${linkOrigin(req)}/invite/${code}`;
  const mail = await emailAccountLink({ kind: b.action === 'reactivate' ? 'reactivate' : 'reset', email: target.email, name: target.name, firmName: firm.name, link, expires, sentBy: 'CouncilGPT' });
  return Response.json({ link, expires, emailed: mail.sent });
});
