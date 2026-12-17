// (server-only) Authenticator-app codes (TOTP, RFC 6238: SHA-1, 30 s, 6 digits),
// the format Google Authenticator, Microsoft Authenticator, 1Password and Authy
// all read. Secrets are stored encrypted (AES-256-GCM) under PLATFORM_SECRET,
// so a copy of the database alone cannot produce codes.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

/** The code for a 30-second step. */
export function totpAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

export const currentStep = (now = Date.now()) => Math.floor(now / 30_000);

/**
 * The step a code matches (one step of clock drift either way), or null.
 * Callers reject a step at or below the last one used, so a code works once.
 */
export function matchTotp(secret: string, code: string, now = Date.now()): number | null {
  const c = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const s = currentStep(now);
  for (const step of [s, s - 1, s + 1]) {
    if (timingSafeEqual(Buffer.from(totpAt(secret, step)), Buffer.from(c))) return step;
  }
  return null;
}

export function otpauthUri(secret: string, account: string, issuer = 'Nyaya Setu') {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// ── secret storage ─────────────────────────────────────────────────────────
function platformKey(): Buffer {
  const s = process.env.PLATFORM_SECRET || '';
  if (s.length < 32) {
    if (process.env.NODE_ENV === 'production') throw new Error('PLATFORM_SECRET (32+ characters) is required for the super admin area');
    return createHash('sha256').update('councilgpt-local-platform-secret').digest();
  }
  return createHash('sha256').update(s).digest();
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', platformKey(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${enc.toString('base64url')}`;
}

export function openSecret(sealed: string): string {
  const [v, iv, tag, enc] = String(sealed || '').split('.');
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('Unreadable second-factor secret');
  const d = createDecipheriv('aes-256-gcm', platformKey(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
}

// ── recovery codes (one use each, stored as hashes) ────────────────────────
export function newRecoveryCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    const s = base32Encode(randomBytes(8)).slice(0, 10).toLowerCase();
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

export const hashRecovery = (code: string) => createHash('sha256').update(String(code).trim().toLowerCase().replace(/\s+/g, '')).digest('hex');

// ── platform session (issued after the second factor) ──────────────────────
// A short signed ticket bound to the user id and their current PocketBase
// token key, so a password change or sign-out everywhere also ends it.
export const PLATFORM_SESSION_HOURS = 12;

export function signPlatformSession(userId: string, bind: string, hours = PLATFORM_SESSION_HOURS): string {
  const exp = Math.floor(Date.now() / 1000) + hours * 3600;
  const body = `${userId}.${exp}.${createHash('sha256').update(bind).digest('hex').slice(0, 16)}`;
  const sig = createHmac('sha256', platformKey()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyPlatformSession(token: string, userId: string, bind: string): boolean {
  const parts = String(token || '').split('.');
  if (parts.length !== 4) return false;
  const [uid, exp, b, sig] = parts;
  const body = `${uid}.${exp}.${b}`;
  const want = createHmac('sha256', platformKey()).update(body).digest('base64url');
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return false;
  if (uid !== userId || Number(exp) * 1000 < Date.now()) return false;
  return b === createHash('sha256').update(bind).digest('hex').slice(0, 16);
}
