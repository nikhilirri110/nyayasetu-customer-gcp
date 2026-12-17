// Nyaya Setu: one image serves the console and every firm instance. NS_ROLE
// picks the role at run time; an instance has no super admin area of its own.
import { afterEach, describe, expect, it, vi } from 'vitest';

const requireUser = vi.fn(async () => ({ user: { id: 'u1' } }));
vi.mock('@/lib/os/server', async (orig) => ({ ...(await orig<any>()), requireUser, adminPb: async () => ({ collection: () => ({ getOne: async () => ({ platform_admin: true }) }) }) }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); requireUser.mockClear(); });

describe('nsRole', () => {
  it('is off unless NS_ROLE names a role', async () => {
    const { nsRole } = await import('@/lib/os/ns-role');
    vi.stubEnv('NS_ROLE', '');
    expect(nsRole()).toBe('off');
    vi.stubEnv('NS_ROLE', 'console');
    expect(nsRole()).toBe('console');
    vi.stubEnv('NS_ROLE', 'instance');
    expect(nsRole()).toBe('instance');
    vi.stubEnv('NS_ROLE', 'root');
    expect(nsRole()).toBe('off');
  });
});

describe('super admin area on an instance', () => {
  it('answers 404 before looking at the session', async () => {
    vi.stubEnv('NS_ROLE', 'instance');
    const { requirePlatformAccount } = await import('@/lib/os/platform');
    await expect(requirePlatformAccount(new Request('http://x/api/os/platform/firms'))).rejects.toMatchObject({ status: 404 });
    expect(requireUser).not.toHaveBeenCalled();
  });
});

describe('content security policy for a host-neutral build', () => {
  it('allows the site itself and no localhost in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_OS_PB_URL', '/pb');
    const config = (await import('../next.config')).default as any;
    const rules = await config.headers();
    const csp = rules.find((r: any) => r.source === '/:path*').headers.find((h: any) => h.key === 'Content-Security-Policy').value as string;
    const connect = csp.split(';').map((s) => s.trim()).find((s) => s.startsWith('connect-src'))!;
    expect(connect).toContain("'self'");
    expect(connect).not.toContain('localhost');
  });
});
