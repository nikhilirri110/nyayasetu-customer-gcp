'use client';
// "Listen": one tap starts listening mode. Inside a matter the conversation is
// added to that matter. While recording, the button shows the clock and opens
// the live transcript.
import * as React from 'react';
import { AudioLines } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useListening } from './listening-provider';
import { elapsed } from './recording-bar';
import { terms } from '@/lib/os/country';

export function ListenButton({ matter, className }: { matter?: string; className?: string }) {
  const l = useListening();
  if (!l) return null;
  const active = l.phase !== 'idle';
  return (
    <button type="button" onClick={() => void l.start(matter ? { matter } : {})} disabled={l.phase === 'starting' || l.phase === 'saving'}
      aria-label={active ? 'Nyaya Setu is listening. Open the transcript' : matter ? `Listen to a conversation for this ${terms().matter}` : 'Listen to a conversation'}
      title={active ? 'Open the transcript' : `Nyaya Setu listens to the conversation, then files it to the right ${terms().matter}`}
      className={cn('inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[13.5px] font-medium transition-colors disabled:opacity-60',
        active ? 'border-blocked/30 bg-blocked-soft text-blocked' : 'border-line bg-card text-foreground hover:border-primary/40 hover:bg-primary/[0.03]', className)}>
      <AudioLines className={cn('size-4', active ? 'text-blocked' : 'text-primary')} aria-hidden />
      {active ? <span className="nums">Listening {elapsed(l.seconds)}</span> : 'Listen'}
    </button>
  );
}
