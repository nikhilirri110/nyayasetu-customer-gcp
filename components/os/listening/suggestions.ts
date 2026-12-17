// "What did I miss?": which question cards to show. The server keeps every
// question with its state in `conversations.suggestions`; the sheet also has
// the answer of its last ask and the cards the lawyer just swiped away or
// marked asked (hidden at once, before the record catches up). Pure.
import type { Suggestion, SuggestionState } from './types';

export const MISS_BUTTON_TEXT = 'What did I miss?';
export const MISS_SHEET_TITLE = 'Questions you may have missed';
export const MISS_EMPTY_TEXT = 'Nothing obvious is missing yet.';

/** Open questions in order: the stored ones first, then any new ones from the last ask; local marks win. */
export function openQuestions(
  stored: Suggestion[] | null | undefined,
  fresh: { id: string; question: string; why: string }[] | null | undefined,
  marked: Record<string, SuggestionState>,
): Suggestion[] {
  const byId = new Map<string, Suggestion>();
  for (const s of stored || []) if (s?.id) byId.set(s.id, s);
  for (const q of fresh || []) if (q?.id && !byId.has(q.id)) byId.set(q.id, { ...q, state: 'open' });
  return [...byId.values()].filter((s) => (marked[s.id] || s.state) === 'open' && s.question?.trim());
}

/** A horizontal swipe far or fast enough dismisses a card. */
export function isDismissSwipe(offsetX: number, velocityX: number, width = 320): boolean {
  return Math.abs(offsetX) > Math.min(140, width * 0.35) || Math.abs(velocityX) > 600;
}
