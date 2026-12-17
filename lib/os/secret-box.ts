// (server-only) Encryption for connector tokens at rest: AES-256-GCM with
// CONNECTOR_ENC_KEY (32 bytes as base64 or hex, or a passphrase of 32+
// characters). The engine has the same format in engine/src/workflow/secret-box.ts;
// __tests__/secret-box.test.ts proves the two read each other.
// `context` binds a ciphertext to its record (user and vendor), so a token
// copied into another lawyer's connection does not decrypt.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'v1';

export function encKey(raw = process.env.CONNECTOR_ENC_KEY || ''): Buffer {
  const s = raw.trim();
  if (!s) throw new Error('CONNECTOR_ENC_KEY is not set on this server');
  if (/^[0-9a-f]{64}$/i.test(s)) return Buffer.from(s, 'hex');
  const b = Buffer.from(s, 'base64');
  if (b.length === 32 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(s)) return b;
  if (s.length >= 32) return createHash('sha256').update(s).digest();
  throw new Error('CONNECTOR_ENC_KEY must be 32 bytes (base64 or hex) or a passphrase of 32+ characters');
}

export const secretBoxConfigured = () => { try { encKey(); return true; } catch { return false; } };

export function seal(value: unknown, context: string, key = encKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return [PREFIX, iv.toString('base64url'), body.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
}

export function open<T = unknown>(sealed: string, context: string, key = encKey()): T {
  const [v, iv, body, tag] = String(sealed || '').split('.');
  if (v !== PREFIX || !iv || !body || !tag) throw new Error('Not a sealed value');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8')) as T;
}
