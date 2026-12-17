// Live transcript scrolling: follow the newest line while the lawyer is at the
// bottom; once they scroll up to read, leave them there and offer "New lines".
// Pure, so the rule is tested without a browser.

export const NEW_LINES_TEXT = 'New lines';

/**
 * Pinned when the end of the transcript is on screen above the bottom bar
 * (within `slack` px). `endTop` is the end marker's top relative to the viewport.
 */
export function isPinned(endTop: number, viewportHeight: number, bottomBar = 0, slack = 96): boolean {
  return endTop <= viewportHeight - bottomBar + slack;
}

export type PinState = { pinned: boolean; pill: boolean; seen: number };

export const initialPin = (count: number): PinState => ({ pinned: true, pill: false, seen: count });

/** New lines arrived (`count` = lines now): follow them, or show the pill. */
export function onLines(s: PinState, count: number): { state: PinState; scroll: boolean } {
  if (count <= s.seen) return { state: { ...s, seen: count }, scroll: false };
  if (s.pinned) return { state: { ...s, seen: count, pill: false }, scroll: true };
  return { state: { ...s, seen: count, pill: true }, scroll: false };
}

/** The lawyer scrolled: reaching the bottom again hides the pill. */
export function onScroll(s: PinState, pinned: boolean): PinState {
  if (pinned === s.pinned && (!pinned || !s.pill)) return s;
  return { ...s, pinned, pill: pinned ? false : s.pill };
}
