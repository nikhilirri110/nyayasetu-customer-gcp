import { describe, expect, it, vi } from 'vitest';
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@/lib/os/server', () => ({ adminPb: async () => ({ send }) }));
import { sendEmail } from '@/lib/os/mailer';

const base = { to: { address: 'admin@example.com' }, subject: 'Hello', html: '<p>Hello</p>', text: 'Hello' };

describe('setup guide mail transport', () => {
  it('leaves ordinary emails on the existing endpoint and uses the attachment-aware endpoint for a guide', async () => {
    send.mockReset();
    send.mockResolvedValue(undefined);
    expect(await sendEmail(base)).toEqual({ sent: true });
    expect(send).toHaveBeenLastCalledWith('/api/os/mail', { method: 'POST', body: base });
    const guide = { ...base, attachment: { filename: 'nyayasetu-gcp-setup-ab-law.docx', bytes: [80, 75, 3, 4] } };
    expect(await sendEmail(guide)).toEqual({ sent: true });
    expect(send).toHaveBeenLastCalledWith('/api/os/mail/setup-guide', { method: 'POST', body: guide });
    // A console updated before its PocketBase hook must not claim delivery.
    send.mockRejectedValueOnce({ status: 404 });
    expect(await sendEmail(guide)).toEqual({ sent: false, reason: 'failed' });
  });
});
