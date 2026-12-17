// (server-only) One-time account links: invitations and password resets.
// Only a SHA-256 of the code is stored; the raw code travels in the link once.
import { randomBytes } from 'node:crypto';
import { adminPb, sha256 } from '@/lib/os/server';
import { nsRole } from '@/lib/os/ns-role';
import { serverCountry } from '@/lib/os/country';
import { renderAccountEmail, type AccountEmailKind } from '@/lib/os/account-email';
import { sendEmail, type SendResult } from '@/lib/os/mailer';
import type { UserRecord } from '@/lib/os/types';

export const ROLES = ['partner', 'associate', 'paralegal', 'knowledge', 'admin'] as const;

/** Where account links point. Production never trusts the caller's Origin header (set APP_URL). */
export function linkOrigin(req: Request) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
  if (process.env.NODE_ENV === 'production') return new URL(req.url).origin;
  return req.headers.get('origin') || new URL(req.url).origin;
}

export async function issueAccountLink(opts: {
  firm: string; kind: 'invite' | 'reset'; email: string; name?: string; role?: string; user?: string; by: UserRecord; hours: number;
}) {
  const pb = await adminPb();
  const code = randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + opts.hours * 3600_000).toISOString();
  // A new link replaces any open link for the same person.
  const open = await pb.collection('invites').getFullList<any>({ filter: pb.filter('firm = {:f} && email = {:e} && kind = {:k} && used = false && revoked = false', { f: opts.firm, e: opts.email, k: opts.kind }) });
  for (const o of open) await pb.collection('invites').update(o.id, { revoked: true });
  const rec = await pb.collection('invites').create({
    firm: opts.firm, kind: opts.kind, email: opts.email, name: opts.name || '', role: opts.role || '', user: opts.user || '',
    code_hash: sha256(code), expires, used: false, revoked: false, invited_by: opts.by.id,
  });
  return { code, id: rec.id, expires };
}

/**
 * Email a freshly issued link to the person. The link is also returned to the
 * caller, so if email is not set up or fails it can still be passed on by hand.
 */
export async function emailAccountLink(opts: {
  kind: AccountEmailKind; email: string; name?: string; role?: string; firmName: string; link: string; expires: string; sentBy: string;
}): Promise<SendResult> {
  const { subject, html, text } = renderAccountEmail({
    kind: opts.kind, name: opts.name || '', role: opts.role, firmName: opts.firmName, link: opts.link,
    expires: opts.expires, sentBy: opts.sentBy, country: serverCountry().code, codeOnly: nsRole() === 'instance',
  });
  return sendEmail({ to: { address: opts.email, name: opts.name || '' }, subject, html, text });
}

/** Look up a live link by its raw code (null if unknown, used, revoked or expired). */
export async function findLink(code: string) {
  if (!code || code.length < 20) return null;
  const pb = await adminPb();
  try {
    const inv = await pb.collection('invites').getFirstListItem<any>(pb.filter('code_hash = {:h}', { h: sha256(code) }));
    if (inv.used || inv.revoked || Date.parse(String(inv.expires).replace(' ', 'T')) < Date.now()) return null;
    return inv;
  } catch {
    return null;
  }
}

export function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}
