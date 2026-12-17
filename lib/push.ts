'use client';

/**
 * Web push registration (Firebase Cloud Messaging). Registers this browser's FCM
 * token into the `push_tokens` PocketBase collection so the agent worker can
 * notify the user when a background run completes — even with the tab closed.
 *
 * Activates only when the NEXT_PUBLIC_FIREBASE_* env vars + VAPID key are set;
 * otherwise every function is a safe no-op (the app works fine without push).
 *
 * Setup (one-time, Firebase console → Project settings):
 *   - General → Your apps → Web app → copy the config → NEXT_PUBLIC_FIREBASE_*
 *   - Cloud Messaging → Web Push certificates → key pair → NEXT_PUBLIC_FIREBASE_VAPID_KEY
 */
import { pb } from './pocketbase';

let cachedToken: string | null = null;
let registering = false;

function firebaseConfig(): Record<string, string> | null {
  const cfg = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
  };
  return Object.values(cfg).every(Boolean) ? cfg : null;
}

export function pushConfigured(): boolean {
  return !!firebaseConfig() && !!process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
}

function currentUserId(): string | undefined {
  const store: any = pb.authStore;
  return store.record?.id || store.model?.id;
}

/** Request permission, get the FCM token, and store it for this user. No-op if unconfigured. */
export async function registerPushToken(): Promise<void> {
  if (typeof window === 'undefined' || !pushConfigured()) return;
  if (!('serviceWorker' in navigator) || !('Notification' in window)) return;
  const uid = currentUserId();
  if (!uid || registering) return;
  registering = true;

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return;

    const cfg = firebaseConfig()!;
    const { initializeApp, getApps } = await import('firebase/app');
    const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
    if (!(await isSupported())) return;

    const app = getApps().length ? getApps()[0] : initializeApp(cfg);
    // Standard FCM SW (config is inlined in the file). getToken/onMessage link to
    // this registration at scope '/'.
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    // Wait for the SW to be active — getToken needs it (else "no active Service Worker").
    await navigator.serviceWorker.ready;

    const token = await getToken(getMessaging(app), {
      vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });
    if (!token || token === cachedToken) return;
    cachedToken = token;
    await upsertToken(uid, token);
  } catch (err) {
    console.warn('[push] registration failed:', (err as Error)?.message);
  } finally {
    registering = false;
  }
}

async function upsertToken(uid: string, token: string): Promise<void> {
  try {
    const existing = await pb.collection('push_tokens').getList(1, 1, {
      filter: `user_id = "${uid}" && token = "${token}"`,
    });
    if (existing.items.length) return;
    await pb.collection('push_tokens').create({ user_id: uid, token, platform: 'web' });
  } catch (err) {
    console.warn('[push] token upsert failed:', (err as Error)?.message);
  }
}

/** Subscribe to foreground push messages (tab focused). Returns an unsubscribe fn. */
export async function onForegroundPush(cb: (payload: any) => void): Promise<() => void> {
  if (!pushConfigured()) return () => {};
  try {
    const cfg = firebaseConfig()!;
    const { initializeApp, getApps } = await import('firebase/app');
    const { getMessaging, onMessage, isSupported } = await import('firebase/messaging');
    if (!(await isSupported())) return () => {};
    const app = getApps().length ? getApps()[0] : initializeApp(cfg);
    return onMessage(getMessaging(app), cb);
  } catch {
    return () => {};
  }
}
