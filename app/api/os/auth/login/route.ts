// POST /api/os/auth/login: the sign-in page's only way to a session.
//   {action:'password', email, password}        first step by password
//   {action:'email-code', otpId, code}          first step by emailed code
//     → {token, record}                          no second step due
//     → {pending, step:'code'|'setup', email}    second step due (no session yet)
//   {action:'verify', pending, code|recovery}   → {token, record, recovery_left?, platform_session?}
//   {action:'setup', pending}                   → {secret, uri, qr}  (firm requires it, first time)
//   {action:'setup-confirm', pending, code}     → {token, record, recovery_codes}
// The session token stays sealed inside `pending` until the second step passes
// (lib/os/two-factor.ts). Wrong passwords and codes are counted per person and
// per address here, because PocketBase does not rate-limit the app's own calls.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { signPlatformSession } from '@/lib/os/totp';
import {
  afterFirstFactor, assertCodeAllowed, beginSetup, checkSecondFactor, codeFailed, codeLimiter, confirmSetup, emailCodeFactor,
  failureLimiter, loadUser, openPending, passwordFactor, qrSvg, refreshSession, spendPending, tooMany,
} from '@/lib/os/two-factor';
import { clientIp, sameOriginOnly } from '../../addin/_shared';

const byIp = failureLimiter(30, 15 * 60_000);
const byAccount = failureLimiter(8, 15 * 60_000);

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('password'), email: z.string().trim().min(3).max(200), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal('email-code'), otpId: z.string().min(1).max(100), code: z.string().max(12) }),
  z.object({ action: z.literal('verify'), pending: z.string().max(4000), code: z.string().max(12).optional(), recovery: z.string().max(40).optional() }),
  z.object({ action: z.literal('setup'), pending: z.string().max(4000) }),
  z.object({ action: z.literal('setup-confirm'), pending: z.string().max(4000), code: z.string().max(12) }),
]);

export const POST = handle(async (req: Request) => {
  sameOriginOnly(req);
  const b = Body.parse(await req.json().catch(() => ({})));
  const ip = [`ip:${clientIp(req)}`];

  if (b.action === 'password' || b.action === 'email-code') {
    const acct = b.action === 'password' ? [`acct:${b.email.toLowerCase()}`] : [];
    const wait = Math.max(byIp.locked(ip), byAccount.locked(acct));
    if (wait) throw new HttpError(429, `Too many attempts. Try again in ${Math.max(1, Math.ceil(wait / 60))} minutes.`);
    const s = b.action === 'password' ? await passwordFactor(b.email, b.password) : await emailCodeFactor(b.otpId, b.code);
    if (!s) {
      byIp.fail(ip); byAccount.fail(acct);
      throw new HttpError(400, b.action === 'password' ? 'Email or password is incorrect.' : 'That code is wrong or has expired.');
    }
    byAccount.clear(acct);
    return Response.json(await afterFirstFactor(s, b.action === 'password' ? 'password' : 'email code'));
  }

  if (byIp.locked(ip)) throw tooMany(byIp.locked(ip));
  const p = openPending(b.pending, b.action === 'verify' ? 'code' : 'setup');
  assertCodeAllowed(p.u);
  const user = await loadUser(p.u);
  if (user.disabled) throw new HttpError(403, 'This account is not active');
  const pb = await adminPb();

  if (b.action === 'setup') {
    const s = beginSetup(user);
    await pb.collection('users').update(user.id, s.patch);
    return Response.json({ secret: s.secret, uri: s.uri, qr: await qrSvg(s.uri) });
  }

  if (b.action === 'setup-confirm') {
    const done = confirmSetup(user, b.code);
    if (!done) { byIp.fail(ip); codeFailed(user.id); }
    const session = await refreshSession(p.t);
    spendPending(p);
    await pb.collection('users').update(user.id, done.patch);
    codeLimiter.clear([`2fa:${user.id}`]);
    if (user.firm) await audit({ firm: user.firm, actor: user, type: 'user.2fa_on', summary: `${user.name} turned on two-step sign-in`, resourceType: 'user', resourceId: user.id });
    return Response.json({ ...session, recovery_codes: done.codes });
  }

  // verify
  const check = checkSecondFactor(user, { code: b.code, recovery: b.recovery });
  if (!check.ok) { byIp.fail(ip); codeFailed(user.id); }
  const session = await refreshSession(p.t);
  spendPending(p);
  await pb.collection('users').update(user.id, check.patch);
  codeLimiter.clear([`2fa:${user.id}`]);
  if (check.usedRecovery && user.firm) {
    await audit({ firm: user.firm, actor: user, type: 'user.2fa_recovery', summary: `${user.name} signed in with a recovery code (${check.recoveryLeft} left)`, resourceType: 'user', resourceId: user.id });
  }
  return Response.json({
    ...session,
    ...(check.recoveryLeft !== undefined ? { recovery_left: check.recoveryLeft } : {}),
    // The super admin passed the same authenticator here: spare them a second prompt on /platform.
    ...(user.platform_admin && !user.firm ? { platform_session: signPlatformSession(user.id, user.totp_secret) } : {}),
  });
});
