// Recently discarded: which recordings are listed, how long each can still be
// restored, and the row text. Pure.
import { RESTORE_WINDOW_MS } from '@/lib/os/conversation-stuck';
import type { ConversationAudio, ConversationSegment } from '@/lib/os/types-pilot';

const HOUR = 60 * 60 * 1000;

/** PocketBase stores dates as "2026-10-19 10:00:00.000Z" and compares them as text, so the filter uses the same form. */
export const pbDateString = (ms: number) => new Date(ms).toISOString().replace('T', ' ');

const parse = (s?: string | null) => (s ? Date.parse(String(s).replace(' ', 'T')) : NaN);

/** The Trash list filter (contract): my discarded recordings from the last 24 hours. */
export function trashFilter(userId: string, now = Date.now()): string {
  const me = String(userId).replace(/[^a-zA-Z0-9_]/g, '');
  return `status = "discarded" && discarded_at >= "${pbDateString(now - RESTORE_WINDOW_MS)}" && started_by = "${me}"`;
}

/** Milliseconds left to restore; 0 when the window has passed or the date is unknown. */
export function restoreMsLeft(discardedAt: string | null | undefined, now = Date.now()): number {
  const at = parse(discardedAt);
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, at + RESTORE_WINDOW_MS - now);
}

export const isRestorable = (discardedAt: string | null | undefined, now = Date.now()) => restoreMsLeft(discardedAt, now) > 0;

/** Whole hours left, rounded up: 23 h 10 min reads "24 h", 5 minutes reads "1 h". */
export const restoreHoursLeft = (discardedAt: string | null | undefined, now = Date.now()) => Math.ceil(restoreMsLeft(discardedAt, now) / HOUR);

export const restoreLabel = (hours: number) => `Restorable for ${hours} h`;

/** Recording length in seconds: the kept pieces if known, else where the last words end. */
export function recordingSeconds(c: { audio?: ConversationAudio[] | null; segments?: ConversationSegment[] | null }): number {
  const pieces = (c.audio || []).reduce((n, a) => n + (Number(a.seconds) || 0), 0);
  if (pieces > 0) return Math.round(pieces);
  return Math.round((c.segments || []).reduce((n, s) => Math.max(n, Number(s.end) || 0), 0));
}

/** "45 s", "3 min", "1 h 05 min". */
export function lengthLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** The first thing said, on one line, or "No transcript yet". */
export function firstLine(segments: ConversationSegment[] | null | undefined, max = 140): string {
  const first = [...(segments || [])].sort((a, b) => a.i - b.i).find((s) => s.text?.trim());
  if (!first) return 'No transcript yet';
  const t = first.text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 3).trimEnd()}...` : t;
}
