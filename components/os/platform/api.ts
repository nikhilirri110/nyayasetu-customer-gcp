'use client';
// Browser client for /api/os/platform/*: the sign-in token plus the platform
// session issued after the authenticator code. The session lives in
// sessionStorage, so closing the tab asks for a code again.
import { pb } from '@/lib/os/pb';

const KEY = 'cgpt.platform.session';

export function platformSession(): string {
  try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; }
}
export function setPlatformSession(v: string) {
  try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch { /* private mode: code asked each load */ }
  window.dispatchEvent(new Event('cgpt-platform-session'));
}

export class NeedsCode extends Error {}

export async function platformApi<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${pb().authStore.token}`);
  const s = platformSession();
  if (s) headers.set('x-platform-session', s);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`/api/os/platform${path}`, { ...init, headers, body });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (res.status === 428) { setPlatformSession(''); throw new NeedsCode(data?.error || 'Enter your code'); }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

export const money = (n: number, currency = 'USD') => {
  try { return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, maximumFractionDigits: currency === 'INR' ? 0 : 2 }).format(n || 0); } catch { return `${currency} ${Math.round(n || 0)}`; }
};

export const shortDate = (s?: string) => {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const ago = (s?: string) => {
  if (!s) return 'Never';
  const t = Date.parse(String(s).replace(' ', 'T'));
  if (!t) return 'Never';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 2) return 'Just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 45 ? `${d} days ago` : shortDate(s);
};
