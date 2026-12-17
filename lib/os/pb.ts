'use client';
// Browser PocketBase client for Nyaya Setu (v5).
// Reads only; every mutation goes through /api/os/* so the server can
// evaluate policy and write the audit trail.
import PocketBase from 'pocketbase';
import type { UserRecord } from './types';

export const OS_PB_URL = process.env.NEXT_PUBLIC_OS_PB_URL || 'http://127.0.0.1:8091';

/** A path such as "/pb" means "PocketBase through this site" (app/pb/api): works on any hostname. */
const baseUrl = () => (OS_PB_URL.startsWith('/') && typeof window !== 'undefined' ? window.location.origin + OS_PB_URL : OS_PB_URL);

let client: PocketBase | null = null;

export function pb(): PocketBase {
  if (!client) {
    client = new PocketBase(baseUrl());
    client.autoCancellation(false);
    // Signing out drops the Nyaya Setu voice transcript and recap kept in this tab.
    client.authStore.onChange((token) => {
      if (token || typeof sessionStorage === 'undefined') return;
      try {
        for (const k of Object.keys(sessionStorage)) if (k.startsWith('cgpt.voice.lines.') || k === 'cgpt.voice.recap') sessionStorage.removeItem(k);
      } catch { /* private mode */ }
    });
  }
  return client;
}

export function currentUser(): UserRecord | null {
  const rec = pb().authStore.record as unknown as UserRecord | null;
  return pb().authStore.isValid ? rec : null;
}

/**
 * fetch() wrapper for /api/os routes: attaches the PocketBase token. `token`
 * sends that token instead of the site's own session, without reading or
 * writing it (the phone app's hosted Drive page).
 */
export async function osApi<T = any>(path: string, init: RequestInit & { json?: unknown; token?: string } = {}): Promise<T> {
  const { token, json, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set('Authorization', `Bearer ${token ?? pb().authStore.token}`);
  let body = rest.body;
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(json);
  }
  const res = await fetch(`/api/os${path}`, { ...rest, headers, body });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

/** Protected file URL (sources / work products). */
export async function fileUrl(record: { id: string; collectionName?: string; collectionId?: string }, filename: string): Promise<string> {
  const token = await pb().files.getToken();
  return pb().files.getURL(record as any, filename, { token });
}
