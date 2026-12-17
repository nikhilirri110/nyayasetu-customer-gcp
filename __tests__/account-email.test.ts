import { describe, expect, it } from 'vitest';
import { formatExpiry, renderAccountEmail } from '@/lib/os/account-email';

const base = {
  name: 'Priya Raman', firmName: 'Raman & Co', role: 'associate', link: 'https://app.in.councilgpt.com/invite/abc123def456ghi789jkl',
  expires: '2026-10-07T12:00:00.000Z', sentBy: 'Nyaya Setu',
} as const;

describe('account emails', () => {
  it('invitation: subject, button, link and role', () => {
    const m = renderAccountEmail({ ...base, kind: 'invite', country: 'IN' });
    expect(m.subject).toBe("You're invited to join Raman & Co on Nyaya Setu");
    expect(m.html).toContain('Accept invitation');
    expect(m.html).toContain(`href="${base.link}"`);
    expect(m.html).toContain('Hello Priya,');
    expect(m.html).toContain('as an Associate');
    expect(m.text).toContain(`Accept invitation: ${base.link}`);
    expect(m.html).toContain('src="https://app.in.councilgpt.com/brand/nyayasetu-black-128.png"');
  });

  it('escapes names and firm names', () => {
    const m = renderAccountEmail({ ...base, kind: 'invite', firmName: '<script>x</script>', name: 'A "B"', country: 'US' });
    expect(m.html).not.toContain('<script>x');
    expect(m.html).toContain('&lt;script&gt;');
  });

  it('reset and reactivate use a set-password button', () => {
    const r = renderAccountEmail({ ...base, kind: 'reset', sentBy: 'Anita Shah', country: 'US' });
    expect(r.subject).toBe('Reset your Nyaya Setu password');
    expect(r.html).toContain('Set a new password');
    expect(r.html).toContain('Anita Shah issued a password reset');
    const a = renderAccountEmail({ ...base, kind: 'reactivate', country: 'US' });
    expect(a.html).toContain('active again');
  });

  it('writes the expiry in the site time zone', () => {
    expect(formatExpiry(base.expires, 'IN')).toContain('IST');
    expect(formatExpiry(base.expires, 'IN')).toContain('5:30');
    expect(formatExpiry(base.expires, 'US')).toContain('Eastern time');
    expect(formatExpiry(base.expires, 'US')).toContain('8:00');
    expect(formatExpiry('not a date', 'US')).toBe('');
  });

  it('never uses em dashes', () => {
    for (const kind of ['invite', 'reset', 'reactivate'] as const) {
      const m = renderAccountEmail({ ...base, kind, country: 'US' });
      expect(m.html + m.text + m.subject).not.toContain('—');
    }
  });
});
