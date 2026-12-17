'use client';
// Small admin-only primitives.
import * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} />;
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y rounded-xl border bg-card" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="h-3 w-16" /><Skeleton className="h-3 flex-1" /><Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return <div role="alert" className="rounded-xl border border-blocked/30 bg-blocked-soft px-4 py-3 text-[13px] text-blocked">{message}</div>;
}

/** Hairline data table: quiet header, hairline rows, scrolls horizontally on narrow screens. */
export function DataTable({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto rounded-xl border bg-card', className)}>
      <table className="w-full border-collapse text-[13.5px] [&_td]:px-5 [&_td]:py-3.5 [&_td]:align-top [&_th]:px-5 [&_th]:pt-3 [&_th]:pb-2.5 [&_th:not(.text-right):not(.text-center)]:text-left [&_th]:text-[11px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-[0.07em] [&_th]:text-muted-foreground [&_th]:whitespace-nowrap [&_thead_tr]:border-b [&_tbody_tr]:border-b [&_tbody_tr]:border-border/70 [&_tbody_tr:last-child]:border-b-0">
        {children}
      </table>
    </div>
  );
}

/** Headline numbers in one card, hairline-divided; each child is a cell (usually a Stat). */
export function StatGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4 [&>*]:min-w-0 [&>*]:bg-card [&>*]:px-5 [&>*]:py-4', className)}>
      {children}
    </div>
  );
}

/** The one explanatory line at the top of a tab. */
export function Lede({ children }: { children: React.ReactNode }) {
  return <p className="max-w-3xl text-[13.5px] leading-relaxed text-pretty text-muted-foreground">{children}</p>;
}

export function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[12px]', className)}>{children}</span>;
}

/** Seeded records sometimes carry an em dash; the UI never shows one. */
export const noDash = (s?: string) => (s || '').split(String.fromCharCode(0x2014)).map((p) => p.trim()).join(': ');
