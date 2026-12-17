'use client';
// Stop asks first: Send to Nyaya Setu (primary), Discard, or Keep recording. Discard
// asks again and says where the recording goes. Nothing is deleted (pilot).
import * as React from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const STOP_TITLE = 'Stop listening?';
export const DISCARD_TITLE = 'Discard this recording?';
export const DISCARD_BODY = 'It moves to Recently discarded. You can restore it for 24 hours.';

export type StopAsk = null | 'stop' | 'discard';

export function StopDialog({ ask, onAsk, onSend, onDiscard }: {
  ask: StopAsk;
  onAsk: (a: StopAsk) => void;
  onSend: () => void;
  onDiscard: () => void;
}) {
  return (
    <>
      <AlertDialog open={ask === 'stop'} onOpenChange={(o) => { if (!o) onAsk(null); }}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{STOP_TITLE}</AlertDialogTitle>
            <AlertDialogDescription className="sr-only">Send the recording to Nyaya Setu, discard it, or keep recording.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="sm:justify-between">
            <AlertDialogCancel>Keep recording</AlertDialogCancel>
            <span className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={() => onAsk('discard')} className={cn(buttonVariants({ variant: 'outline' }), 'text-blocked hover:text-blocked')}>Discard</button>
              <AlertDialogAction onClick={(e) => { e.preventDefault(); onSend(); }}>Send to Nyaya Setu</AlertDialogAction>
            </span>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <DiscardConfirm open={ask === 'discard'} onCancel={() => onAsk('stop')} onDiscard={onDiscard} />
    </>
  );
}

/** "Discard this recording?" on its own: from Stop, or from a conversation that is ready or failed. */
export function DiscardConfirm({ open, onCancel, onDiscard, busy }: { open: boolean; onCancel: () => void; onDiscard: () => void; busy?: boolean }) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o && !busy) onCancel(); }}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{DISCARD_TITLE}</AlertDialogTitle>
          <AlertDialogDescription>{DISCARD_BODY}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} className={buttonVariants({ variant: 'destructive' })} onClick={(e) => { e.preventDefault(); onDiscard(); }}>Discard</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
