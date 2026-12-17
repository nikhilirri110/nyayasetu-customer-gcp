// Nyaya Setu firm instances: people sign in with a code emailed to them first,
// with a password as the second way in. The invitation asks for a name; a
// password is optional.
import { afterEach, describe, expect, it, vi } from 'vitest';

const created: any[] = [];
const invite = { id: 'i1', firm: 'f1', kind: 'invite', email: 'advocate@medhaslaw.com', name: 'Advocate', role: 'associate', used: false, revoked: false, expires: '2099-01-01 00:00:00.000Z' };
vi.mock('@/lib/os/server', async (orig) => ({
  ...(await orig<any>()),
  adminPb: async () => ({
    filter: (s: string) => s,
    collection: (c: string) => ({
      getFirstListItem: async () => invite,
      getOne: async () => ({ id: 'f1', status: 'active', name: "Medha's Law" }),
      update: async () => ({}),
      create: async (d: any) => { created.push({ c, ...d }); return { id: 'u1' }; },
    }),
  }),
  audit: async () => {},
}));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); created.length = 0; });

const redeem = (body: any) => new Request('http://x/api/os/people/redeem', { method: 'POST', body: JSON.stringify(body) });

describe('sign-in methods', () => {
  it('puts the emailed code first on a firm instance, password second', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    const { GET } = await import('@/app/api/os/auth/methods/route');
    expect(await (await (GET as any)()).json()).toEqual({ password: true, code: true, codeFirst: true });
  });
  it('keeps passwords on the console and the shared site', async () => {
    for (const role of ['console', '']) {
      vi.stubEnv('NS_ROLE', role);
      const { GET } = await import('@/app/api/os/auth/methods/route');
      expect(await (await (GET as any)()).json()).toMatchObject({ password: true, codeFirst: false });
      vi.resetModules();
    }
  });
});

describe('accepting an invitation on a firm instance', () => {
  it('needs only a name; the account gets a long random password nobody sees', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    const { POST } = await import('@/app/api/os/people/redeem/route');
    const res = await POST(redeem({ code: 'c'.repeat(32), name: 'Advocate One' }));
    expect(res.status).toBe(200);
    const u = created.find((x) => x.c === 'users');
    expect(u.email).toBe('advocate@medhaslaw.com');
    expect(u.password.length).toBeGreaterThanOrEqual(32);
    expect(u.password).toBe(u.passwordConfirm);
  });
  it('uses the password the person chose, when they chose one', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    const { POST } = await import('@/app/api/os/people/redeem/route');
    expect((await POST(redeem({ code: 'c'.repeat(32), name: 'Advocate One', password: 'my-own-pass-123' }))).status).toBe(200);
    expect(created.find((x) => x.c === 'users').password).toBe('my-own-pass-123');
  });
  it('refuses a password that is too short, even though it is optional', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    const { POST } = await import('@/app/api/os/people/redeem/route');
    expect((await POST(redeem({ code: 'c'.repeat(32), name: 'Advocate One', password: 'short' }))).status).toBe(400);
  });
  it('still asks for a password on the shared site', async () => {
    vi.stubEnv('NS_ROLE', '');
    const { POST } = await import('@/app/api/os/people/redeem/route');
    expect((await POST(redeem({ code: 'c'.repeat(32), name: 'Advocate One' }))).status).toBe(400);
  });
});

describe('the invitation email', () => {
  it('tells a code-first firm they sign in with an emailed code', async () => {
    const { renderAccountEmail } = await import('@/lib/os/account-email');
    const m = renderAccountEmail({ kind: 'invite', name: 'Advocate', firmName: "Medha's Law", role: 'associate', link: 'https://medhaslaw.nyayasetu.councilgpt.com/invite/x', expires: '2026-11-15T00:00:00Z', sentBy: 'CouncilGPT', country: 'IN', codeOnly: true });
    expect(m.text).toMatch(/email you a 6-digit code/);
    expect(m.text).not.toMatch(/choose your password/i);
  });
});
