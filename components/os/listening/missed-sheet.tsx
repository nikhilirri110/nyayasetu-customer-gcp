'use client';
// "What did I miss?": a sheet of questions the advocate has not asked yet,
// from the conversation so far. Each card is swiped away (or X) or marked
// Asked; the sheet drags down or Esc to close; opening or refreshing asks
// Nyaya Setu again. Nothing here blocks the recording. If the server has no
// suggest route yet (404) the sheet just says nothing is missing.
import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Loader2, RotateCw, X } from 'lucide-react';
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { cn } from '@/lib/utils';
import { markSuggestion, suggestQuestions } from './api';
import { MISS_EMPTY_TEXT, MISS_SHEET_TITLE, isDismissSwipe, openQuestions } from './suggestions';
import type { Suggestion, SuggestionState } from './types';

export function QuestionCards({ items, loading, failed, onMark }: {
  items: Suggestion[]; loading: boolean; failed?: boolean; onMark: (id: string, state: SuggestionState) => void;
}) {
  const reduce = useReducedMotion();
  if (!items.length && loading) {
    return (
      <ul className="space-y-2.5" aria-busy="true" aria-label="Nyaya Setu is looking">
        {[0, 1, 2].map((k) => <li key={k} className="h-[72px] animate-pulse rounded-xl bg-muted/70" />)}
      </ul>
    );
  }
  if (!items.length) {
    return (
      <div className="py-8 text-center">
        <p className="text-[14px] text-muted-foreground">{MISS_EMPTY_TEXT}</p>
        {failed && <p className="mt-1 text-xs text-muted-foreground">Nyaya Setu could not check just now. Try again in a moment.</p>}
      </div>
    );
  }
  return (
    <ul className="space-y-2.5">
      <AnimatePresence initial={false}>
        {items.map((q) => (
          <motion.li key={q.id} layout={!reduce} data-vaul-no-drag=""
            drag={reduce ? false : 'x'} dragSnapToOrigin dragElastic={0.6}
            onDragEnd={(e, info) => {
              const w = (e.target as HTMLElement | null)?.closest?.('li')?.clientWidth || 320;
              if (isDismissSwipe(info.offset.x, info.velocity.x, w)) onMark(q.id, 'dismissed');
            }}
            initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: 160, transition: { duration: 0.18 } }}
            className="relative cursor-grab touch-pan-y rounded-xl border bg-card px-4 py-3 active:cursor-grabbing">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] leading-snug font-medium">{q.question}</p>
                {q.why && <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{q.why}</p>}
              </div>
              <button type="button" onClick={() => onMark(q.id, 'dismissed')} aria-label={`Dismiss: ${q.question}`}
                className="-mr-1.5 -mt-0.5 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <button type="button" onClick={() => onMark(q.id, 'asked')}
              className="mt-2 inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[12.5px] font-medium hover:bg-muted">
              <Check className="size-3.5" aria-hidden />Asked
            </button>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** The sheet state for one conversation: ask on open and on refresh, mark at once and tell the server. */
export function useMissed(conversationId: string, stored: Suggestion[] | null | undefined) {
  const [fresh, setFresh] = React.useState<{ id: string; question: string; why: string }[] | null>(null);
  const [marked, setMarked] = React.useState<Record<string, SuggestionState>>({});
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const seq = React.useRef(0);

  const ask = React.useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    setFailed(false);
    try {
      const q = await suggestQuestions(conversationId);
      if (n === seq.current) setFresh(q ?? []);
    } catch {
      if (n === seq.current) setFailed(true);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, [conversationId]);

  const mark = React.useCallback((id: string, state: SuggestionState) => {
    setMarked((m) => ({ ...m, [id]: state }));
    void markSuggestion(conversationId, id, state).catch(() => { /* the card stays hidden here; the next ask settles it */ });
  }, [conversationId]);

  return { items: openQuestions(stored, fresh, marked), loading, failed, ask, mark };
}

export function MissedSheet({ conversationId, stored, open, onOpenChange }: {
  conversationId: string; stored: Suggestion[] | null | undefined; open: boolean; onOpenChange: (o: boolean) => void;
}) {
  const m = useMissed(conversationId, stored);
  const { ask } = m;
  React.useEffect(() => { if (open) void ask(); }, [open, ask]);
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="mx-auto max-w-[640px] bg-popover">
        <DrawerHeader className="flex-row items-start justify-between gap-3 text-left md:text-left">
          <div className="min-w-0">
            <DrawerTitle className="text-[17px]">{MISS_SHEET_TITLE}</DrawerTitle>
            <DrawerDescription className="text-[13px]">From the conversation so far. Swipe a card away if it does not apply.</DrawerDescription>
          </div>
          <button type="button" onClick={() => void ask()} disabled={m.loading} aria-label="Ask Nyaya Setu again"
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-60">
            {m.loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RotateCw className="size-4" aria-hidden />}
          </button>
        </DrawerHeader>
        <div className={cn('overflow-y-auto px-4 pb-6')}>
          <QuestionCards items={m.items} loading={m.loading} failed={m.failed} onMark={m.mark} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
