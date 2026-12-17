'use client';
// Nyaya Setu: shared visual primitives. Quiet, precise, one brand accent.
// Status is carried by small dots/pills in the semantic palette
// (ok / run / judgment / blocked), always with text or an icon, never by colour
// alone, and never in the brand blue (blue does not mean verified). BRAND.md.
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Check, Circle, CircleDot, Lock, Pause, X, ShieldCheck, ShieldAlert, Scale, FileText, Sparkles, BookOpen, Gavel, Building2 } from 'lucide-react';
import type { AuthorityType, Severity, StepStatus } from '@/lib/os/types';
import { AUTHORITY_LABEL } from '@/lib/os/types';
import { LisaGlyph } from '@/components/brand';

export function Dot({ tone = 'muted', pulse, className }: { tone?: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted'; pulse?: boolean; className?: string }) {
  const c = { ok: 'bg-ok', run: 'bg-run', judgment: 'bg-judgment', blocked: 'bg-blocked', muted: 'bg-muted-foreground/40' }[tone];
  return (
    <span className={cn('relative inline-flex size-2 shrink-0 rounded-full', c, className)}>
      {pulse && <span className={cn('absolute -inset-0.5 animate-ping rounded-full opacity-40 [animation-duration:1.8s]', c)} />}
    </span>
  );
}

export function Pill({ tone = 'muted', children, className, icon }: { tone?: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' | 'primary'; children: React.ReactNode; className?: string; icon?: React.ReactNode }) {
  const t = {
    ok: 'bg-ok-soft text-ok',
    run: 'bg-run-soft text-run',
    judgment: 'bg-judgment-soft text-judgment',
    blocked: 'bg-blocked-soft text-blocked',
    muted: 'bg-muted text-muted-foreground',
    primary: 'bg-primary/10 text-primary',
  }[tone];
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium leading-4 whitespace-nowrap ring-1 ring-inset ring-current/15 [&_svg]:shrink-0', t, className)}>{icon}{children}</span>;
}

const SEVERITY_LABEL: Record<Severity, string> = { high: 'High', medium: 'Medium', low: 'Low' };

/** Council second review, stated as what the stored result says: another AI
 *  reviewer re-read the source. It is a model's review, not a lawyer's. */
export const COUNCIL_META: Record<'confirmed' | 'revised' | 'disputed', { label: string; meaning: string; tone: 'muted' | 'judgment' | 'blocked' }> = {
  confirmed: { label: 'Agreed with Nyaya Setu', meaning: 'A second AI review re-read the source and reached the same conclusion. This is a model’s review, not a lawyer’s.', tone: 'muted' },
  revised: { label: 'Revised Nyaya Setu’s reading', meaning: 'A second AI review re-read the source and changed the severity or consent reading. This is a model’s review, not a lawyer’s.', tone: 'judgment' },
  disputed: { label: 'Disagreed with Nyaya Setu', meaning: 'A second AI review disagrees with Nyaya Setu’s conclusion. A lawyer needs to decide.', tone: 'blocked' },
};

export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  const tone = severity === 'high' ? 'blocked' : severity === 'medium' ? 'judgment' : 'muted';
  return <Pill tone={tone} className={cn('text-[11.5px]', className)}>{SEVERITY_LABEL[severity] || severity}</Pill>;
}

export const STEP_META: Record<StepStatus, { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' }> = {
  queued: { label: 'Queued', tone: 'muted' },
  running: { label: 'Running', tone: 'run' },
  waiting_approval: { label: 'Waiting for your approval', tone: 'judgment' },
  waiting_judgment: { label: 'Needs your judgment', tone: 'judgment' },
  completed: { label: 'Complete', tone: 'ok' },
  failed: { label: 'Failed', tone: 'blocked' },
  skipped: { label: 'Removed', tone: 'muted' },
  cancelled: { label: 'Not run', tone: 'muted' },
  blocked: { label: 'Blocked by policy', tone: 'blocked' },
};

/** The ✓ ● ○ ⛔ glyph language from the brief. */
export function StepGlyph({ status, className }: { status: StepStatus; className?: string }) {
  const base = 'size-4 shrink-0';
  switch (status) {
    case 'completed': return <span className={cn('grid size-4 place-items-center rounded-full bg-ok text-white', className)}><Check className="size-3" strokeWidth={3} /></span>;
    case 'running': return <CircleDot className={cn(base, 'text-run animate-pulse', className)} />;
    case 'waiting_approval': return <Lock className={cn(base, 'text-judgment', className)} />;
    case 'waiting_judgment': return <Scale className={cn(base, 'text-judgment', className)} />;
    case 'failed': return <X className={cn(base, 'text-blocked', className)} />;
    case 'blocked': return <ShieldAlert className={cn(base, 'text-blocked', className)} />;
    case 'skipped': case 'cancelled': return <Pause className={cn(base, 'text-muted-foreground', className)} />;
    default: return <Circle className={cn(base, 'text-muted-foreground/60', className)} />;
  }
}

export function RiskBadge({ riskClass }: { riskClass: number }) {
  const label = ['Read-only', 'Internal', 'Internal change', 'External', 'Consequential'][riskClass] || 'Unknown';
  const tone = riskClass >= 3 ? 'judgment' : 'muted';
  return <Pill tone={tone as any} className="font-mono text-[10px]">C{riskClass} · {label}</Pill>;
}

/** Deterministic quote verification — the product's signature trust mark. */
export function VerifiedMark({ match, verified, compact }: { match?: string; verified?: boolean; compact?: boolean }) {
  if (!verified || match === 'unverified') {
    return <Pill tone="blocked" icon={<ShieldAlert className="size-3" />}>{compact ? 'Unverified' : 'Not found in source, excluded'}</Pill>;
  }
  const label = match === 'exact' ? 'Verbatim' : match === 'normalized' ? 'Verbatim (typographic)' : 'Near-verbatim';
  return <Pill tone="ok" icon={<ShieldCheck className="size-3" />}>{compact ? 'Verified' : `${label} · verified against source`}</Pill>;
}

const AUTH_ICON: Record<AuthorityType, React.ComponentType<{ className?: string }>> = {
  client_document: FileText,
  firm_precedent: Building2,
  primary_authority: Gavel,
  persuasive_authority: Gavel,
  secondary_source: BookOpen,
  model_inference: Sparkles,
};
export function AuthorityChip({ type }: { type: AuthorityType }) {
  const Icon = AUTH_ICON[type] || FileText;
  const tone = type === 'model_inference' ? 'judgment' : type === 'client_document' ? 'muted' : 'primary';
  return <Pill tone={tone as any} icon={<Icon className="size-3" />}>{AUTHORITY_LABEL[type] || type}</Pill>;
}

export function Avatar({ name, initials, className }: { name?: string; initials?: string; className?: string }) {
  const i = initials || (name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return <span title={name} className={cn('inline-grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground ring-2 ring-background', className)}>{i}</span>;
}

export function LisaMark({ className, state }: { className?: string; state?: string }) {
  const active = state === 'running' || state === 'planning';
  return (
    <span className={cn('relative inline-grid size-6 shrink-0 place-items-center text-foreground/85', className)}>
      {/* The mark takes the text colour; its diamond (the agent) is Nyaya Setu's one accent and breathes only while it works. */}
      <LisaGlyph className="size-full" diamondClassName={cn('text-lisa-accent', active && 'animate-pulse')} />
      {active && <span className="sr-only">Working</span>}
    </span>
  );
}

export function SectionTitle({ children, action, className }: { children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 pb-2', className)}>
      <h2 className="text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">{children}</h2>
      {action}
    </div>
  );
}

export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn('rounded-xl border bg-card', className)}>{children}</section>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: 'ok' | 'run' | 'judgment' | 'blocked' }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">{tone && <Dot tone={tone} />}{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-[-0.02em] nums">{value}</div>
      {hint && <div className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex animate-fade flex-col items-center justify-center rounded-xl px-6 py-12 text-center">
      {icon && <div className="mb-3 grid size-10 place-items-center rounded-full bg-muted text-muted-foreground [&_svg]:size-[18px]">{icon}</div>}
      <p className="text-[14px] font-medium">{title}</p>
      {body && <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-pretty text-muted-foreground">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Progress({ value, tone = 'run', className }: { value: number; tone?: 'ok' | 'run' | 'judgment'; className?: string }) {
  const c = { ok: 'bg-ok', run: 'bg-run', judgment: 'bg-judgment' }[tone];
  return (
    <div className={cn('h-1 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div className={cn('h-full rounded-full transition-[width] duration-(--dur-4) ease-(--ease-out)', c)} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />
    </div>
  );
}

/** One page header for every top-level OS view: serif title, optional meta line,
 *  one primary action on the right, optional row beneath (tabs, filters). */
export function PageHeader({ title, meta, actions, children, className }: { title: React.ReactNode; meta?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <header className={cn('pb-5', className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="font-serif text-[28px] leading-[1.15] tracking-[-0.015em] text-balance sm:text-[30px]">{title}</h1>
          {meta && <div className="mt-1.5 text-[13px] text-muted-foreground">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-5">{children}</div>}
    </header>
  );
}


/** Apple-style segmented control (radiogroup). */
export function Segmented<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: [T, React.ReactNode][]; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-foreground/[0.05] p-0.5', className)}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
          className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] transition-[background-color,color,box-shadow] duration-(--dur-2) ease-(--ease-out)',
            value === k ? 'bg-card font-medium text-foreground elev-1 shadow-[0_1px_2px_oklch(0.27_0.02_248/0.08),0_0_0_0.5px_oklch(0.27_0.02_248/0.08)]' : 'text-muted-foreground hover:text-foreground')}>
          {l}
        </button>
      ))}
    </div>
  );
}

/**
 * Widths for native date and time inputs. Chrome needs about 127px (time),
 * 155px (date) and 223px (date and time) at our input size; these leave room for
 * other locales and fonts so the value is never clipped. Never narrower.
 */
export const FIELD_WIDTH = { time: 'w-36', date: 'w-44', datetime: 'w-60' } as const;

/** A native <select> styled like our Input (same border, radius, focus ring, height), for short lists in forms. */
export const NATIVE_SELECT = 'h-9 min-w-0 rounded-lg border border-border bg-background pl-3 pr-8 text-[13px] shadow-sm outline-none transition-colors hover:border-border/80 focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/20';
