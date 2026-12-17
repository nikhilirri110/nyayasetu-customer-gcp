// Account emails: invitations, password resets and reactivations. Pure
// rendering (subject, HTML, plain text), no I/O: lib/os/mailer.ts sends them.
//
// The HTML is table-based with inline styles so it holds up in Gmail, Outlook
// and Apple Mail, and every value is escaped. The logo is the black PNG mark
// served by the same site as the link (public/brand), since mail clients do not
// show SVG. Dates are written in the site's
// own locale and time zone (US site: Eastern time, India site: IST).
import { COUNTRIES, type CountryCode } from './country';

export type AccountEmailKind = 'invite' | 'reset' | 'reactivate';

export interface AccountEmailInput {
  kind: AccountEmailKind;
  /** Recipient's name ('' if unknown). */
  name: string;
  firmName: string;
  /** Role key (partner, associate, ...) for invitations. */
  role?: string;
  link: string;
  /** ISO time the link stops working. */
  expires: string;
  /** Who issued it: "Nyaya Setu" for the platform owner, else the admin's name. */
  sentBy: string;
  country: CountryCode;
  /** Nyaya Setu firm instances: sign-in by emailed code only, no password. */
  codeOnly?: boolean;
}

const ROLE: Record<string, string> = { partner: 'Partner', associate: 'Associate', paralegal: 'Paralegal', knowledge: 'Knowledge lawyer', admin: 'Administrator' };

const SITE: Record<CountryCode, { locale: string; timeZone: string; zone: string }> = {
  US: { locale: 'en-US', timeZone: 'America/New_York', zone: 'Eastern time' },
  IN: { locale: 'en-IN', timeZone: 'Asia/Kolkata', zone: 'IST' },
};

// Black and white, like the product mark.
const C = { paper: '#f4f4f4', card: '#ffffff', ink: '#111111', muted: '#666666', line: '#e4e4e4', button: '#111111', soft: '#f6f6f6' };
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

export function escapeHtml(s: string) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function formatExpiry(iso: string, country: CountryCode) {
  const site = SITE[country] || SITE.US;
  const d = new Date(String(iso).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  const when = new Intl.DateTimeFormat(site.locale, { timeZone: site.timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
  return `${when} (${site.zone})`;
}

export function renderAccountEmail(i: AccountEmailInput) {
  const first = (i.name || '').trim().split(/\s+/)[0] || '';
  const greeting = first ? `Hello ${first},` : 'Hello,';
  const role = i.role ? ROLE[i.role] || i.role : '';
  const expiry = formatExpiry(i.expires, i.country);
  const byPlatform = !i.sentBy || i.sentBy === 'Nyaya Setu';
  // The India site says case where the US site says matter.
  const t = (COUNTRIES[i.country] || COUNTRIES.US).terms;

  let subject: string, heading: string, lines: string[], button: string, preheader: string;
  if (i.kind === 'invite') {
    subject = `You're invited to join ${i.firmName} on Nyaya Setu`;
    heading = `Join ${i.firmName} on Nyaya Setu`;
    preheader = `Your invitation to ${i.firmName}'s Nyaya Setu workspace.`;
    lines = [
      `${byPlatform ? 'Nyaya Setu has' : `${i.sentBy} has`} invited you to ${i.firmName}'s workspace${role ? ` as ${/^[AEIOU]/.test(role) ? 'an' : 'a'} ${role}` : ''}.`,
      `Nyaya Setu is where your firm runs its ${t.matters}: it does the work, and you make the call.`,
      i.codeOnly ? 'Accept the invitation to join. Each time you sign in, we email you a 6-digit code (you can also set a password if you prefer).' : 'Accept the invitation to choose your password and sign in.',
    ];
    button = 'Accept invitation';
  } else if (i.kind === 'reactivate') {
    subject = `Your ${i.firmName} account on Nyaya Setu is active again`;
    heading = 'Your account is active again';
    preheader = 'Set a new password to sign back in.';
    lines = [
      `Your account in ${i.firmName}'s Nyaya Setu workspace has been reactivated.`,
      `Set a new password to sign back in. Your ${t.matters} and access are as you left them.`,
    ];
    button = 'Set a new password';
  } else {
    subject = 'Reset your Nyaya Setu password';
    heading = 'Set a new password';
    preheader = `A password reset for your ${i.firmName} account.`;
    lines = [
      `${byPlatform ? 'Nyaya Setu' : i.sentBy} issued a password reset for your account in ${i.firmName}'s Nyaya Setu workspace.`,
      'Use the button below to choose a new password.',
    ];
    button = 'Set a new password';
  }
  const note = `This link works once${expiry ? ` and expires on ${expiry}` : ''}. ${i.kind === 'invite' ? 'If you were not expecting this invitation, you can ignore this email.' : 'If you did not expect this, contact your firm administrator.'}`;

  const text = [
    greeting, '',
    ...lines.flatMap((l) => [l, '']),
    `${button}: ${i.link}`, '',
    note, '',
    '--',
    'Nyaya Setu',
    'This email was sent to you because an account was set up for you by your firm. Please do not reply to this address.',
  ].join('\n');

  const p = (s: string) => `<p style="margin:0 0 16px;font-family:${SANS};font-size:15px;line-height:24px;color:${C.ink};">${escapeHtml(s)}</p>`;
  const link = escapeHtml(i.link);
  let logo = '';
  try { logo = escapeHtml(`${new URL(i.link).origin}/brand/nyayasetu-black-128.png`); } catch { /* no logo without a site URL */ }
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.paper};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 4px 20px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
${logo ? `<td style="width:32px;vertical-align:middle;"><img src="${logo}" width="32" height="32" alt="" style="display:block;width:32px;height:32px;border:0;"></td>` : ''}
<td style="${logo ? 'padding-left:10px;' : ''}vertical-align:middle;font-family:${SERIF};font-size:21px;color:${C.ink};letter-spacing:-0.2px;">Nyaya Setu</td>
</tr></table>
</td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:12px;padding:36px 36px 28px;">
<h1 style="margin:0 0 20px;font-family:${SERIF};font-weight:normal;font-size:26px;line-height:32px;color:${C.ink};">${escapeHtml(heading)}</h1>
${p(greeting)}
${lines.map(p).join('\n')}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>
<td style="background:${C.button};border-radius:8px;">
<a href="${link}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:${SANS};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(button)}</a>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.soft};border:1px solid ${C.line};border-radius:8px;"><tr><td style="padding:14px 16px;font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};">${escapeHtml(note)}</td></tr></table>
<p style="margin:24px 0 6px;font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};">If the button does not work, copy this link into your browser:</p>
<p style="margin:0;font-family:${SANS};font-size:13px;line-height:20px;word-break:break-all;"><a href="${link}" target="_blank" style="color:${C.ink};text-decoration:underline;">${link}</a></p>
</td></tr>
<tr><td style="padding:20px 8px 0;font-family:${SANS};font-size:12px;line-height:18px;color:${C.muted};text-align:center;">
Nyaya Setu, ${t.matter} execution for lawyers.<br>You received this email because your firm set up an account for you. Replies to this address are not read.
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  return { subject, html, text };
}
