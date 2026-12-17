/**
 * Push notifications via Firebase Cloud Messaging (FCM).
 *
 * On Cloud Run, firebase-admin authenticates with Application Default
 * Credentials from the runtime service account — no key file needed. Grant that
 * SA the "Firebase Cloud Messaging API" usage on the project.
 *
 * Device/web push tokens are stored per user in a `push_tokens` PocketBase
 * collection: { user_id (relation), token (text), platform (web|ios|android) }.
 */
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import type PocketBase from 'pocketbase';
import { config } from './config.js';

let initialized = false;

/**
 * Turn an assistant answer (markdown) into a clean single-line push preview.
 * Notifications render plain text only — raw markdown (#, **, `, bullets, links,
 * tables) shows up as literal noise on the lock screen — so strip the syntax and
 * collapse everything to one readable line. Adds an ellipsis when truncated.
 */
export function pushPreview(text: string, max = 120): string {
  let s = (text || '')
    .replace(/```[\s\S]*?```/g, ' ')               // fenced code blocks
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')          // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')        // links → visible text
    .replace(/`+/g, '')                             // inline-code backticks
    .replace(/\*+/g, '')                            // bold/italic asterisks (also '*' bullets)
    .replace(/~~/g, '')                             // strikethrough
    .replace(/^\s{0,3}(#{1,6}\s+|>\s+|[-+]\s+|\d+\.\s+)/gm, '') // headings/quotes/bullets/ordered
    .replace(/\|/g, ' ')                            // table pipes
    .replace(/\s+/g, ' ')                           // collapse all whitespace + newlines
    .trim();
  if (s.length > max) s = s.slice(0, max - 1).trimEnd() + '…';
  return s;
}

function ensureInit(): boolean {
  if (!config.enablePush) return false;
  if (initialized) return true;
  if (!getApps().length) {
    initializeApp({
      credential: applicationDefault(),
      projectId: config.firebaseProjectId || undefined,
    });
  }
  initialized = true;
  return true;
}

// How recent a presence heartbeat must be for us to treat the user as still
// "actively viewing" a chat. Web/mobile clients heartbeat every ~25s while the
// chat is on screen; 60s gives a two-miss tolerance before a quiet client (tab
// hidden, app backgrounded/closed) is considered "away" and eligible for push.
const PRESENCE_WINDOW_MS = 60_000;

/**
 * True if any of the user's clients is actively viewing `chatId` right now.
 * When true we suppress the run-complete push — the answer is already on their
 * screen. On any error (collection missing, query fails) we default to `false`
 * so a presence hiccup never silently swallows a legitimate notification.
 */
async function isUserActiveOnChat(pb: PocketBase, userId: string, chatId: string): Promise<boolean> {
  try {
    const rows = await pb.collection('chat_presence').getFullList({
      filter: `user_id = "${userId}" && chat_id = "${chatId}"`,
      fields: 'updated',
    });
    const now = Date.now();
    return rows.some((r: any) => {
      // PocketBase serializes dates as "YYYY-MM-DD HH:mm:ss.SSSZ"; normalize the
      // space to 'T' so Date.parse reads it as a proper UTC ISO timestamp.
      const t = Date.parse(String(r.updated).replace(' ', 'T'));
      return Number.isFinite(t) && now - t < PRESENCE_WINDOW_MS;
    });
  } catch (err) {
    console.warn('[notify] presence check failed:', (err as Error).message);
    return false;
  }
}

async function tokensForUser(pb: PocketBase, userId: string): Promise<string[]> {
  try {
    const res = await pb.collection('push_tokens').getFullList({
      filter: `user_id = "${userId}"`,
      fields: 'token',
    });
    return res.map((r: any) => r.token).filter(Boolean);
  } catch (err) {
    console.warn('[notify] could not load push tokens:', (err as Error).message);
    return [];
  }
}

export async function notifyRunComplete(
  pb: PocketBase,
  opts: { userId: string; chatId: string; runId: string; title: string; body: string; success: boolean },
): Promise<void> {
  if (!ensureInit()) return;

  // Only notify when the user is AWAY from this chat. If they're actively
  // viewing it (web tab focused / mobile chat screen foregrounded), the result
  // streams in front of them and a push would be redundant noise. Navigating to
  // another screen, switching tabs, or closing the app stops the heartbeat and
  // makes them eligible for the push again — on every device they have a token.
  if (await isUserActiveOnChat(pb, opts.userId, opts.chatId)) return;

  const tokens = await tokensForUser(pb, opts.userId);
  if (!tokens.length) return;

  try {
    await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: opts.title, body: opts.body },
      data: {
        type: opts.success ? 'run_completed' : 'run_failed',
        chatId: opts.chatId,
        runId: opts.runId,
      },
      // Deep-link web clients to the chat when tapped.
      webpush: { fcmOptions: { link: `/dashboard/assistant/${opts.chatId}` } },
      // iOS: show notification while app is in background; include deep-link data.
      apns: {
        payload: {
          aps: { alert: { title: opts.title, body: opts.body }, sound: 'default', badge: 1 },
          chatId: opts.chatId,
          runId: opts.runId,
        },
      },
      // Android: high-priority delivery so the notification arrives promptly.
      android: { priority: 'high' },
    });
  } catch (err) {
    console.warn('[notify] FCM send failed:', (err as Error).message);
  }
}

/**
 * Push for background jobs (intake / review). Unlike notifyRunComplete there is
 * no chat-presence gating — jobs have no chat screen streaming the result in
 * front of the user — and the deep link points at the domain page instead.
 */
export async function notifyJobComplete(
  pb: PocketBase,
  opts: { userId: string; runId: string; title: string; body: string; link: string; success: boolean },
): Promise<void> {
  if (!ensureInit()) return;
  const tokens = await tokensForUser(pb, opts.userId);
  if (!tokens.length) return;
  try {
    await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: opts.title, body: opts.body },
      data: {
        type: opts.success ? 'run_completed' : 'run_failed',
        runId: opts.runId,
        link: opts.link,
      },
      webpush: { fcmOptions: { link: opts.link } },
      apns: {
        payload: {
          aps: { alert: { title: opts.title, body: opts.body }, sound: 'default', badge: 1 },
          runId: opts.runId,
          link: opts.link,
        },
      },
      android: { priority: 'high' },
    });
  } catch (err) {
    console.warn('[notify] FCM job send failed:', (err as Error).message);
  }
}
