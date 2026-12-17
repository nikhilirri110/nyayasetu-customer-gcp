import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Two-step sign-in for lawyers (launch blocker 7): TOTP checks, recovery codes,
// the pending sign-in ticket that holds the session back, the firm switch, and
// the add-in exchange.
const state = vi.hoisted(() => ({
  users: {} as Record<string, any>,
  firms: {} as Record<string, any>,
  passwords: {} as Record<string, string>,
  audits: [] as any[],
  me: null as any,
}));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  const col = (name: string) => {
    const table = name === 'firms' ? state.firms : state.users;
    return {
      getOne: async (id: string) => { const r = table[id]; if (!r) throw Object.assign(new Error('missing'), { status: 404 }); return { ...r }; },
      getFullList: async () => Object.values(state.users).filter((u: any) => u.firm === state.me?.firm),
      update: async (id: string, v: any) => { table[id] = { ...table[id], ...v }; return table[id]; },
    };
  };
  return {
    ...real,
    adminPb: async () => ({ authStore: { token: 'su-token', record: { id: 'su' } }, collection: col, filter: (s: string) => s }),
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    audit: async (e: any) => { state.audits.push(e); return {}; },
  };
});

// PocketBase as seen by the app: password, email code and refresh.
vi.mock('pocketbase', () => {
  class FakePB {
    authStore = { token: '', record: null as any, save(t: string, r: any) { this.token = t; this.record = r; } };
    autoCancellation() {}
    collection() {
      const store = this.authStore;
      return {
        authWithPassword: async (email: string, pw: string) => {
          const u: any = Object.values(state.users).find((x: any) => x.email === email);
          if (!u || state.passwords[u.id] !== pw) throw Object.assign(new Error('Failed to authenticate.'), { status: 400 });
          return { token: `tok-${u.id}`, record: { id: u.id, email: u.email } };
        },
        authWithOTP: async (otpId: string, code: string) => {
          const u: any = state.users[otpId];
          if (!u || code !== '424242') throw Object.assign(new Error('bad'), { status: 400 });
          return { token: `tok-${u.id}`, record: { id: u.id, email: u.email } };
        },
        authRefresh: async () => {
          const id = String(store.token).replace(/^tok-/, '');
          if (!state.users[id]) throw Object.assign(new Error('expired'), { status: 401 });
          return { token: `tok-${id}-fresh`, record: { id, email: state.users[id].email } };
        },
      };
    }
  }
  return { default: FakePB };
});

import { currentStep, hashRecovery, newRecoveryCodes, newTotpSecret, totpAt } from '@/lib/os/totp';
import { checkSecondFactor, confirmSetup, openPending, openTotp, sealPending, sealTotp, spendPending, stepFor } from '@/lib/os/two-factor';
import { POST as LOGIN } from '@/app/api/os/auth/login/route';
import { POST as FIRM } from '@/app/api/os/auth/two-factor/firm/route';
import { GET as STATUS, POST as SELF } from '@/app/api/os/auth/two-factor/route';
import { POST as EXCHANGE } from '@/app/api/os/addin/exchange/route';

vi.mock('@/lib/os/tokens', () => ({
  accountUsable: async () => true,
  issueToken: async () => ({ id: 't1', token: 'cgpt_addin', expires: '2026-12-01' }),
  redeemCode: async () => null,
}));

beforeAll(() => { process.env.CONNECTOR_ENC_KEY = 'a'.repeat(64); });

const post = async (fn: (r: Request) => Promise<Response>, url: string, body: unknown, ip = '10.0.0.1') => {
  const res = await fn(new Request(`http://localhost${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() as any };
};
const login = (body: unknown, ip?: string) => post(LOGIN, '/api/os/auth/login', body, ip);

/** A lawyer with an authenticator already set up. */
function withTotp(id: string, firm = 'f1', extra: Record<string, unknown> = {}) {
  const secret = newTotpSecret();
  const codes = newRecoveryCodes();
  state.users[id] = {
    id, email: `${id}@firm.com`, name: id.toUpperCase(), firm, role: 'associate', disabled: false,
    totp_enabled: true, totp_secret: sealTotp(secret, id), totp_last_step: 0, recovery_hashes: codes.map(hashRecovery), ...extra,
  };
  state.passwords[id] = 'right-password';
  return { secret, codes };
}
function plain(id: string, firm = 'f1', role = 'associate') {
  state.users[id] = { id, email: `${id}@firm.com`, name: id.toUpperCase(), firm, role, disabled: false, totp_enabled: false, totp_secret: '', recovery_hashes: [] };
  state.passwords[id] = 'right-password';
}

beforeEach(() => {
  state.users = {};
  state.passwords = {};
  state.firms = { f1: { id: 'f1', require_2fa: false }, f2: { id: 'f2', require_2fa: true } };
  state.audits = [];
  state.me = null;
});

describe('TOTP verify', () => {
  it('matches the RFC 6238 SHA-1 test vector', () => {
    // Secret "12345678901234567890", T = 59 s: 94287082 (8 digits) -> 287082.
    expect(totpAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)).toBe('287082');
  });

  it('accepts the current code once, one step of drift, and nothing older', () => {
    const { secret } = withTotp('u1');
    const u = state.users.u1;
    const now = Date.now();
    const s = currentStep(now);
    const ok = checkSecondFactor(u, { code: totpAt(secret, s) }, now);
    expect(ok).toMatchObject({ ok: true, patch: { totp_last_step: s } });
    // Same code again: replay.
    expect(checkSecondFactor({ ...u, totp_last_step: s }, { code: totpAt(secret, s) }, now).ok).toBe(false);
    expect(checkSecondFactor(u, { code: totpAt(secret, s - 1) }, now).ok).toBe(true);
    expect(checkSecondFactor(u, { code: totpAt(secret, s - 3) }, now).ok).toBe(false);
    expect(checkSecondFactor(u, { code: '12345' }, now).ok).toBe(false);
  });

  it('seals the secret for one person only', () => {
    const sealed = sealTotp('JBSWY3DPEHPK3PXP', 'u1');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(openTotp(sealed, 'u1')).toBe('JBSWY3DPEHPK3PXP');
    expect(() => openTotp(sealed, 'u2')).toThrow();
  });
});

describe('recovery codes', () => {
  it('makes 10 distinct codes, each working once, any case', () => {
    const { codes } = withTotp('u1');
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    const u = state.users.u1;
    const r = checkSecondFactor(u, { recovery: ` ${codes[3].toUpperCase()} ` });
    expect(r).toMatchObject({ ok: true, recoveryLeft: 9, usedRecovery: true });
    const after = { ...u, ...(r as any).patch };
    expect(checkSecondFactor(after, { recovery: codes[3] }).ok).toBe(false);
    expect(checkSecondFactor(after, { recovery: 'aaaaa-bbbbb' }).ok).toBe(false);
  });

  it('stores only hashes', () => {
    const { codes } = withTotp('u1');
    expect(JSON.stringify(state.users.u1)).not.toContain(codes[0]);
  });
});

describe('pending sign-in', () => {
  it('holds the session token sealed, expires, and works once', () => {
    const t = sealPending('u1', 'tok-secret-session', 'code', 'password');
    expect(t).not.toContain('tok-secret-session');
    const p = openPending(t, 'code');
    expect(p.t).toBe('tok-secret-session');
    expect(() => openPending(t, 'code', Date.now() + 11 * 60_000)).toThrow(/timed out/);
    expect(() => openPending(t.slice(0, -3) + 'AAA', 'code')).toThrow(/timed out/);
    expect(() => openPending(t, 'setup')).toThrow();
    spendPending(p);
    expect(() => openPending(t, 'code')).toThrow(/timed out/);
  });

  it('signs in at once when two-step sign-in does not apply', async () => {
    plain('p1');
    const r = await login({ action: 'password', email: 'p1@firm.com', password: 'right-password' });
    expect(r.status).toBe(200);
    expect(r.json.token).toBe('tok-p1');
  });

  it('gives no session until the authenticator code, then hands it over once', async () => {
    const { secret } = withTotp('u2');
    const first = await login({ action: 'password', email: 'u2@firm.com', password: 'right-password' });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ step: 'code', email: 'u2@firm.com' });
    expect(first.json.token).toBeUndefined();
    expect(JSON.stringify(first.json)).not.toContain('tok-u2');

    const wrong = await login({ action: 'verify', pending: first.json.pending, code: '000000' });
    expect(wrong.status).toBe(401);

    const ok = await login({ action: 'verify', pending: first.json.pending, code: totpAt(secret, currentStep()) });
    expect(ok.status).toBe(200);
    expect(ok.json.token).toBe('tok-u2-fresh');
    expect(state.users.u2.totp_last_step).toBe(currentStep());

    const again = await login({ action: 'verify', pending: first.json.pending, code: totpAt(secret, currentStep()) });
    expect(again.status).toBe(401);
  });

  it('works after an emailed code too, and with a recovery code', async () => {
    const { codes } = withTotp('u3');
    const first = await login({ action: 'email-code', otpId: 'u3', code: '424242' });
    expect(first.json.step).toBe('code');
    const ok = await login({ action: 'verify', pending: first.json.pending, recovery: codes[0] });
    expect(ok.status).toBe(200);
    expect(ok.json.recovery_left).toBe(9);
    expect(state.audits.map((a) => a.type)).toContain('user.2fa_recovery');
  });

  it('locks a person out after 5 wrong codes', async () => {
    const { secret } = withTotp('u4');
    const first = await login({ action: 'password', email: 'u4@firm.com', password: 'right-password' });
    for (let i = 0; i < 5; i++) expect((await login({ action: 'verify', pending: first.json.pending, code: '000000' }, `10.0.1.${i}`)).status).toBe(401);
    const locked = await login({ action: 'verify', pending: first.json.pending, code: totpAt(secret, currentStep()) }, '10.0.2.1');
    expect(locked.status).toBe(429);
  });

  it('refuses a wrong password without saying more', async () => {
    withTotp('u5');
    const r = await login({ action: 'password', email: 'u5@firm.com', password: 'nope' });
    expect(r.status).toBe(400);
    expect(r.json.pending).toBeUndefined();
  });
});

describe('firm requirement', () => {
  it('asks for setup when the firm requires it and the person has none', () => {
    expect(stepFor({ id: 'x' }, { require_2fa: true })).toBe('setup');
    expect(stepFor({ id: 'x' }, { require_2fa: false })).toBeNull();
    expect(stepFor({ id: 'x', totp_enabled: true, totp_secret: 'tf1.x' }, null)).toBe('code');
  });

  it('walks a first-time setup at sign-in before any session', async () => {
    plain('n1', 'f2');
    const first = await login({ action: 'password', email: 'n1@firm.com', password: 'right-password' });
    expect(first.json).toMatchObject({ step: 'setup' });
    expect(first.json.token).toBeUndefined();
    // A setup ticket is not a code ticket.
    expect((await login({ action: 'verify', pending: first.json.pending, code: '000000' })).status).toBe(400);

    const setup = await login({ action: 'setup', pending: first.json.pending });
    expect(setup.json.qr).toContain('<svg');
    expect(state.users.n1.totp_pending).toMatch(/^tf1\./);
    expect(state.users.n1.totp_pending).not.toContain(setup.json.secret);

    const done = await login({ action: 'setup-confirm', pending: first.json.pending, code: totpAt(setup.json.secret, currentStep()) });
    expect(done.status).toBe(200);
    expect(done.json.token).toBe('tok-n1-fresh');
    expect(done.json.recovery_codes).toHaveLength(10);
    expect(state.users.n1.totp_enabled).toBe(true);
    expect(state.users.n1.totp_pending).toBe('');
  });

  it('confirmSetup needs a right code', () => {
    const u = { id: 'z', totp_pending: sealTotp('JBSWY3DPEHPK3PXP', 'z') };
    expect(confirmSetup(u, '000000', 90_000)).toBeNull();
    expect(confirmSetup(u, totpAt('JBSWY3DPEHPK3PXP', 3), 90_000)?.codes).toHaveLength(10);
  });

  it('only an admin with two-step sign-in can require it, and it is audit logged', async () => {
    plain('ad1', 'f1', 'admin');
    state.me = state.users.ad1;
    expect((await post(FIRM, '/api/os/auth/two-factor/firm', { action: 'require', on: true })).status).toBe(409);
    withTotp('ad1', 'f1', { role: 'admin' });
    state.me = state.users.ad1;
    const r = await post(FIRM, '/api/os/auth/two-factor/firm', { action: 'require', on: true });
    expect(r.status).toBe(200);
    expect(state.firms.f1.require_2fa).toBe(true);
    expect(state.audits.at(-1)).toMatchObject({ type: 'firm.2fa_required', firm: 'f1' });

    plain('pa1', 'f1', 'partner');
    state.me = state.users.pa1;
    expect((await post(FIRM, '/api/os/auth/two-factor/firm', { action: 'require', on: false })).status).toBe(403);
  });

  it('an admin resets a colleague, never someone in another firm', async () => {
    withTotp('ad2', 'f1', { role: 'admin' });
    withTotp('col1', 'f1');
    withTotp('other1', 'f2');
    state.me = state.users.ad2;
    const r = await post(FIRM, '/api/os/auth/two-factor/firm', { action: 'reset', user: 'col1' });
    expect(r.status).toBe(200);
    expect(state.users.col1).toMatchObject({ totp_enabled: false, totp_secret: '', recovery_hashes: [] });
    expect(state.audits.at(-1)).toMatchObject({ type: 'user.2fa_reset', resourceId: 'col1' });
    expect((await post(FIRM, '/api/os/auth/two-factor/firm', { action: 'reset', user: 'other1' })).status).toBe(404);
    expect(state.users.other1.totp_enabled).toBe(true);
  });

  it('a lawyer cannot turn it off while the firm requires it, and needs a code otherwise', async () => {
    const { secret } = withTotp('r1', 'f2');
    state.me = state.users.r1;
    expect((await post(SELF, '/api/os/auth/two-factor', { action: 'disable', code: totpAt(secret, currentStep()) })).status).toBe(409);
    const st = await STATUS(new Request('http://localhost/api/os/auth/two-factor'));
    expect(await st.json()).toEqual({ enabled: true, required: true, recovery_left: 10 });

    const { secret: s2 } = withTotp('r2', 'f1');
    state.me = state.users.r2;
    expect((await post(SELF, '/api/os/auth/two-factor', { action: 'disable', code: '000000' })).status).toBe(401);
    expect((await post(SELF, '/api/os/auth/two-factor', { action: 'disable', code: totpAt(s2, currentStep()) })).status).toBe(200);
    expect(state.users.r2.totp_enabled).toBe(false);
  });
});

describe('add-in exchange', () => {
  const exchange = (body: unknown) => post(EXCHANGE, '/api/os/addin/exchange', { host: 'word', ...(body as object) }, '10.9.9.9');

  it('asks for the authenticator code after a right password', async () => {
    const { secret } = withTotp('a1');
    const r = await exchange({ email: 'a1@firm.com', password: 'right-password' });
    expect(r.status).toBe(401);
    expect(r.json.two_factor).toBe(true);
    expect(r.json.token).toBeUndefined();
    expect((await exchange({ email: 'a1@firm.com', password: 'right-password', otp: '000000' })).status).toBe(401);
    const ok = await exchange({ email: 'a1@firm.com', password: 'right-password', otp: totpAt(secret, currentStep()) });
    expect(ok.status).toBe(200);
    expect(ok.json.token).toBe('cgpt_addin');
  });

  it('sends people the firm requires to set up first to a pairing code', async () => {
    plain('a2', 'f2');
    const r = await exchange({ email: 'a2@firm.com', password: 'right-password' });
    expect(r.status).toBe(403);
  });
});
