// Nyaya Setu: a firm's instance is set up only by the console. The first-run
// setup (single-firm local installs) must be closed on instances and the
// console, or anyone could claim a fresh instance before the console does.
import { afterEach, describe, expect, it, vi } from 'vitest';

const firms: any[] = [];
vi.mock('@/lib/os/server', async (orig) => ({ ...(await orig<any>()), adminPb: async () => ({ collection: () => ({ getList: async () => ({ items: firms }), create: async () => { throw new Error('must not create'); } }) }), audit: async () => {} }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('first-run setup on Nyaya Setu', () => {
  for (const role of ['instance', 'console']) {
    it(`is closed on the ${role}, even with no firm yet`, async () => {
      vi.stubEnv('NS_ROLE', role);
      vi.stubEnv('PLATFORM_ADMIN_EMAIL', '');
      const { GET, POST } = await import('@/app/api/os/people/setup/route');
      expect((await (await (GET as any)()).json()).open).toBe(false);
      const res = await POST(new Request('http://x/api/os/people/setup', { method: 'POST', body: JSON.stringify({ firm: 'Attacker LLP', name: 'X', email: 'x@evil.test', password: 'p'.repeat(12) }) }));
      expect(res.status).toBe(404);
    });
  }
});
