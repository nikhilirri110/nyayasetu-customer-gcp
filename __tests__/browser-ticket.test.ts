import { describe, expect, it, vi } from 'vitest';

// The live-view ticket carries the firm (f) so the browser service opens the
// profile in that firm's directory.
vi.stubEnv('BROWSER_KEY', 'k'.repeat(32));
vi.mock('@/lib/os/server', () => ({ adminPb: async () => ({}), HttpError: class extends Error {} }));

const { signBrowserTicket } = await import('@/lib/os/browser-server');
const { verifyTicket } = await import('../browser/src/ticket');

describe('browser live-view ticket', () => {
  it('includes the firm and verifies at the browser service', () => {
    const t = verifyTicket(signBrowserTicket({ id: 'user123', name: 'Asha', firm: 'firm123' }, 'matter123'), 'k'.repeat(32));
    expect(t).toMatchObject({ u: 'user123', s: 'matter123', f: 'firm123' });
  });
});
