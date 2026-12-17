// (server-only) Shared helpers for the Office add-in API.
// Task panes are served by this app, so every call is same-origin. Browser
// calls from any other origin are refused rather than opening a CORS surface.
import { HttpError } from '@/lib/os/server';

export function requestOrigin(req: Request) {
  const u = new URL(req.url);
  const proto = (req.headers.get('x-forwarded-proto') || u.protocol.replace(':', '')).split(',')[0].trim();
  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || u.host).split(',')[0].trim();
  return `${proto}://${host}`;
}

export function sameOriginOnly(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin || origin === 'null') return; // same-origin GETs and non-browser callers omit it
  let host = '';
  try { host = new URL(origin).host; } catch { throw new HttpError(403, 'Cross-origin requests are not allowed'); }
  const self = new URL(requestOrigin(req)).host;
  if (host !== self && host !== new URL(req.url).host) throw new HttpError(403, 'Cross-origin requests are not allowed');
}

export const ADDIN_NAMES = { word: 'Word add-in', outlook: 'Outlook add-in' } as const;
export type AddinHost = keyof typeof ADDIN_NAMES;
export const hostOf = (v: unknown): AddinHost => (v === 'outlook' ? 'outlook' : 'word');

/**
 * The address the edge proxy saw. Traefik appends the real peer to
 * X-Forwarded-For, so the last entry is trusted and the first (client-set) is not.
 */
export function clientIp(req: Request) {
  const xff = (req.headers.get('x-forwarded-for') || '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff[xff.length - 1] || req.headers.get('x-real-ip') || 'local';
}

/**
 * In-memory failure counter for sign-in style endpoints (per server instance).
 * After `max` failures inside `windowMs` a key is locked until the window ends.
 */
export function failureLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  const live = (k: string, now: number) => { const h = hits.get(k); return h && h.reset > now ? h : null; };
  return {
    /** Seconds until the first locked key frees up, or 0 when none is locked. */
    locked(keys: string[], now = Date.now()) {
      const waits = keys.map((k) => live(k, now)).filter((h) => h && h.n >= max).map((h) => Math.ceil((h!.reset - now) / 1000));
      return waits.length ? Math.max(...waits) : 0;
    },
    fail(keys: string[], now = Date.now()) {
      for (const k of keys) {
        const h = live(k, now);
        if (h) h.n++; else hits.set(k, { n: 1, reset: now + windowMs });
      }
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    },
    clear(keys: string[]) { for (const k of keys) hits.delete(k); },
  };
}
