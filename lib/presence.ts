'use client';

/**
 * Chat presence heartbeat (web).
 *
 * Records which chat this browser tab is *actively viewing* into the
 * `chat_presence` PocketBase collection so the agent worker can decide whether a
 * finished run warrants a push notification. The rule (enforced worker-side in
 * `agent-worker/src/notify.ts`): if the user is actively viewing the chat, the
 * answer is already on their screen — skip the push. If they've switched tabs,
 * navigated to another chat, or closed the tab, send it (to every device).
 *
 * Mechanics:
 *   - While the chat is visible we write { chat_id } and refresh it every ~25s.
 *   - When the tab is hidden we write chat_id = '' (away) immediately.
 *   - On unmount / chat change we write '' (away) for the old chat.
 *   - A client that just stops (tab closed, crash) leaves a stale row; the worker
 *     treats rows older than its presence window as "away", so abrupt closes
 *     still deliver a push after that grace period.
 *
 * One row per (user_id, client_id). The client_id is stable per tab/session.
 */
import { useEffect } from 'react';
import { pb } from './pocketbase';

const HEARTBEAT_MS = 25_000;
const CLIENT_ID_KEY = 'lisa_presence_client_id';

function currentUserId(): string | undefined {
  const store: any = pb.authStore;
  return store.record?.id || store.model?.id;
}

/** Stable id for this tab so multiple tabs/devices don't clobber each other's row. */
function getClientId(): string {
  try {
    let id = sessionStorage.getItem(CLIENT_ID_KEY);
    if (!id) {
      id = `web_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
      sessionStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  } catch {
    // Private mode / storage disabled — fall back to a per-load id.
    return `web_${Math.random().toString(36).slice(2)}`;
  }
}

// Cache the presence record id so steady-state heartbeats are a single update().
let presenceRecordId: string | null = null;

async function writePresence(chatId: string): Promise<void> {
  const uid = currentUserId();
  if (!uid) return;
  const clientId = getClientId();
  try {
    if (presenceRecordId) {
      await pb.collection('chat_presence').update(presenceRecordId, { chat_id: chatId });
      return;
    }
    const existing = await pb.collection('chat_presence').getList(1, 1, {
      filter: `user_id = "${uid}" && client_id = "${clientId}"`,
    });
    if (existing.items.length) {
      presenceRecordId = existing.items[0].id;
      await pb.collection('chat_presence').update(presenceRecordId, { chat_id: chatId });
    } else {
      const rec = await pb.collection('chat_presence').create({
        user_id: uid,
        client_id: clientId,
        chat_id: chatId,
        platform: 'web',
      });
      presenceRecordId = rec.id;
    }
  } catch (err: any) {
    // A deleted/expired row throws 404 on update — drop the cache and let the
    // next heartbeat recreate it.
    if (err?.status === 404) presenceRecordId = null;
    console.warn('[presence] write failed:', err?.message);
  }
}

/**
 * Heartbeat presence for the given chat while this component is mounted. Pass the
 * active chatId; pass undefined to record nothing. No-op on the server.
 */
export function useChatPresence(chatId: string | undefined): void {
  useEffect(() => {
    if (!chatId || typeof document === 'undefined') return;

    const isVisible = () => document.visibilityState === 'visible';
    const beat = () => { void writePresence(isVisible() ? chatId : ''); };

    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', beat);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
      // Mark "away" when leaving this chat so a run that finishes right after
      // navigation still notifies.
      void writePresence('');
    };
  }, [chatId]);
}
