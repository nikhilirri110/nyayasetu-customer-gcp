'use client';
// The frosted bar pinned to the bottom of a conversation: the recording
// controls while it records here, "What did I miss?", and the one next action
// (Add to / Open matter / Try again / Send to Nyaya Setu). It publishes its height
// as --listening-dock-h so the transcript's "New lines" pill and the "at the
// bottom" check sit above it.
import * as React from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MISS_BUTTON_TEXT } from './suggestions';

export function Dock({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--listening-dock-h', `${el.offsetHeight + 16}px`);
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); root.style.removeProperty('--listening-dock-h'); };
  }, []);
  return (
    <div className="sticky bottom-4 z-40 mt-auto pt-8">
      <div ref={ref} data-testid="dock" className={cn('glass-strong space-y-2 rounded-2xl px-3 py-2.5', className)}>{children}</div>
    </div>
  );
}

export function MissButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick}
      className={cn('inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-[13.5px] font-medium text-foreground transition-colors hover:bg-foreground/[0.06]', className)}>
      <Sparkles className="size-4 text-primary" aria-hidden />{MISS_BUTTON_TEXT}
    </button>
  );
}
