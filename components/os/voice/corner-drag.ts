'use client';
// Drag the Nyaya Setu pet anywhere; on release it glides to the nearest of the four
// corners (so it never sits on top of what the lawyer needs to read). The
// corner is remembered per browser. Dragging never remounts anything, so a
// live conversation carries on while it moves.
import * as React from 'react';
import { animate, useMotionValue, type PanInfo } from 'motion/react';

export type Corner = 'br' | 'bl' | 'tr' | 'tl';
const KEY = 'cgpt.voice.corner';

export const CORNER_POS: Record<Corner, string> = {
  // Above the listening page's pinned action bar while it shows (--listening-dock-h is 0 elsewhere).
  br: 'bottom-[calc(1rem+var(--listening-dock-h,0px))] right-4',
  bl: 'bottom-[calc(1rem+var(--listening-dock-h,0px))] left-4',
  tr: 'top-4 right-4',
  tl: 'top-4 left-4',
};
export const CORNER_ORIGIN: Record<Corner, string> = {
  br: 'bottom right', bl: 'bottom left', tr: 'top right', tl: 'top left',
};

export function useCorner() {
  const [corner, setCornerState] = React.useState<Corner>('br');
  React.useEffect(() => {
    try { const c = localStorage.getItem(KEY) as Corner | null; if (c && c in CORNER_POS) setCornerState(c); } catch { /* private mode */ }
  }, []);
  const setCorner = React.useCallback((c: Corner) => {
    setCornerState(c);
    try { localStorage.setItem(KEY, c); } catch { /* ignore */ }
  }, []);
  return { corner, setCorner };
}

/** Motion values and handlers for one draggable element pinned to `corner`. */
export function useCornerDrag(corner: Corner, setCorner: (c: Corner) => void) {
  const ref = React.useRef<HTMLElement | null>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const before = React.useRef<DOMRect | null>(null);
  const dragged = React.useRef(false);

  const onDragStart = React.useCallback(() => { dragged.current = true; }, []);

  const onDragEnd = React.useCallback((_e: unknown, info: PanInfo) => {
    const el = ref.current;
    if (!el) return;
    before.current = el.getBoundingClientRect();
    const next: Corner = `${info.point.y > window.innerHeight / 2 ? 'b' : 't'}${info.point.x > window.innerWidth / 2 ? 'r' : 'l'}` as Corner;
    if (next === corner) {
      animate(x, 0, { type: 'spring', stiffness: 420, damping: 36 });
      animate(y, 0, { type: 'spring', stiffness: 420, damping: 36 });
      before.current = null;
    } else {
      setCorner(next);
    }
    // Let the click that ends a drag be ignored.
    setTimeout(() => { dragged.current = false; }, 0);
  }, [corner, setCorner, x, y]);

  // FLIP: after the corner changes, start from where the element was dropped and glide home.
  React.useLayoutEffect(() => {
    const el = ref.current;
    const from = before.current;
    before.current = null;
    if (!el || !from) return;
    x.set(0); y.set(0);
    const to = el.getBoundingClientRect();
    x.set(from.left - to.left);
    y.set(from.top - to.top);
    animate(x, 0, { type: 'spring', stiffness: 380, damping: 34 });
    animate(y, 0, { type: 'spring', stiffness: 380, damping: 34 });
  }, [corner, x, y]);

  /** True if the pointer-up that just happened ended a drag (skip the click). */
  const wasDrag = React.useCallback(() => dragged.current, []);

  return { ref, style: { x, y }, onDragStart, onDragEnd, wasDrag };
}
