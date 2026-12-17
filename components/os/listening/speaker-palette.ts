// Speaker colours and badge text, shared in meaning with the phone app
// (os-mobile). Label order A..H maps to palette index 0..7; later labels wrap.
// Pure: no React here, so the mapping is tested on its own.
import { ROLE_LABEL, type SpeakerRole } from '@/lib/os/types-pilot';
import type { SpeakerInfo } from './types';
import { NAME_SHOWN_CONFIDENCE, shownName } from '@/lib/os/conversation-stuck';

export interface SpeakerColour { lightBg: string; lightFg: string; darkBg: string; darkFg: string }

export const SPEAKER_PALETTE: readonly SpeakerColour[] = [
  { lightBg: '#E3F0E8', lightFg: '#1B5E3B', darkBg: '#1E3A2B', darkFg: '#8FD0A9' },
  { lightBg: '#E6EEF9', lightFg: '#1F4E8C', darkBg: '#1E2D44', darkFg: '#9CBDEB' },
  { lightBg: '#F7EBDD', lightFg: '#8A4B12', darkBg: '#3E2C1A', darkFg: '#E9B57E' },
  { lightBg: '#F1E6F5', lightFg: '#6B2E84', darkBg: '#35233D', darkFg: '#D1A6E3' },
  { lightBg: '#E2F2F3', lightFg: '#1D6168', darkBg: '#1B3537', darkFg: '#87CED4' },
  { lightBg: '#F8E4E6', lightFg: '#932F3B', darkBg: '#3E2226', darkFg: '#EDA3AC' },
  { lightBg: '#EEF0DC', lightFg: '#5A6316', darkBg: '#2F331B', darkFg: '#C4CF7E' },
  { lightBg: '#ECE8E2', lightFg: '#5B4E3E', darkBg: '#312C26', darkFg: '#CBBFAE' },
];

/**
 * "A" -> 0 ... "H" -> 7, "I" -> 0 again. Multi-letter labels count on like
 * spreadsheet columns ("AA" follows "Z"); digits count from 1; anything else
 * gets a stable hash so it still has one colour everywhere.
 */
export function speakerIndex(label: string): number {
  const l = String(label || '').trim().toUpperCase();
  const n = SPEAKER_PALETTE.length;
  if (/^[A-Z]+$/.test(l)) {
    let v = 0;
    for (const ch of l) v = v * 26 + (ch.charCodeAt(0) - 64);
    return (v - 1) % n;
  }
  if (/^\d+$/.test(l)) return Math.max(0, Number(l) - 1) % n;
  let h = 0;
  for (const ch of l) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % n;
}

export const speakerColour = (label: string): SpeakerColour => SPEAKER_PALETTE[speakerIndex(label)];

/**
 * Inline custom properties for a badge. The classes `bg-(--spk-bg)
 * text-(--spk-fg) dark:bg-(--spk-bg-dark) dark:text-(--spk-fg-dark)` pick the
 * light or dark pair through the app's `.dark` class (next-themes).
 */
export function speakerStyle(label: string): Record<string, string> {
  const c = speakerColour(label);
  return { '--spk-bg': c.lightBg, '--spk-fg': c.lightFg, '--spk-bg-dark': c.darkBg, '--spk-fg-dark': c.darkFg };
}

export const NAME_CONFIDENCE = NAME_SHOWN_CONFIDENCE;

/** A name is shown when the lawyer typed it, or when Nyaya Setu is confident (>= 0.8). */
export { shownName };

/**
 * Two lines: the name (or "Speaker A"), then the role when known. Live pieces
 * carry no role, so before processing a badge is just "Speaker A".
 */
export function badgeText(label: string, s?: Pick<SpeakerInfo, 'name' | 'name_confidence' | 'edited' | 'role'> | null, role?: SpeakerRole): { title: string; role: string } {
  const r = s?.role || role;
  return { title: shownName(s) || `Speaker ${label}`, role: r ? ROLE_LABEL[r] : '' };
}
