// Super admin second factor.
// GET  → {enrolled, email}
// POST {action:'enroll'}                 → {secret, uri, qr}  (new pending secret)
// POST {action:'confirm', code}          → {session, recovery_codes}  (first setup)
// POST {action:'verify', code|recovery}  → {session}
// POST {action:'reset'}                  → clears the authenticator (needs a live
//                                          platform session), e.g. for a new phone
// The platform session (12 h) goes in the x-platform-session header of every
// /api/os/platform/* call, next to the normal sign-in token.
import QRCode from 'qrcode';
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { requirePlatform, requirePlatformAccount } from '@/lib/os/platform';
import { hashRecovery, matchTotp, newRecoveryCodes, newTotpSecret, openSecret, otpauthUri, sealSecret, signPlatformSession } from '@/lib/os/totp';

// Wrong codes: 5 tries, then a 15-minute lock (per account, per server).
const failures = new Map<string, { n: number; until: number }>();
function checkLock(id: string) {
  const f = failures.get(id);
  if (f && f.until > Date.now()) throw new HttpError(429, 'Too many wrong codes. Try again in 15 minutes.');
}
function fail(id: string): never {
  const f = failures.get(id) || { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) { f.n = 0; f.until = Date.now() + 15 * 60 * 1000; }
  failures.set(id, f);
  throw new HttpError(401, 'That code is not right. Check the time on your phone and try again.');
}

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('enroll') }),
  z.object({ action: z.literal('confirm'), code: z.string().max(12) }),
  z.object({ action: z.literal('verify'), code: z.string().max(12).optional(), recovery: z.string().max(40).optional() }),
  z.object({ action: z.literal('reset') }),
]);

export const GET = handle(async (req: Request) => {
  const { full } = await requirePlatformAccount(req);
  return Response.json({ enrolled: !!full.totp_enabled, email: full.email });
});

export const POST = handle(async (req: Request) => {
  const { user, full } = await requirePlatformAccount(req);
  const b = Body.parse(await req.json().catch(() => ({})));
  const pb = await adminPb();

  if (b.action === 'enroll') {
    if (full.totp_enabled) throw new HttpError(409, 'Two-step verification is already set up');
    const secret = newTotpSecret();
    await pb.collection('users').update(user.id, { totp_pending: sealSecret(secret) });
    const uri = otpauthUri(secret, full.email);
    const qr = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return Response.json({ secret, uri, qr });
  }

  if (b.action === 'reset') {
    await requirePlatform(req);
    await pb.collection('users').update(user.id, { totp_enabled: false, totp_secret: '', totp_pending: '', totp_last_step: 0, recovery_hashes: [] });
    return Response.json({ ok: true });
  }

  checkLock(user.id);

  if (b.action === 'confirm') {
    if (full.totp_enabled) throw new HttpError(409, 'Two-step verification is already set up');
    if (!full.totp_pending) throw new HttpError(400, 'Start the setup again');
    const secret = openSecret(full.totp_pending);
    const step = matchTotp(secret, b.code);
    if (step === null) fail(user.id);
    const codes = newRecoveryCodes();
    const sealed = sealSecret(secret);
    await pb.collection('users').update(user.id, {
      totp_enabled: true, totp_secret: sealed, totp_pending: '', totp_last_step: step, recovery_hashes: codes.map(hashRecovery),
    });
    failures.delete(user.id);
    return Response.json({ session: signPlatformSession(user.id, sealed), recovery_codes: codes });
  }

  // verify
  if (!full.totp_enabled || !full.totp_secret) throw new HttpError(428, 'Set up two-step verification first');
  if (b.recovery) {
    const h = hashRecovery(b.recovery);
    const left: string[] = Array.isArray(full.recovery_hashes) ? full.recovery_hashes : [];
    if (!left.includes(h)) fail(user.id);
    await pb.collection('users').update(user.id, { recovery_hashes: left.filter((x) => x !== h) });
    failures.delete(user.id);
    return Response.json({ session: signPlatformSession(user.id, full.totp_secret), recovery_left: left.length - 1 });
  }
  const step = matchTotp(openSecret(full.totp_secret), b.code || '');
  // A code works once: reject a step at or before the last one used.
  if (step === null || step <= Number(full.totp_last_step || 0)) fail(user.id);
  await pb.collection('users').update(user.id, { totp_last_step: step });
  failures.delete(user.id);
  return Response.json({ session: signPlatformSession(user.id, full.totp_secret) });
});
