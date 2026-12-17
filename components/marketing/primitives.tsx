import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 1240px content column with a 20px mobile gutter. */
export function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('mx-auto w-full max-w-[1240px] px-5 sm:px-8', className)}>{children}</div>;
}

export function Section({
  id,
  className,
  children,
  labelledBy,
  tone = 'default',
}: {
  id?: string;
  className?: string;
  children: React.ReactNode;
  labelledBy?: string;
  tone?: 'default' | 'paper' | 'dark';
}) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={cn(
        'relative scroll-mt-20 py-20 sm:py-28',
        tone === 'paper' && 'bg-paper',
        tone === 'dark' && 'bg-[oklch(0.2_0.01_165)] text-[oklch(0.95_0.004_85)]',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        'mb-5 flex items-center gap-2.5 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground',
        className,
      )}
    >
      <span aria-hidden className="h-px w-5 bg-current opacity-50" />
      {children}
    </p>
  );
}

export function H2({ id, children, className }: { id?: string; children: React.ReactNode; className?: string }) {
  return (
    <h2
      id={id}
      className={cn(
        'max-w-[22ch] text-balance text-[32px] font-medium leading-[1.08] tracking-[-0.03em] sm:text-[44px] lg:text-[52px]',
        className,
      )}
    >
      {children}
    </h2>
  );
}

export function Lede({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn('mt-6 max-w-[62ch] text-pretty text-[17px] leading-[1.6] text-muted-foreground sm:text-lg', className)}>
      {children}
    </p>
  );
}

/** Understated arrow link used under sections ("Explore … →"). */
export function ArrowLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        'group inline-flex items-center gap-1.5 rounded-sm text-[15px] font-medium text-primary underline-offset-4 hover:underline',
        className,
      )}
    >
      {children}
      <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
    </Link>
  );
}

export function PrimaryCta({ href, children, className, size = 'md' }: { href: string; children: React.ReactNode; className?: string; size?: 'md' | 'lg' }) {
  return (
    <Link
      href={href}
      className={cn(
        'group inline-flex items-center justify-center gap-2 rounded-full bg-primary font-medium text-primary-foreground shadow-[0_1px_0_0_rgba(255,255,255,0.15)_inset,0_1px_2px_rgba(0,0,0,0.12)] transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        size === 'lg' ? 'h-12 px-6 text-[15px]' : 'h-10 px-5 text-sm',
        className,
      )}
    >
      {children}
      <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
    </Link>
  );
}

export function SecondaryCta({ href, children, className, size = 'md' }: { href: string; children: React.ReactNode; className?: string; size?: 'md' | 'lg' }) {
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-full border border-foreground/15 bg-transparent font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        size === 'lg' ? 'h-12 px-6 text-[15px]' : 'h-10 px-5 text-sm',
        className,
      )}
    >
      {children}
    </Link>
  );
}
