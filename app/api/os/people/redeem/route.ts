// Public: redeem a one-time account link.
// GET  /api/os/people/redeem?code= → {kind, email, name, role, firm}
// POST /api/os/people/redeem {code, name, password} → creates the account (invite)
//      or sets a new password (reset); the browser then signs in normally.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { nsRole } from '@/lib/os/ns-role';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { findLink, initialsOf } from '../_lib';

const ROLE_TITLE: Record<string, string> = { partner: 'Partner', associate: 'Associate', paralegal: 'Paralegal', knowledge: 'Knowledge lawyer', admin: 'Administrator' };

export const GET = handle(async (req: Request) => {
  const inv = await findLink(new URL(req.url).searchParams.get('code') || '');
  if (!inv) throw new HttpError(404, 'This link has expired or was already used');
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<any>(inv.firm);
  return Response.json({ kind: inv.kind, email: inv.email, name: inv.name, role: inv.role, firm: firm.name });
});

const Body = z.object({
  code: z.string().min(20).max(200),
  name: z.string().trim().min(1).max(300),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
});
// Nyaya Setu firm instances sign in with an emailed code first: the password is
// optional when joining (without one, the account gets a password nobody sees).
const CodeFirst = Body.extend({ password: z.string().min(10, 'Use at least 10 characters').max(200).optional().or(z.literal('')) });

export const POST = handle(async (req: Request) => {
  const codeFirst = nsRole() === 'instance';
  const parsed = (codeFirst ? CodeFirst : Body).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the form');
  const b = { ...parsed.data, password: parsed.data.password || randomBytes(32).toString('base64url') };
  const inv = await findLink(b.code);
  if (!inv) throw new HttpError(404, 'This link has expired or was already used');
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<any>(inv.firm, { fields: 'status' }).catch(() => null);
  if (!firm || firm.status === 'suspended' || firm.status === 'cancelled') throw new HttpError(403, 'This firm is not active. Contact CouncilGPT.');
  // A reset link never brings back a deactivated account (reactivation is the platform owner's call).
  if (inv.kind === 'reset') {
    const target = await pb.collection('users').getOne<any>(inv.user, { fields: 'disabled' }).catch(() => null);
    if (!target || target.disabled) throw new HttpError(403, 'This account is deactivated. Contact your firm administrator.');
  }
  // Claim the link first so a double submit cannot create two accounts.
  await pb.collection('invites').update(inv.id, { used: true, used_at: new Date().toISOString() });
  try {
    if (inv.kind === 'invite') {
      const rec = await pb.collection('users').create({
        email: inv.email, emailVisibility: true, verified: true, password: b.password, passwordConfirm: b.password,
        name: b.name, initials: initialsOf(b.name), firm: inv.firm, role: inv.role || 'associate', title: ROLE_TITLE[inv.role] || '', office: '', disabled: false,
      });
      await audit({ firm: inv.firm, actorType: 'user', actorLabel: b.name, type: 'people.joined', summary: `${b.name} <${inv.email}> accepted an invitation as ${inv.role}`, resourceType: 'user', resourceId: rec.id });
    } else {
      await pb.collection('users').update(inv.user, { password: b.password, passwordConfirm: b.password, name: b.name });
      await audit({ firm: inv.firm, actorType: 'user', actorLabel: b.name, type: 'people.password_set', summary: `${b.name} set a new password from a reset link`, resourceType: 'user', resourceId: inv.user });
    }
  } catch (e: any) {
    await pb.collection('invites').update(inv.id, { used: false, used_at: '' });
    const detail = e?.response?.data ? Object.values(e.response.data).map((x: any) => x?.message).filter(Boolean).join('; ') : '';
    throw new HttpError(400, detail || e?.message || 'Could not set up the account');
  }
  return Response.json({ email: inv.email });
});
