// (server-only) Integration access tokens: MCP clients, Office add-ins, OAuth.
// Format: cgpt_<32 random bytes base64url>. Only a SHA-256 hash is stored;
// tokens are revocable, expiring, and resolve to a real user so every
// integration call runs through the same matter boundary, policy and audit.
import { randomBytes } from 'node:crypto';
import { adminPb, sha256 } from './server';
import type { UserRecord } from './types';

export const TOKEN_PREFIX = 'cgpt_';

export async function issueToken(user: UserRecord | { id: string }, opts: { name: string; kind: 'personal' | 'addin' | 'oauth'; days?: number; client?: string; scopes?: string[] }) {
  const pb = await adminPb();
  const raw = TOKEN_PREFIX + randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + (opts.days ?? 90) * 86400000).toISOString();
  const rec = await pb.collection('api_tokens').create({
    user: user.id, name: opts.name, kind: opts.kind, client: opts.client || '', prefix: raw.slice(0, 12),
    token_hash: sha256(raw), scopes: opts.scopes || ['matters:read', 'lisa:ask', 'lisa:objective'], expires, revoked: false,
  });
  return { token: raw, id: rec.id, expires, prefix: raw.slice(0, 12) };
}

/** A deactivated person, or anyone at a suspended or cancelled firm, has no integration access. */
export function accountLocked(user: { disabled?: boolean } | null | undefined, firm: { status?: string } | null | undefined) {
  return !user || !!user.disabled || !firm || firm.status === 'suspended' || firm.status === 'cancelled';
}

/** True when this user (and their firm) may still use tokens and codes. */
export async function accountUsable(user: UserRecord) {
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<any>(user.firm, { fields: 'status' }).catch(() => null);
  return !accountLocked(user as UserRecord & { disabled?: boolean }, firm);
}

/** Resolve a cgpt_ token to its user (null if unknown, revoked, expired, or the account or firm is locked). */
export async function userFromToken(raw: string): Promise<{ user: UserRecord; token: any } | null> {
  if (!raw.startsWith(TOKEN_PREFIX)) return null;
  const pb = await adminPb();
  try {
    const t = await pb.collection('api_tokens').getFirstListItem<any>(pb.filter('token_hash = {:h}', { h: sha256(raw) }));
    if (t.revoked || (t.expires && Date.parse(t.expires.replace(' ', 'T')) < Date.now())) return null;
    const user = await pb.collection('users').getOne<UserRecord>(t.user);
    if (!await accountUsable(user)) return null;
    // Touch last_used at most once a minute.
    if (!t.last_used || Date.now() - Date.parse(t.last_used.replace(' ', 'T')) > 60000) {
      pb.collection('api_tokens').update(t.id, { last_used: new Date().toISOString() }).catch(() => {});
    }
    return { user, token: t };
  } catch {
    return null;
  }
}

export async function revokeToken(id: string, userId: string) {
  const pb = await adminPb();
  const t = await pb.collection('api_tokens').getOne<any>(id);
  if (t.user !== userId) throw Object.assign(new Error('Not your token'), { status: 403 });
  await pb.collection('api_tokens').update(id, { revoked: true });
}

/** Short-lived one-time code (Office add-in pairing, OAuth authorization codes). */
export async function issueCode(userId: string, purpose: 'addin' | 'oauth', data: Record<string, unknown> = {}, minutes = 10) {
  const pb = await adminPb();
  const code = purpose === 'addin'
    ? Array.from(randomBytes(8)).map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('').replace(/(.{4})(.{4})/, '$1-$2')
    : randomBytes(24).toString('base64url');
  await pb.collection('pairing_codes').create({ user: userId, code_hash: sha256(code.toUpperCase()), purpose, data, expires: new Date(Date.now() + minutes * 60000).toISOString(), used: false });
  return code;
}

export async function redeemCode(code: string, purpose: 'addin' | 'oauth') {
  const pb = await adminPb();
  try {
    const c = await pb.collection('pairing_codes').getFirstListItem<any>(pb.filter('code_hash = {:h} && purpose = {:p}', { h: sha256(code.trim().toUpperCase()), p: purpose }));
    if (c.used || Date.parse(c.expires.replace(' ', 'T')) < Date.now()) return null;
    await pb.collection('pairing_codes').update(c.id, { used: true });
    const user = await pb.collection('users').getOne<UserRecord>(c.user);
    if (!await accountUsable(user)) return null;
    return { user, data: c.data || {} };
  } catch {
    return null;
  }
}
