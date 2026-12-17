// When a conversation looks stuck, and the way out ("Stop and process"); also
// the restore window, when a speaker's name is shown, and the progress stages.
// Pure, shared by the web page, the server and (as constants) the phone app's
// conversation screen (os-mobile/lib/features/listening/conversation_screen.dart).
//
//  - recording, but no recorded piece has reached the server for 3 minutes:
//    the phone may have died or lost its connection; Nyaya Setu can read what it has.
//  - processing for more than 10 minutes: the work was cut off (a restart);
//    asking again runs the final transcription pass and the job again.
// The engine's sweeper (engine/src/conversation.ts sweepStuckConversations)
// marks recording with no piece for 2 hours and processing for 30 minutes as
// failed, with Try again.
import type { ConversationProgress, ConversationStage } from './types';
import { terms } from './country';

export const RECORDING_STALL_MS = 3 * 60_000;
export const PROCESSING_STALE_MS = 10 * 60_000;

export type Stuck = 'recording_stalled' | 'processing_stale' | null;

/** `updated` moves with every piece the server keeps and every status change. */
export function stuckState(c: { status?: string; updated?: string } | null | undefined, now = Date.now()): Stuck {
  if (!c) return null;
  const age = now - Date.parse(String(c.updated || '').replace(' ', 'T'));
  if (!Number.isFinite(age)) return null;
  if (c.status === 'recording' && age > RECORDING_STALL_MS) return 'recording_stalled';
  if (c.status === 'processing' && age > PROCESSING_STALE_MS) return 'processing_stale';
  return null;
}

export const STUCK_TEXT: Record<Exclude<Stuck, null>, { title: string; body: string }> = {
  recording_stalled: {
    title: 'No new audio has reached Nyaya Setu for a few minutes',
    body: 'If the recording has stopped, Nyaya Setu can read what it has. Everything recorded so far is kept.',
  },
  processing_stale: {
    title: 'Nyaya Setu is taking longer than it should',
    body: 'The reading was probably interrupted. Nyaya Setu can start it again; nothing recorded is lost.',
  },
};

// ── Recently discarded (pilot: nothing is deleted) ─────────────────────────
// Discard moves a conversation to Recently discarded; it can be restored for
// this long (the phone mirrors the number as a constant). After that it leaves
// the list and cannot be restored from the app, but the data stays.

export const RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const RESTORE_EXPIRED_TEXT = 'This recording was discarded more than 24 hours ago';

const when = (iso: string | undefined | null) => Date.parse(String(iso || '').replace(' ', 'T'));

/** Whether a discarded conversation can still be restored, until when, and whole hours left (for "Restorable for N h"). */
export function restoreState(c: { status?: string; discarded_at?: string; updated?: string } | null | undefined, now = Date.now()) {
  // Discarded before discarded_at existed: its last change is when.
  const at = c?.status === 'discarded' ? (Number.isFinite(when(c.discarded_at)) ? when(c.discarded_at) : when(c.updated)) : NaN;
  if (!Number.isFinite(at)) return { restorable: false, until: '', hours_left: 0 };
  const until = at + RESTORE_WINDOW_MS;
  const left = until - now;
  return { restorable: left > 0, until: new Date(until).toISOString(), hours_left: left > 0 ? Math.max(1, Math.ceil(left / 3_600_000)) : 0 };
}

// ── Speaker names ──────────────────────────────────────────────────────────

/** A name Nyaya Setu found is shown from this confidence; one the lawyer typed always. */
export const NAME_SHOWN_CONFIDENCE = 0.8;

/**
 * The speaker's name to show, or '' (then "Speaker A"). A name with no
 * confidence comes from a record made before names were scored, when Nyaya Setu only
 * gave a name that was said in the conversation, so it is shown.
 */
export function shownName(s: { name?: string; name_confidence?: number | null; edited?: boolean } | null | undefined): string {
  const name = String(s?.name || '').trim();
  if (!name) return '';
  if (s?.edited || s?.name_confidence == null) return name;
  return Number(s.name_confidence) >= NAME_SHOWN_CONFIDENCE ? name : '';
}

// ── Progress after Send to Nyaya Setu ────────────────────────────────────────────
// The phone and web show "sending" from their own upload queue; the server
// writes "transcribing" when the final pass starts and the engine job the
// stages after it (engine/src/conversation.ts keeps the same numbers).

export type ProgressStage = ConversationStage;
export const PROGRESS_PCT: Record<Exclude<ProgressStage, 'failed'>, number> = { sending: 0, transcribing: 10, understanding: 40, matching: 65, gaps: 85, done: 100 };
/** Seconds the engine's stages take, roughly (about 60 s in all). */
export const ENGINE_STAGE_SECONDS = { understanding: 40, matching: 5, gaps: 15 } as const;
export const PROGRESS_TEXT: Record<ProgressStage, string> = {
  sending: 'Sending recording', transcribing: 'Transcribing', understanding: 'Understanding the conversation',
  get matching() { return `Checking your ${terms().matters}`; }, gaps: 'Finding what is missing', done: 'Done', failed: 'Nyaya Setu could not finish',
};

/** Seconds the final transcription pass takes, roughly: 20 s plus 0.12 s per second of audio. */
export const transcribeSeconds = (audioSeconds: number) => Math.round(20 + 0.12 * Math.max(0, Number(audioSeconds) || 0));

/** Seconds left from the start of a stage (recomputed at each stage); null when unknown. */
export function etaSeconds(stage: ProgressStage, audioSeconds = 0): number | null {
  const e = ENGINE_STAGE_SECONDS;
  switch (stage) {
    case 'sending': case 'transcribing': return transcribeSeconds(audioSeconds) + e.understanding + e.matching + e.gaps;
    case 'understanding': return e.understanding + e.matching + e.gaps;
    case 'matching': return e.matching + e.gaps;
    case 'gaps': return e.gaps;
    case 'done': return 0;
    default: return null;
  }
}

/** The `progress` value to write at the start of a stage. */
export function progressAt(stage: ProgressStage, audioSeconds = 0, now = new Date(), pct?: number): ConversationProgress {
  return { stage, pct: pct ?? (stage === 'failed' ? 0 : PROGRESS_PCT[stage]), eta_seconds: etaSeconds(stage, audioSeconds), updated: now.toISOString() };
}

/** "About 2 min left", "Less than a minute left", or '' when unknown. */
export function etaText(eta: number | null | undefined): string {
  if (eta == null || !Number.isFinite(eta) || eta <= 0) return '';
  if (eta < 60) return 'Less than a minute left';
  return `About ${Math.round(eta / 60)} min left`;
}
