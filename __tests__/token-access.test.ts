import { describe, expect, it, vi, beforeEach } from 'vitest';

const userFromToken = vi.fn();
vi.mock('@/lib/os/tokens', async (orig) => ({ ...(await orig<object>()), userFromToken: (raw: string) => userFromToken(raw) }));

import { HttpError, requireUser, tokenRefusal } from '@/lib/os/server';
import { accountLocked } from '@/lib/os/tokens';
import { clientIp, failureLimiter } from '@/app/api/os/addin/_shared';

const ADDIN = { kind: 'addin', name: 'Word add-in', scopes: ['matters:read', 'lisa:ask', 'lisa:objective'] };

describe('tokenRefusal (H3: integration tokens outside /api/mcp)', () => {
  it('lets an add-in token use the add-in API and Save to matter', () => {
    expect(tokenRefusal(ADDIN, 'GET', '/api/os/addin/session')).toBeNull();
    expect(tokenRefusal(ADDIN, 'POST', '/api/os/addin/review')).toBeNull();
    expect(tokenRefusal(ADDIN, 'POST', '/api/os/matters/abc123/sources')).toBeNull();
  });

  it('keeps add-in tokens off every other app route, reads included', () => {
    for (const [m, p] of [
      ['GET', '/api/os/people'], ['GET', '/api/os/inbox'], ['POST', '/api/os/voice/tool'], ['POST', '/api/os/intake'],
      ['DELETE', '/api/os/matters/abc123/sources/s1'], ['POST', '/api/os/matters/abc123/messages'], ['POST', '/api/os/matters/abc123/objective'],
    ]) expect(tokenRefusal(ADDIN, m, p)).toBeTruthy();
  });

  it('refuses OAuth and personal tokens on every app route: they are for MCP only', () => {
    for (const kind of ['oauth', 'personal']) {
      expect(tokenRefusal({ kind, scopes: ['matters:read'] }, 'GET', '/api/os/addin/session')).toMatch(/MCP/);
      expect(tokenRefusal({ kind }, 'GET', '/api/os/calendar')).toMatch(/MCP/);
    }
  });

  it('refuses refresh rows and read-only tokens that try to write', () => {
    expect(tokenRefusal({ ...ADDIN, name: 'refresh:x' }, 'GET', '/api/os/addin/session')).toBeTruthy();
    const ro = { kind: 'addin', scopes: ['matters:read'] };
    expect(tokenRefusal(ro, 'GET', '/api/os/addin/session')).toBeNull();
    expect(tokenRefusal(ro, 'POST', '/api/os/addin/review')).toMatch(/read-only/);
  });
});

describe('requireUser with an integration token', () => {
  beforeEach(() => userFromToken.mockReset());
  const req = (path: string, method = 'GET') => new Request(`http://localhost${path}`, { method, headers: { authorization: 'Bearer cgpt_abc' } });

  it('answers 403 for an OAuth token on an app route', async () => {
    userFromToken.mockResolvedValue({ user: { id: 'u1', firm: 'f1' }, token: { kind: 'oauth', scopes: ['matters:read'] } });
    const err = await requireUser(req('/api/os/inbox')).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(403);
  });

  it('answers 401 when the token resolves to nothing (revoked, or account locked)', async () => {
    userFromToken.mockResolvedValue(null);
    const err = await requireUser(req('/api/os/addin/session')).catch((e) => e);
    expect(err.status).toBe(401);
  });
});

describe('accountLocked (M5)', () => {
  it('locks disabled people and suspended or cancelled firms', () => {
    expect(accountLocked({ disabled: false }, { status: 'active' })).toBe(false);
    expect(accountLocked({ disabled: false }, { status: 'trial' })).toBe(false);
    expect(accountLocked({ disabled: true }, { status: 'active' })).toBe(true);
    expect(accountLocked({ disabled: false }, { status: 'suspended' })).toBe(true);
    expect(accountLocked({ disabled: false }, { status: 'cancelled' })).toBe(true);
    expect(accountLocked({ disabled: false }, null)).toBe(true);
  });
});

describe('add-in exchange throttle (M6)', () => {
  it('locks a key after max failures until the window ends, and clear resets it', () => {
    const l = failureLimiter(3, 60_000);
    const k = ['acct:a@x.com'];
    l.fail(k, 0); l.fail(k, 1);
    expect(l.locked(k, 2)).toBe(0);
    l.fail(k, 2);
    expect(l.locked(k, 3)).toBe(60);
    expect(l.locked(k, 60_001)).toBe(0);
    l.fail(k, 70_000); l.fail(k, 70_001); l.fail(k, 70_002);
    expect(l.locked(k, 70_003)).toBeGreaterThan(0);
    l.clear(k);
    expect(l.locked(k, 70_004)).toBe(0);
  });

  it('keys on the address the proxy appended, not the one the client sent', () => {
    const r = new Request('http://x/', { headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' } });
    expect(clientIp(r)).toBe('203.0.113.9');
    expect(clientIp(new Request('http://x/'))).toBe('local');
  });
});
