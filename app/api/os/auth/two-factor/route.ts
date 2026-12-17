// Settings → Two-step sign-in, for the signed-in lawyer.
// GET                                   → {enabled, required, recovery_left}
// POST {action:'enroll', code?|recovery?} → {secret, uri, qr}  (a code is needed when already on: new phone)
// POST {action:'confirm', code}          → {recovery_codes}     (shown once)
// POST {action:'recovery', code}         → {recovery_codes}     (new set, old ones stop working)
// POST {action:'disable', code|recovery} → {ok}                 (not while the firm requires it)
// The secret is returned only by enroll, for the QR code; it is never sent again.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { requireSession } from '../../tokens/_session';
import { hashRecovery, newRecoveryCodes } from '@/lib/os/totp';
import {
  assertCodeAllowed, beginSetup, checkSecondFactor, CLEARED, codeFailed, codeLimiter, confirmSetup, firmRequires, hasTwoFactor, loadUser, qrSvg,
} from '@/lib/os/two-factor';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('enroll'), code: z.string().max(12).optional(), recovery: z.string().max(40).optional() }),
  z.object({ action: z.literal('confirm'), code: z.string().max(12) }),
  z.object({ action: z.literal('recovery'), code: z.string().max(12) }),
  z.object({ action: z.literal('disable'), code: z.string().max(12).optional(), recovery: z.string().max(40).optional() }),
]);

async function me(req: Request) {
  const { user } = await requireSession(req);
  const full = await loadUser(user.id);
  if (full.platform_admin && !full.firm) throw new HttpError(409, 'Manage the super admin authenticator under Platform, Security');
  return { user, full };
}

export const GET = handle(async (req: Request) => {
  const { full } = await me(req);
  return Response.json({
    enabled: hasTwoFactor(full),
    required: await firmRequires(full.firm),
    recovery_left: Array.isArray(full.recovery_hashes) ? full.recovery_hashes.length : 0,
  });
});

export const POST = handle(async (req: Request) => {
  const { user, full } = await me(req);
  const b = Body.parse(await req.json().catch(() => ({})));
  const pb = await adminPb();
  const on = hasTwoFactor(full);
  assertCodeAllowed(user.id);

  /** The current code (or a recovery code) proves it is really them. */
  const prove = async (input: { code?: string; recovery?: string }) => {
    const c = checkSecondFactor(full, input);
    if (!c.ok) codeFailed(user.id);
    await pb.collection('users').update(user.id, c.patch);
    codeLimiter.clear([`2fa:${user.id}`]);
  };

  if (b.action === 'enroll') {
    if (on) await prove(b);
    const s = beginSetup(full);
    await pb.collection('users').update(user.id, s.patch);
    return Response.json({ secret: s.secret, uri: s.uri, qr: await qrSvg(s.uri) });
  }

  if (b.action === 'confirm') {
    if (!full.totp_pending) throw new HttpError(400, 'Start the setup again');
    const done = confirmSetup(full, b.code);
    if (!done) codeFailed(user.id);
    await pb.collection('users').update(user.id, done.patch);
    codeLimiter.clear([`2fa:${user.id}`]);
    await audit({ firm: user.firm, actor: user, type: on ? 'user.2fa_changed' : 'user.2fa_on', summary: on ? `${user.name} moved two-step sign-in to a new authenticator` : `${user.name} turned on two-step sign-in`, resourceType: 'user', resourceId: user.id });
    return Response.json({ recovery_codes: done.codes });
  }

  if (!on) throw new HttpError(409, 'Two-step sign-in is off');

  if (b.action === 'recovery') {
    await prove({ code: b.code });
    const codes = newRecoveryCodes();
    await pb.collection('users').update(user.id, { recovery_hashes: codes.map(hashRecovery) });
    await audit({ firm: user.firm, actor: user, type: 'user.2fa_recovery_new', summary: `${user.name} made new recovery codes`, resourceType: 'user', resourceId: user.id });
    return Response.json({ recovery_codes: codes });
  }

  // disable
  if (await firmRequires(full.firm)) throw new HttpError(409, 'Your firm requires two-step sign-in. To use a new phone, set it up again instead.');
  await prove(b);
  await pb.collection('users').update(user.id, CLEARED);
  await audit({ firm: user.firm, actor: user, type: 'user.2fa_off', summary: `${user.name} turned off two-step sign-in`, resourceType: 'user', resourceId: user.id });
  return Response.json({ ok: true });
});
