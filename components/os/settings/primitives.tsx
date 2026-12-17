'use client';
// Small building blocks for Settings: a labelled section row and copyable values.
import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

export function SettingsSection({ id, title, hint, children }: { id: string; title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="grid scroll-mt-32 gap-5 border-t py-10 first:border-t-0 first:pt-8 md:scroll-mt-24 md:grid-cols-[220px_minmax(0,1fr)] md:gap-14">
      <div>
        <h2 id={`${id}-title`} className="text-[15px] font-semibold tracking-tight">{title}</h2>
        {hint && <p className="mt-1.5 max-w-[30ch] text-[13px] leading-5 text-pretty text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export async function copyText(text: string, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
    return true;
  } catch {
    toast.error('Copy failed. Select the text and copy it manually.');
    return false;
  }
}

export function CopyButton({ value, label = 'Copy', copiedLabel = 'Copied', className }: { value: string; label?: string; copiedLabel?: string; className?: string }) {
  const [done, setDone] = React.useState(false);
  React.useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 1600); return () => clearTimeout(t); }, [done]);
  return (
    <button
      type="button"
      onClick={async () => { if (await copyText(value, copiedLabel)) setDone(true); }}
      className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
      aria-label={`${label}: ${value.length > 40 ? value.slice(0, 40) + '…' : value}`}
    >
      {done ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      {done ? 'Copied' : label}
    </button>
  );
}

/** A monospace value (URL, token, command) with a copy action. */
export function CopyField({ value, label, wrap, className, emphasis }: { value: string; label?: string; wrap?: boolean; className?: string; emphasis?: boolean }) {
  return (
    <div className={cn('flex items-start gap-2 rounded-lg border bg-surface-muted py-1.5 pl-3 pr-1.5', emphasis && 'border-primary/30 bg-accent-soft/60', className)}>
      <code
        tabIndex={0}
        className={cn('min-w-0 flex-1 select-all py-1 font-mono text-[13px] leading-5 text-foreground outline-none selection:bg-primary/20 focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring', wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'truncate')}
        aria-label={label}
      >
        {wrap
          ? value.split(' ').map((w, i) => (
            <React.Fragment key={i}>{i > 0 && ' '}<span className={w.length > 24 ? undefined : 'whitespace-nowrap'}>{w}</span></React.Fragment>
          ))
          : value}
      </code>
      <CopyButton value={value} />
    </div>
  );
}

export function RowSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="divide-y rounded-xl border bg-card" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-5 py-4">
          <div className="size-8 animate-pulse rounded-md bg-muted" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 w-40 animate-pulse rounded bg-muted" />
            <div className="h-3 w-56 animate-pulse rounded bg-muted/70" />
          </div>
        </div>
      ))}
    </div>
  );
}
