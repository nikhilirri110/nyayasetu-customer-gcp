// POST /api/os/tokens/profile — the lawyer's own profile and password.
//   {name?, title?}                    → update display name / title (initials recomputed)
//   {current_password, new_password}   → change password (current password verified first).
//                                        Returns a fresh session ({token, record}): the old one ends with the
//                                        old password, and two-step sign-in does not ask again for someone
//                                        who is already signed in and just proved the current password.
import { z } from 'zod';
import { codeLimiter, passwordFactor } from '@/lib/os/two-factor';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { requireSession } from '../_session';

const Body = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  title: z.string().trim().max(160).optional(),
  current_password: z.string().max(200).optional(),
  new_password: z.string().min(10, 'Use at least 10 characters').max(200).optional(),
});

function initialsOf(name: string) {
  const p = name.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, '')).filter(Boolean);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

export const POST = handle(async (req: Request) => {
  const { user } = await requireSession(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();

  if (b.new_password !== undefined) {
    if (!b.current_password) throw new HttpError(400, 'Enter your current password');
    // The app signs in as itself here, so PocketBase's guest limits do not apply: count wrong tries.
    const key = [`pw:${user.id}`];
    if (codeLimiter.locked(key)) throw new HttpError(429, 'Too many wrong passwords. Try again in 15 minutes.');
    if (!await passwordFactor(user.email, b.current_password)) { codeLimiter.fail(key); throw new HttpError(400, 'Current password is incorrect'); }
    if (b.current_password === b.new_password) throw new HttpError(400, 'Choose a different password');
    await pb.collection('users').update(user.id, { password: b.new_password, passwordConfirm: b.new_password });
    await audit({ firm: user.firm, actor: user, type: 'user.password', summary: `${user.name} changed their password` });
    const session = await passwordFactor(user.email, b.new_password);
    return Response.json({ ok: true, reauth: true, ...(session || {}) });
  }

  const patch: Record<string, string> = {};
  if (b.name !== undefined && b.name !== user.name) { patch.name = b.name; patch.initials = initialsOf(b.name); }
  if (b.title !== undefined && b.title !== user.title) patch.title = b.title;
  if (!Object.keys(patch).length) return Response.json({ ok: true, user: { name: user.name, title: user.title, initials: user.initials } });
  const rec = await pb.collection('users').update(user.id, patch);
  await audit({ firm: user.firm, actor: { ...user, name: rec.name }, type: 'user.profile', summary: `${rec.name} updated their profile`, detail: { fields: Object.keys(patch) } });
  return Response.json({ ok: true, user: { name: rec.name, title: rec.title, initials: rec.initials } });
});
