// (server-only) Two-step sign-in for lawyers: an authenticator-app code
// (TOTP, lib/os/totp.ts) after the password or the emailed code.
//
// How a session is held back until the second step:
//  1. /api/os/auth/login checks the password (or email code) against
//     PocketBase as the app's superuser. Direct sign-in from a browser is
//     refused by pb_hooks/two_factor.pb.js for anyone with two-step sign-in on
//     or in a firm that requires it, so this route is the only way in.
//  2. If a second step is due, the PocketBase token goes into a sealed
//     (AES-256-GCM) pending ticket that expires in 10 minutes. The browser
//     holds the ticket but cannot read the token inside it.
//  3. Only a right code (or recovery code, or a finished setup) opens the
//     ticket and hands the session over. Each ticket works once.
//
// Secrets are sealed with CONNECTOR_ENC_KEY (lib/os/secret-box.ts, the
// connector-token key) and bound to the user id, so a secret copied onto
// another account does not open. Without that key the server falls back to
// PLATFORM_SECRET; production refuses to run with neither.
import PocketBase from 'pocketbase';
import { createHash, randomBytes } from 'node:crypto';
import { encKey, open, seal, secretBoxConfigured } from './secret-box';
import { hashRecovery, matchTotp, newRecoveryCodes, newTotpSecret, openSecret, otpauthUri } from './totp';
import { adminPb, HttpError } from './server';

const PB_URL = process.env.OS_PB_URL || 'http://127.0.0.1:8091';
export const PENDING_MINUTES = 10;
export const USER_2FA_FIELDS = 'id,email,name,firm,role,platform_admin,disabled,totp_enabled,totp_secret,totp_pending,totp_last_step,recovery_hashes';

export type PendingStep = 'code' | 'setup';
export interface TwoFactorUser {
  id: string;
  email?: string;
  totp_enabled?: boolean;
  totp_secret?: string;
  totp_pending?: string;
  totp_last_step?: number;
  recovery_hashes?: string[] | null;
}

// ── keys and sealing ────────────────────────────────────────────────────────
function boxKey(): Buffer {
  if (secretBoxConfigured()) return encKey();
  const s = process.env.PLATFORM_SECRET || '';
  if (s.length >= 32) return createHash('sha256').update('cgpt-2fa\0' + s).digest();
  if (process.env.NODE_ENV === 'production') throw new HttpError(503, 'Two-step sign-in is not configured on this server');
  return createHash('sha256').update('councilgpt-local-2fa-key').digest();
}

const TF = 'tf1.';
export const sealTotp = (secret: string, userId: string) => TF + seal(secret, `totp:${userId}`, boxKey());

/** Reads both lawyer secrets (tf1.) and super admin secrets sealed by the platform route. */
export function openTotp(sealed: string, userId: string): string {
  const s = String(sealed || '');
  return s.startsWith(TF) ? open<string>(s.slice(TF.length), `totp:${userId}`, boxKey()) : openSecret(s);
}

// ── pending sign-in tickets ─────────────────────────────────────────────────
interface Pending { u: string; t: string; s: PendingStep; v: string; e: number; j: string }
const LP = 'lp1.';
const used = new Map<string, number>();

export function sealPending(userId: string, token: string, step: PendingStep, via: string, now = Date.now()): string {
  const p: Pending = { u: userId, t: token, s: step, v: via, e: now + PENDING_MINUTES * 60_000, j: randomBytes(9).toString('base64url') };
  return LP + seal(p, 'login-pending', boxKey());
}

const EXPIRED = 'Your sign-in timed out. Start again.';

export function openPending(ticket: string, want?: PendingStep, now = Date.now()): Pending {
  const s = String(ticket || '');
  if (!s.startsWith(LP)) throw new HttpError(401, EXPIRED);
  let p: Pending;
  try { p = open<Pending>(s.slice(LP.length), 'login-pending', boxKey()); } catch { throw new HttpError(401, EXPIRED); }
  if (!p?.u || !p.t || p.e < now || used.has(p.j)) throw new HttpError(401, EXPIRED);
  if (want && p.s !== want) throw new HttpError(400, 'Start again');
  return p;
}

/** A ticket works once. */
export function spendPending(p: Pending, now = Date.now()) {
  used.set(p.j, p.e);
  if (used.size > 5000) for (const [k, e] of used) if (e < now) used.delete(k);
}

// ── who needs what ──────────────────────────────────────────────────────────
export const hasTwoFactor = (u: TwoFactorUser) => !!u.totp_enabled && !!u.totp_secret;

/** The second step this person owes at sign-in: their code, a first-time setup, or nothing. */
export function stepFor(u: TwoFactorUser, firm: { require_2fa?: boolean } | null | undefined): PendingStep | null {
  if (hasTwoFactor(u)) return 'code';
  if (firm?.require_2fa) return 'setup';
  return null;
}

// ── checking a code ─────────────────────────────────────────────────────────
export type CodeCheck = { ok: false } | { ok: true; patch: Record<string, unknown>; recoveryLeft?: number; usedRecovery: boolean };

/**
 * Check an authenticator code or a recovery code against a person's saved
 * secret. Returns the record update to save (last step used, or the spent
 * recovery code removed). A code works once; so does a recovery code.
 */
export function checkSecondFactor(u: TwoFactorUser, input: { code?: string; recovery?: string }, now = Date.now()): CodeCheck {
  if (!hasTwoFactor(u)) return { ok: false };
  const rec = String(input.recovery || '').trim();
  if (rec) {
    const h = hashRecovery(rec);
    const left: string[] = Array.isArray(u.recovery_hashes) ? u.recovery_hashes : [];
    if (!left.includes(h)) return { ok: false };
    const rest = left.filter((x) => x !== h);
    return { ok: true, patch: { recovery_hashes: rest }, recoveryLeft: rest.length, usedRecovery: true };
  }
  let secret: string;
  try { secret = openTotp(u.totp_secret!, u.id); } catch { return { ok: false }; }
  const step = matchTotp(secret, String(input.code || ''), now);
  if (step === null || step <= Number(u.totp_last_step || 0)) return { ok: false };
  return { ok: true, patch: { totp_last_step: step }, usedRecovery: false };
}

// ── setup ───────────────────────────────────────────────────────────────────
/** A new secret, held as pending until the first right code. The plain secret is shown once, for setup. */
export function beginSetup(u: TwoFactorUser & { email?: string }) {
  const secret = newTotpSecret();
  return { secret, uri: otpauthUri(secret, u.email || u.id), patch: { totp_pending: sealTotp(secret, u.id) } };
}

/** Turn the pending secret on with a right code. Returns the update and the recovery codes (shown once). */
export function confirmSetup(u: TwoFactorUser, code: string, now = Date.now()): { patch: Record<string, unknown>; codes: string[] } | null {
  if (!u.totp_pending) return null;
  let secret: string;
  try { secret = openTotp(u.totp_pending, u.id); } catch { return null; }
  const step = matchTotp(secret, code, now);
  if (step === null) return null;
  const codes = newRecoveryCodes();
  return {
    codes,
    patch: { totp_enabled: true, totp_secret: sealTotp(secret, u.id), totp_pending: '', totp_last_step: step, recovery_hashes: codes.map(hashRecovery) },
  };
}

export const CLEARED = { totp_enabled: false, totp_secret: '', totp_pending: '', totp_last_step: 0, recovery_hashes: [] };

export async function qrSvg(uri: string): Promise<string> {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
}

// ── wrong-code limits (per server instance) ─────────────────────────────────
export function failureLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  const live = (k: string, now: number) => { const h = hits.get(k); return h && h.reset > now ? h : null; };
  return {
    locked(keys: string[], now = Date.now()) {
      const waits = keys.map((k) => live(k, now)).filter((h) => h && h.n >= max).map((h) => Math.ceil((h!.reset - now) / 1000));
      return waits.length ? Math.max(...waits) : 0;
    },
    fail(keys: string[], now = Date.now()) {
      for (const k of keys) { const h = live(k, now); if (h) h.n++; else hits.set(k, { n: 1, reset: now + windowMs }); }
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    },
    clear(keys: string[]) { for (const k of keys) hits.delete(k); },
  };
}

/** Five wrong codes per person in 15 minutes, then a wait. Shared by sign-in, settings and the add-in. */
export const codeLimiter = failureLimiter(5, 15 * 60_000);
export const tooMany = (wait: number) => new HttpError(429, `Too many wrong codes. Try again in ${Math.max(1, Math.ceil(wait / 60))} minutes.`);

export function assertCodeAllowed(userId: string) {
  const wait = codeLimiter.locked([`2fa:${userId}`]);
  if (wait) throw tooMany(wait);
}
export function codeFailed(userId: string): never {
  codeLimiter.fail([`2fa:${userId}`]);
  throw new HttpError(401, 'That code is not right. Check the time on your phone and try again.');
}

// ── PocketBase calls ────────────────────────────────────────────────────────
/** A PocketBase client that speaks as the app's superuser, so the two-step hook lets the sign-in through. */
async function asApp(): Promise<PocketBase> {
  const su = await adminPb();
  const c = new PocketBase(PB_URL);
  c.autoCancellation(false);
  c.authStore.save(su.authStore.token, su.authStore.record);
  return c;
}

export interface Session { token: string; record: any }

export async function passwordFactor(email: string, password: string): Promise<Session | null> {
  const c = await asApp();
  try { const r = await c.collection('users').authWithPassword(email.trim(), password); return { token: r.token, record: r.record }; }
  catch (e: any) { if (e?.status === 400 || e?.status === 403 || e?.status === 404) return null; throw e; }
}

export async function emailCodeFactor(otpId: string, code: string): Promise<Session | null> {
  const c = await asApp();
  try { const r = await c.collection('users').authWithOTP(otpId, code); return { token: r.token, record: r.record }; }
  catch (e: any) {
    if (e?.status === 429) throw new HttpError(429, 'Too many wrong codes. Wait a few minutes, then send a new code, or sign in with your password.');
    if (e?.status === 400 || e?.status === 403 || e?.status === 404) return null;
    throw e;
  }
}

/** A fresh session from a held token (also proves the token still works). */
export async function refreshSession(token: string): Promise<Session> {
  const c = new PocketBase(PB_URL);
  c.autoCancellation(false);
  c.authStore.save(token, null);
  try { const r = await c.collection('users').authRefresh(); return { token: r.token, record: r.record }; }
  catch { throw new HttpError(401, EXPIRED); }
}

export async function loadUser(id: string): Promise<any> {
  const pb = await adminPb();
  return pb.collection('users').getOne(id, { fields: USER_2FA_FIELDS });
}

export async function firmRequires(firmId: string | undefined): Promise<boolean> {
  if (!firmId) return false;
  const pb = await adminPb();
  const f = await pb.collection('firms').getOne<any>(firmId, { fields: 'id,require_2fa' }).catch(() => null);
  return !!f?.require_2fa;
}

export type LoginResult =
  | { token: string; record: any }
  | { pending: string; step: PendingStep; email: string };

/** After a right password or email code: the session, or a pending ticket for the second step. */
export async function afterFirstFactor(s: Session, via: string): Promise<LoginResult> {
  const full = await loadUser(s.record.id);
  const step = stepFor(full, { require_2fa: await firmRequires(full.firm) });
  if (!step) return s;
  return { pending: sealPending(full.id, s.token, step, via), step, email: full.email };
}
