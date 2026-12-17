// Email from Nyaya Setu to a lawyer (brief, reminders, a task assigned): through
// PocketBase's mailer (POST /api/os/mail, superuser), the same route the app
// uses, so SMTP settings and suppressions apply. Never throws.
import { db } from '../pb.js';

export const appUrl = () => (process.env.APP_URL || process.env.PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Plain lines with optional links -> simple, readable HTML. */
export function htmlFrom(title: string, lines: { text: string; href?: string }[], footer: string): string {
  const rows = lines.map((l) => `<p style="margin:0 0 10px">${l.href ? `<a href="${esc(l.href)}" style="color:#1f4fd8;text-decoration:none">${esc(l.text)}</a>` : esc(l.text)}</p>`).join('');
  return `<!doctype html><html><body style="font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#1d1d1f;max-width:620px;margin:0 auto;padding:24px 16px">
<h1 style="font:600 20px/1.3 Georgia,serif;margin:0 0 16px">${esc(title)}</h1>${rows}
<p style="margin:24px 0 0;color:#6e6e73;font-size:13px">${esc(footer)}</p></body></html>`;
}

export async function sendMail(to: { address: string; name?: string }, subject: string, text: string, html: string): Promise<'sent' | 'not_configured' | 'suppressed' | 'failed'> {
  try {
    await (await db()).send('/api/os/mail', { method: 'POST', body: { to, subject: subject.slice(0, 290), text: text.slice(0, 49000), html } });
    return 'sent';
  } catch (e: any) {
    if (e?.status === 503) return 'not_configured';
    if (e?.status === 409) return 'suppressed';
    console.warn('[notify] mail failed:', e?.status || '', String(e?.message || e).slice(0, 120));
    return 'failed';
  }
}
