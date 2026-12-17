// (server-only) "Call me when it's done" from the Nyaya Setu voice panel.
//
// ask_lisa takes one to four minutes and runs in the app (/api/os/voice/tool),
// which keeps going when the lawyer closes the panel or the tab. The voice
// model calls call_when_ready while an answer is still running; when that
// answer lands, the app phones the lawyer's verified number with it (the same
// call back row the phone line uses for a late answer). One app process holds
// this state, like the phone line's live calls.
import { recordLateAnswer } from '@/lib/os/conversations';
import { scheduleCallback } from '@/lib/os/phone/server';
import type { UserRecord } from '@/lib/os/types';

const WANT_FOR_MS = 15 * 60_000;
const running = new Map<string, number>();
const wanted = new Map<string, number>();

export function askStarted(userId: string) {
  running.set(userId, (running.get(userId) || 0) + 1);
}

/** The lawyer asked to be phoned with the answer. False when nothing is running. */
export function wantCall(userId: string, now = Date.now()): boolean {
  if (!running.get(userId)) return false;
  wanted.set(userId, now + WANT_FOR_MS);
  return true;
}

export function callWanted(userId: string, now = Date.now()): boolean {
  return (wanted.get(userId) || 0) > now;
}

/**
 * An answer finished (or failed). If the lawyer asked for a call, place it now
 * with the answer and keep the answer in their memory. Returns whether a call
 * was placed.
 */
export async function askFinished(user: UserRecord, question: string, answer: string, ok: boolean): Promise<boolean> {
  const left = Math.max(0, (running.get(user.id) || 0) - 1);
  if (left) running.set(user.id, left); else running.delete(user.id);
  const want = callWanted(user.id);
  if (!left) wanted.delete(user.id);
  if (!want || !ok || !answer.trim()) return false;
  const at = new Date().toISOString();
  await recordLateAnswer(user, `voice-ready:${user.id}:${at}`, { question: question.slice(0, 1000), status: 'answered', answer: answer.slice(0, 4000), at }).catch(() => {});
  const r = await scheduleCallback(user, 0, `the answer to: ${question.slice(0, 200)}`, answer);
  return r.status !== 'error';
}

/** Tests only. */
export function resetCallWhenReady() {
  running.clear();
  wanted.clear();
}
