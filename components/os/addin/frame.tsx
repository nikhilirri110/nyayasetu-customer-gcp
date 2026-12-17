'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

/** Pane column; in Preview on wide screens, a canvas sits to its left (as in Word). */
export function PaneFrame({ preview, canvas, children }: { preview: boolean; canvas?: React.ReactNode; children: React.ReactNode }) {
  if (!preview || !canvas) {
    return <div className={cn('min-h-dvh bg-background', preview && 'mx-auto max-w-[450px] border-x')}>{children}</div>;
  }
  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <div className="hidden min-w-0 flex-1 lg:block">{canvas}</div>
      <div className="h-dvh w-full overflow-y-auto overscroll-contain lg:w-[400px] lg:shrink-0 lg:border-l">{children}</div>
    </div>
  );
}
