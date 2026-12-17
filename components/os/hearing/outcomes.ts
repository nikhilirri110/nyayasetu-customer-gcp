// Evening hearing update (spec section 6): outcome chips, which hearings are
// waiting for an update, and the multipart body for
// POST /api/os/matters/:id/hearing-update.
import type { Round2Deadline } from '@/components/os/round2-types';
import { HEARING_OUTCOMES } from '@/lib/os/round2-wire';

/** The chips, in order: the server's list (lib/os/round2-wire.ts), never a copy. */
export const OUTCOMES = HEARING_OUTCOMES;
export type OutcomeId = (typeof OUTCOMES)[number]['id'];

const LABEL = new Map<string, string>(OUTCOMES.map((o) => [o.id, o.label]));
export const outcomeLabel = (id: string) => LABEL.get(id) || id.replace(/_/g, ' ');

/** Chips are a set: tap to add, tap again to remove; kept in the chip order. */
export function toggleOutcome(list: string[], id: string): string[] {
  const has = list.includes(id);
  const next = has ? list.filter((x) => x !== id) : [...list, id];
  const order = OUTCOMES.map((o) => o.id as string);
  return next.sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** "Disposed / judgment" continues into the closing flow. */
export const isDisposed = (list: string[]) => list.includes('disposed');

/** A next date makes no sense once the case is disposed. */
export const wantsNextDate = (list: string[]) => !isDisposed(list);

const day = (s?: string | null) => String(s || '').slice(0, 10);

/**
 * Hearings waiting for an update, most recent first: hearing dates up to the
 * end of today with no outcome recorded, still open or just met. The one the
 * push named (`first`) leads even if it already has an outcome (to edit it).
 */
export function hearingsToUpdate(deadlines: Round2Deadline[], today: string, first?: string | null, lookbackDays = 14): Round2Deadline[] {
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - lookbackDays * 86400_000).toISOString().slice(0, 10);
  const list = deadlines
    .filter((d) => d.kind === 'hearing' && day(d.due) <= today && day(d.due) >= from && d.status !== 'waived' && !(d.outcome && d.outcome.length))
    .sort((a, b) => day(b.due).localeCompare(day(a.due)) || String(a.due).localeCompare(String(b.due)));
  if (!first) return list;
  const lead = deadlines.find((d) => d.id === first);
  return lead ? [lead, ...list.filter((d) => d.id !== first)] : list;
}

export interface HearingForm {
  hearing?: string;
  held_on: string;
  outcomes: string[];
  nextDate?: string;
  noNextDate?: boolean;
  courtHall?: string;
  itemNo?: string;
  note: string;
  idea?: string;
  noteFiles?: File[];
  ideaFiles?: File[];
  /** Dictation recordings, kept with the note (each sent as `audio`). */
  audio?: Blob | Blob[] | null;
}

/** What is missing before Save: an outcome, and a next date unless "Not given yet" or disposed. */
export function hearingFormProblems(f: HearingForm): string[] {
  const out: string[] = [];
  if (!f.outcomes.length) out.push('Pick what happened.');
  if (wantsNextDate(f.outcomes) && !f.noNextDate && !f.nextDate) out.push('Add the next date, or tick "Not given yet".');
  return out;
}

/** The multipart body, field names as the plan's contract gives them. */
export function hearingFormData(f: HearingForm): FormData {
  const fd = new FormData();
  if (f.hearing) fd.append('hearing', f.hearing);
  fd.append('held_on', f.held_on);
  for (const o of f.outcomes) fd.append('outcomes[]', o);
  if (wantsNextDate(f.outcomes) && !f.noNextDate && f.nextDate) {
    fd.append('next_date', f.nextDate);
    if (f.courtHall?.trim()) fd.append('court_hall', f.courtHall.trim());
    if (f.itemNo?.trim()) fd.append('item_no', f.itemNo.trim());
  }
  fd.append('note', f.note);
  if (f.idea?.trim()) fd.append('idea', f.idea);
  for (const file of f.noteFiles || []) fd.append('note_files', file, file.name);
  for (const file of f.ideaFiles || []) fd.append('idea_files', file, file.name);
  const audio = Array.isArray(f.audio) ? f.audio : f.audio ? [f.audio] : [];
  audio.forEach((a, i) => fd.append('audio', a, audio.length > 1 ? `dictation-${i + 1}.webm` : 'dictation.webm'));
  return fd;
}
