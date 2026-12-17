'use client';
// The "Listening" bar: elapsed time, pause, stop, and the one-line consent
// reminder. It floats over every page while a conversation is being recorded;
// on the conversation's own page the same controls sit in its bottom bar.
// It says "Listening" from the first moment; the upload line appears only when
// pieces are really waiting (more than one queued, or offline).
import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Loader2, Pause, Play, Square, WifiOff, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ListeningPhase } from './listening-provider';
import { KEEP_OPEN_TEXT, STAGE_TEXT, piecesSentText, showUploadState, uploadLine, type UploadQueue } from './progress';

export const CONSENT_TEXT = "Remember to take your client's consent before recording.";

export const elapsed = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

export function ConsentBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div role="note" className="flex items-center gap-2 rounded-xl border border-judgment/25 bg-judgment-soft px-3 py-2 text-[13px] leading-snug text-foreground">
      <span className="min-w-0 flex-1">{CONSENT_TEXT}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss reminder" className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-foreground/5 hover:text-foreground"><X className="size-3.5" /></button>
    </div>
  );
}

/** Dot, "Listening" or "Paused", the clock, the level, Pause/Resume and Stop. */
export function RecordingControls({ phase, seconds, level, onPause, onResume, onStop, children }: {
  phase: ListeningPhase; seconds: number; level: number; onPause: () => void; onResume: () => void; onStop: () => void; children?: React.ReactNode;
}) {
  const paused = phase === 'paused';
  const label = paused ? 'Paused' : 'Listening';
  return (
    <div role="status" aria-live="polite" aria-label={`${label}, ${elapsed(seconds)}`} className="flex min-w-0 flex-1 items-center gap-3">
      <span className="relative flex size-2.5 shrink-0" aria-hidden>
        {!paused && <span className="absolute inline-flex size-full animate-ping rounded-full bg-blocked/60" />}
        <span className={cn('relative inline-flex size-2.5 rounded-full', paused ? 'bg-muted-foreground/50' : 'bg-blocked')} />
      </span>
      <span className="text-sm font-medium">{label}</span>
      <span className="font-mono text-xs tabular-nums text-muted-foreground">{elapsed(seconds)}</span>
      {!paused && <Level level={level} />}
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {children}
        <button type="button" onClick={paused ? onResume : onPause} disabled={phase === 'starting'}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-[13px] font-medium hover:bg-muted disabled:opacity-50">
          {paused ? <><Play className="size-3 fill-current" />Resume</> : <><Pause className="size-3 fill-current" />Pause</>}
        </button>
        <button type="button" onClick={onStop} disabled={phase === 'starting'}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          <Square className="size-3 fill-current" />Stop
        </button>
      </span>
    </div>
  );
}

/** Only when pieces are really waiting: more than one queued, or offline. */
export function UploadNote({ queue, className }: { queue: UploadQueue; className?: string }) {
  if (!showUploadState(queue)) return null;
  return (
    <p className={cn('flex items-center gap-1.5 text-xs text-muted-foreground nums', className)}>
      {!queue.online && <WifiOff className="size-3.5" aria-hidden />}{uploadLine(queue)}
    </p>
  );
}

/** After Send to Nyaya Setu, while pieces are still going out. */
export function SendingNote({ queue, className }: { queue: UploadQueue; className?: string }) {
  return (
    <div className={cn('text-xs text-muted-foreground', className)}>
      <p>{KEEP_OPEN_TEXT}</p>
      {queue.total > 0 && <p className="mt-0.5 nums">{piecesSentText(queue.sent, queue.total)}{!queue.online && '. Offline, waiting for the connection'}</p>}
    </div>
  );
}

export function RecordingBar({ phase, ending = null, seconds, level, queue, conversationId, onPause, onResume, onStop }: {
  phase: ListeningPhase; ending?: 'send' | 'discard' | null; seconds: number; level: number; queue: UploadQueue; conversationId: string | null;
  onPause: () => void; onResume: () => void; onStop: () => void;
}) {
  const [consent, setConsent] = React.useState(true);
  const pathname = usePathname();
  const onPage = !!conversationId && pathname === `/conversations/${conversationId}`;
  const saving = phase === 'saving';

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[95] flex justify-center">
      <div className="pointer-events-auto w-full max-w-[460px] space-y-2">
        {consent && !saving && <ConsentBanner onDismiss={() => setConsent(false)} />}
        <div className="elev-3 rounded-2xl border bg-card px-3.5 py-2.5">
          {saving ? (
            <div role="status" aria-live="polite" className="flex items-start gap-3">
              <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{ending === 'discard' ? 'Moving to Recently discarded' : STAGE_TEXT.sending}</p>
                {ending !== 'discard' && <SendingNote queue={queue} className="mt-0.5" />}
              </div>
              {conversationId && !onPage && ending !== 'discard' && (
                <Link href={`/conversations/${conversationId}`} className="inline-flex h-8 shrink-0 items-center rounded-lg px-2 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground">Open</Link>
              )}
            </div>
          ) : (
            <>
              <RecordingControls phase={phase} seconds={seconds} level={level} onPause={onPause} onResume={onResume} onStop={onStop}>
                {conversationId && !onPage && (
                  <Link href={`/conversations/${conversationId}`} className="hidden h-8 items-center rounded-lg px-2 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground sm:inline-flex">Transcript</Link>
                )}
              </RecordingControls>
              <UploadNote queue={queue} className="mt-1.5 pl-[22px]" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Level({ level }: { level: number }) {
  return (
    <span className="flex h-4 items-center gap-[3px]" aria-hidden>
      {[0.5, 0.8, 1, 0.8, 0.5].map((w, k) => (
        <span key={k} className="w-[3px] rounded-full bg-blocked/70 transition-[height] duration-100" style={{ height: `${Math.max(3, Math.min(16, level * 16 * w + 3))}px` }} />
      ))}
    </span>
  );
}
