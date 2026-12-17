'use client';
// Calls to the round 2 /api/os endpoints. Unlike osApi these return the
// status and body instead of throwing, so a screen can tell "not there yet"
// (404/405 before the backend lands) from a real error, and read a 428 body
// (an acknowledgement is needed first).
import { pb } from '@/lib/os/pb';

export interface ApiResult<T = any> { ok: boolean; status: number; data: T; error: string }

export async function osCall<T = any>(path: string, init: { method?: string; json?: unknown; form?: FormData } = {}): Promise<ApiResult<T>> {
  const headers = new Headers({ Authorization: `Bearer ${pb().authStore.token}` });
  let body: BodyInit | undefined;
  if (init.form) body = init.form;
  else if (init.json !== undefined) { headers.set('Content-Type', 'application/json'); body = JSON.stringify(init.json); }
  try {
    const res = await fetch(`/api/os${path}`, { method: init.method || (body ? 'POST' : 'GET'), headers, body });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { ok: res.ok, status: res.status, data, error: res.ok ? '' : String(data?.error || `Request failed (${res.status})`) };
  } catch (e: any) {
    return { ok: false, status: 0, data: null as T, error: e?.message || 'Network error' };
  }
}

/** The endpoint is not deployed yet (the screens stay quiet about it). */
export const notThereYet = (r: Pick<ApiResult, 'status'>) => r.status === 404 || r.status === 405;

/** Words for a failed call: "not available yet" for a missing endpoint, else the server's message. */
export const callError = (r: ApiResult) => (notThereYet(r) ? 'This is not available on this site yet.' : r.error);
