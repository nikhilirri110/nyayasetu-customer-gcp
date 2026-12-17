// POST /api/os/addin/exchange — trade a pairing code (or a Nyaya Setu sign-in)
// for a 60-day add-in token. Body: { code, host } | { email, password, otp?, host }.
// A PocketBase session bearer with no code also works (already signed in).
// Two-step sign-in: the pairing code and the session were made by someone
// already past it. Email and password also need the authenticator code (or a
// recovery code) in `otp`; without it the answer is 401 with two_factor: true.
// Someone whose firm requires it but who has not set it up yet must pair with a code.
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { assertCodeAllowed, checkSecondFactor, codeFailed, codeLimiter, firmRequires, loadUser, passwordFactor, stepFor } from '@/lib/os/two-factor';
import { accountUsable, issueToken, redeemCode } from '@/lib/os/tokens';
import type { UserRecord } from '@/lib/os/types';
import { ADDIN_NAMES, clientIp, failureLimiter, hostOf, sameOriginOnly } from '../_shared';

// Wrong codes and passwords: 20 per address and 5 per account every 15 minutes, then locked until the window ends.
const byIp = failureLimiter(20, 15 * 60_000);
const byAccount = failureLimiter(5, 15 * 60_000);

export const POST = handle(async (req: Request) => {
  sameOriginOnly(req);
  const body = await req.json().catch(() => ({} as any));
  const host = hostOf(body.host);
  const ip = [`ip:${clientIp(req)}`];
  const account = typeof body.email === 'string' ? [`acct:${body.email.trim().toLowerCase()}`] : [];
  const wait = Math.max(byIp.locked(ip), byAccount.locked(account));
  if (wait) {
    console.warn('[addin] exchange locked', ip[0], account[0] || '');
    throw new HttpError(429, `Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? 's' : ''}.`);
  }
  let user: UserRecord;
  let via: string;

  if (typeof body.code === 'string' && body.code.trim()) {
    const flat = body.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (flat.length !== 8) throw new HttpError(400, 'Codes have 8 characters, like ABCD-2345');
    const hit = await redeemCode(`${flat.slice(0, 4)}-${flat.slice(4)}`, 'addin');
    if (!hit) { byIp.fail(ip); throw new HttpError(401, 'That code is wrong, used or expired. Generate a new one in Settings.'); }
    user = hit.user;
    via = 'pairing code';
  } else if (typeof body.email === 'string' && typeof body.password === 'string') {
    const s = await passwordFactor(body.email, body.password);
    if (!s) {
      byIp.fail(ip); byAccount.fail(account);
      throw new HttpError(401, 'Email or password is incorrect');
    }
    byAccount.clear(account);
    user = s.record as unknown as UserRecord;
    via = 'password';
    const full = await loadUser(user.id);
    const step = stepFor(full, { require_2fa: await firmRequires(full.firm) });
    if (step === 'setup') throw new HttpError(403, 'Your firm requires two-step sign-in. Set it up in Nyaya Setu, then pair with a code from Settings.');
    if (step === 'code') {
      const otp = typeof body.otp === 'string' ? body.otp.trim() : '';
      if (!otp) return Response.json({ error: 'Enter the 6-digit code from your authenticator app.', two_factor: true }, { status: 401 });
      assertCodeAllowed(user.id);
      const check = checkSecondFactor(full, /^\d{6}$/.test(otp.replace(/\s+/g, '')) ? { code: otp } : { recovery: otp });
      if (!check.ok) { byIp.fail(ip); codeFailed(user.id); }
      await (await adminPb()).collection('users').update(user.id, check.patch);
      codeLimiter.clear([`2fa:${user.id}`]);
      via = 'password and authenticator code';
    }
  } else {
    const auth = req.headers.get('authorization') || '';
    if (!auth || /Bearer\s+cgpt_/i.test(auth)) throw new HttpError(400, 'Enter your pairing code');
    user = (await requireUser(req)).user;
    via = 'session';
  }

  if (!await accountUsable(user)) throw new HttpError(403, 'This account or firm is not active');
  const t = await issueToken(user, { name: ADDIN_NAMES[host], kind: 'addin', days: 60, client: host });
  await audit({
    firm: user.firm, actor: user, actorType: 'integration', actorLabel: `${user.name} · ${ADDIN_NAMES[host]}`,
    type: 'integration.paired', summary: `${user.name} connected the ${ADDIN_NAMES[host]} (${via})`,
    resourceType: 'api_token', resourceId: t.id,
  });
  return Response.json({
    token: t.token, expires: t.expires,
    user: { id: user.id, name: user.name, email: user.email, role: user.role, initials: user.initials },
  });
});
