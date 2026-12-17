'use client';
// The bar at the top of a conversation after Send to Nyaya Setu: the stage in words
// and roughly how long is left. "Sending recording" comes from this browser's
// upload queue; the rest from the record's `progress`.
import * as React from 'react';
import { useNow } from '@/lib/os/hooks';
import { cn } from '@/lib/utils';
import { barView } from './progress';
import { SendingNote } from './recording-bar';
import type { UploadQueue } from './progress';
import type { ListeningConversation } from './types';

export const LEAVE_TEXT = 'You can leave this screen. Nyaya Setu will notify you when it is done.';

export function ProgressTop({ conversation, local }: { conversation: Pick<ListeningConversation, 'status' | 'progress'>; local: UploadQueue | null }) {
  const now = useNow(5_000);
  const v = barView(conversation, local, now);
  if (!v) return null;
  const sending = v.stage === 'sending';
  return (
    <div role="status" aria-live="polite" className="glass-strong sticky top-16 z-30 -mx-2 mb-6 rounded-2xl px-4 py-3 md:top-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium">{v.text}</p>
        {v.eta && <p className="shrink-0 text-xs text-muted-foreground nums">{v.eta}</p>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]" role="progressbar" aria-label={v.text}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={v.pct ?? undefined}>
        {v.pct == null
          ? <div className="h-full w-1/3 animate-pulse rounded-full bg-run/70" />
          : <div className={cn('h-full rounded-full bg-run transition-[width] duration-500 ease-out')} style={{ width: `${Math.max(3, v.pct)}%` }} />}
      </div>
      {sending && local ? <SendingNote queue={local} className="mt-2" /> : <p className="mt-2 text-xs text-muted-foreground">{LEAVE_TEXT}</p>}
    </div>
  );
}
