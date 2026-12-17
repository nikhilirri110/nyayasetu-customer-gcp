'use client';
// Quiet frame for account pages (setup, invitations): wordmark + one card on paper.
import * as React from 'react';
import Link from 'next/link';
import { NyayaSetuLogo } from '@/components/brand';

export function AccountFrame({ title, sub, children }: { title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 py-8 sm:py-14">
      <Link href="/" className="mx-auto inline-flex rounded-md">
        <NyayaSetuLogo tone="ink" className="text-[21px]" />
      </Link>
      <main className="mx-auto mt-10 w-full max-w-[420px] animate-rise sm:mt-[14vh]">
        <h1 className="font-serif text-[28px] leading-[1.15] tracking-[-0.015em] text-balance">{title}</h1>
        {sub && <p className="mt-1.5 text-[14px] leading-relaxed text-pretty text-muted-foreground">{sub}</p>}
        <div className="mt-7">{children}</div>
      </main>
    </div>
  );
}

export function FieldRow({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
