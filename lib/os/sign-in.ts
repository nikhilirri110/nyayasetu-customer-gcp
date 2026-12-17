'use client';
// Browser side of sign-in. Every sign-in goes through /api/os/auth/login, so
// two-step sign-in cannot be skipped (lib/os/two-factor.ts). A right password
// or email code either signs in at once, or returns a pending ticket for the
// second step: the authenticator code, or a first-time setup when the firm
// requires it. Pages other than /login hand a pending ticket to /login.
import { pb } from './pb';

export type PendingStep = 'code' | 'setup';
export interface Pending { pending: string; step: PendingStep; email: string }
export type LoginReply = { token: string; record: any; recovery_left?: number; recovery_codes?: string[]; platform_session?: string } | Pending;

export class LoginError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function authApi<T = LoginReply>(body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/os/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new LoginError(0, 'Cannot reach the firm server.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new LoginError(res.status, data?.error || 'Cannot reach the firm server.');
  return data as T;
}

export const isPending = (r: LoginReply): r is Pending => 'pending' in r && !!r.pending;

const PLATFORM_KEY = 'cgpt.platform.session';

/** Keep the session this browser was handed. Returns the signed-in record. */
export function keepSession(r: { token: string; record: any; platform_session?: string }) {
  pb().authStore.save(r.token, r.record);
  if (r.platform_session) { try { sessionStorage.setItem(PLATFORM_KEY, r.platform_session); } catch { /* private mode */ } }
  return r.record;
}

export const signInWithPassword = (email: string, password: string) => authApi({ action: 'password', email: email.trim(), password });
export const signInWithEmailCode = (otpId: string, code: string) => authApi({ action: 'email-code', otpId, code });

// A ticket passed from another page (invitation, setup, OAuth consent) to /login.
const PENDING_KEY = 'cgpt.login.pending';

export function stashPending(p: Pending) {
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(p)); } catch { /* private mode: they sign in again */ }
}

export function takePending(): Pending | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return p?.pending && (p.step === 'code' || p.step === 'setup') ? p : null;
  } catch { return null; }
}

/** Sign in from a page that is not /login: done here, or off to /login for the second step. */
export async function signInOrContinue(email: string, password: string, next: string): Promise<any | null> {
  const r = await signInWithPassword(email, password);
  if (!isPending(r)) return keepSession(r);
  stashPending(r);
  window.location.href = `/login?next=${encodeURIComponent(next)}`;
  return null;
}
