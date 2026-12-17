'use client';

/**
 * Mounts once in the dashboard: registers this browser for web push (so the
 * agent worker can notify on background-run completion) and surfaces foreground
 * pushes as toasts. No-op until Firebase env vars are configured (see lib/push).
 */
import { useEffect } from 'react';
import { toast } from 'sonner';
import { registerPushToken, onForegroundPush } from '@/lib/push';

export function PushRegistrar() {
  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      // Register (and wait for the SW) BEFORE attaching the foreground listener,
      // so getMessaging() is linked to the active service worker.
      await registerPushToken();
      if (cancelled) return;
      unsub = await onForegroundPush((payload) => {
        if (window.localStorage.getItem('lisa:settings:notify:foregroundToasts') === 'false') return;
        const n = payload?.notification;
        if (n?.title) toast(n.title, { description: n.body });
      });
    })();
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  return null;
}
