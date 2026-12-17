// What the top progress bar and the upload line say. The server writes
// `progress` from transcribing onward; "sending" comes from this browser's own
// upload queue. Pure.
import type { ConversationProgress, ProgressStage } from './types';
import { terms } from '@/lib/os/country';

export const STAGE_TEXT: Record<ProgressStage, string> = {
  sending: 'Sending recording',
  transcribing: 'Transcribing',
  understanding: 'Understanding the conversation',
  get matching() { return `Checking your ${terms().matters}`; },
  gaps: 'Finding what is missing',
  done: 'Done',
  failed: 'Nyaya Setu could not finish',
};

export const KEEP_OPEN_TEXT = 'Keep Nyaya Setu open until your recording is sent';

export const piecesSentText = (sent: number, total: number) => `${sent} of ${total} pieces sent`;

/** Seconds still to go: the server's estimate less the time since it was written. */
export function remainingSeconds(p: Pick<ConversationProgress, 'eta_seconds' | 'updated'> | null | undefined, now = Date.now()): number | null {
  if (!p || p.eta_seconds == null || !Number.isFinite(p.eta_seconds)) return null;
  const at = Date.parse(String(p.updated || '').replace(' ', 'T'));
  const gone = Number.isFinite(at) ? Math.max(0, (now - at) / 1000) : 0;
  return Math.max(0, p.eta_seconds - gone);
}

/** "About 2 min left"; under half a minute "Almost done"; nothing when unknown. */
export function etaText(seconds: number | null): string {
  if (seconds == null) return '';
  if (seconds <= 30) return 'Almost done';
  return `About ${Math.max(1, Math.ceil(seconds / 60))} min left`;
}

export interface UploadQueue { sent: number; total: number; online: boolean }

/** While recording, the upload line shows only when pieces are really waiting: more than one queued, or offline. */
export function showUploadState(q: UploadQueue): boolean {
  const queued = Math.max(0, q.total - q.sent);
  return queued > 1 || !q.online;
}

export function uploadLine(q: UploadQueue): string {
  const queued = Math.max(0, q.total - q.sent);
  if (!q.online) return queued ? `Offline. ${queued} waiting to send` : 'Offline. Recording continues';
  return `${queued} waiting to send`;
}

export interface BarView { stage: ProgressStage; text: string; pct: number | null; eta: string; sending?: { sent: number; total: number } }

/**
 * The bar for one conversation, or null when there is nothing to show.
 * `local` is this browser's queue while it is still sending after Send to Nyaya Setu.
 */
export function barView(c: { status: string; progress?: ConversationProgress | null } | null, local: UploadQueue | null, now = Date.now()): BarView | null {
  if (local && local.total > local.sent) {
    const pct = Math.round((local.sent / Math.max(1, local.total)) * 15);
    return { stage: 'sending', text: STAGE_TEXT.sending, pct, eta: '', sending: { sent: local.sent, total: local.total } };
  }
  if (!c) return null;
  if (local) return { stage: 'sending', text: STAGE_TEXT.sending, pct: 15, eta: '' }; // all sent, asking Nyaya Setu to start
  if (c.status !== 'processing') return null;
  const p = c.progress;
  if (!p || p.stage === 'done' || p.stage === 'failed' || p.stage === 'sending') return { stage: 'transcribing', text: 'Nyaya Setu is reading the conversation', pct: null, eta: '' };
  return { stage: p.stage, text: STAGE_TEXT[p.stage], pct: Math.max(0, Math.min(100, Number(p.pct) || 0)), eta: etaText(remainingSeconds(p, now)) };
}
