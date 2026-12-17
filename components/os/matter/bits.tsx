'use client';
// Small cockpit-local primitives (kept here so the shared ui.tsx stays stable).
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Pill } from '@/components/os/ui';
import { AlertTriangle, Check, Users, ShieldCheck, ShieldAlert, CircleHelp } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { IssueRecord } from '@/lib/os/types';
import { dedash } from '@/lib/os/format';
import { terms } from '@/lib/os/country';

/** Compact button, Linear density (the shared Button is roomier). Primary grows to 36px on phones. */
export function Btn({ variant = 'outline', className, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' | 'link' | 'danger' }) {
  const v = {
    primary: 'bg-primary text-primary-foreground hover:bg-primary/90 border border-primary max-sm:h-9',
    outline: 'border bg-card hover:bg-muted/60',
    ghost: 'hover:bg-muted/70',
    link: 'text-primary hover:underline underline-offset-2 px-0 h-auto',
    danger: 'border border-blocked/30 text-blocked hover:bg-blocked-soft',
  }[variant];
  return (
    <button
      type="button"
      {...rest}
      className={cn('inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0', v, className)}
    >
      {children}
    </button>
  );
}

/** Placeholder for an empty value: a muted en dash, never a bare hyphen. */
export const NONE = '–';
export function Empty({ className }: { className?: string }) {
  return <span className={cn('text-xs text-muted-foreground/50', className)} aria-label="None">{NONE}</span>;
}

/** Policy references as a lawyer reads them ("execution_policy.class_3" becomes "matter policy, class 3"). */
export function humanPolicy(s?: string | null): string {
  return (s || '')
    .replace(/\(?\s*execution_policy\.class_(\d)\s*\)?/g, (m, n: string) => (m.startsWith('(') ? `(${terms().matter} policy, class ${n})` : `${terms().matter} policy, class ${n}`))
    .replace(/residency\.single_region/g, 'single-region residency')
    .replace(/professional_supervision/g, 'professional supervision');
}

export function Skel({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded bg-muted', className)} />;
}

export function ConsentPill({ value, className }: { value: IssueRecord['consent_required']; className?: string }) {
  if (!value || value === 'n_a') return <Empty className={cn('text-muted-foreground/60', className)} />;
  const tone = value === 'yes' ? 'blocked' : value === 'ambiguous' ? 'judgment' : 'muted';
  const label = value === 'yes' ? 'Yes' : value === 'ambiguous' ? 'Ambiguous' : 'No';
  return <Pill tone={tone} className={className}>{label}</Pill>;
}

export function ChangeBadge({ change, note }: { change?: IssueRecord['change']; note?: string }) {
  if (change !== 'new' && change !== 'changed') return null;
  const el = <Pill tone="run" className="uppercase tracking-wide">{change === 'new' ? 'New' : 'Changed'}</Pill>;
  if (!note) return el;
  return (
    <Tooltip>
      <TooltipTrigger asChild><span>{el}</span></TooltipTrigger>
      <TooltipContent className="max-w-xs">{dedash(note)}</TooltipContent>
    </Tooltip>
  );
}

export const STATUS_LABEL: Record<string, { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' }> = {
  open: { label: 'Open', tone: 'muted' },
  needs_judgment: { label: 'Needs judgment', tone: 'judgment' },
  resolved: { label: 'Decided', tone: 'ok' },
  accepted: { label: 'Risk accepted', tone: 'ok' },
  dismissed: { label: 'Dismissed', tone: 'muted' },
  superseded: { label: 'Superseded', tone: 'muted' },
};

export function IssueStatus({ status }: { status: IssueRecord['status'] }) {
  const m = STATUS_LABEL[status] || { label: status, tone: 'muted' as const };
  return <Pill tone={m.tone}>{m.label}</Pill>;
}

/** Council (second reviewer) verdict glyph. */
export function CouncilIcon({ council }: { council: IssueRecord['council'] }) {
  if (!council) return <Empty />;
  const v = council.verdict;
  const tone = v === 'confirmed' ? 'text-ok' : v === 'revised' ? 'text-judgment' : 'text-blocked';
  const label = v === 'confirmed' ? 'Council confirmed Nyaya Setu’s finding' : v === 'revised' ? 'Council revised the finding' : 'Council reviewers disagree: your call';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn('inline-flex items-center gap-1 text-xs', tone)} aria-label={label}>
          <Users className="size-3.5" />
          <span className="hidden 2xl:inline capitalize">{String(v || '').replace(/_/g, ' ')}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Calibrated support check (Jev) glyph. */
export function JevIcon({ issue }: { issue: IssueRecord }) {
  const j = issue.checks?.jev;
  if (!j) return <Empty />;
  const label = j.escalate ? `Escalated to the Council: ${dedash(j.reason)}` : 'Passage supports the conclusion';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn('inline-flex', j.escalate ? 'text-judgment' : 'text-ok')} aria-label={label}>
          {j.escalate ? <AlertTriangle className="size-3.5" /> : <Check className="size-3.5" strokeWidth={2.5} />}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{label}</TooltipContent>
    </Tooltip>
  );
}

export function VerifiedGlyph({ verified }: { verified: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn('inline-flex', verified ? 'text-ok' : 'text-blocked')} aria-label={verified ? 'Quote verified against source' : 'Quote not verified'}>
          {verified ? <ShieldCheck className="size-3.5" /> : <ShieldAlert className="size-3.5" />}
        </span>
      </TooltipTrigger>
      <TooltipContent>{verified ? 'Every quote verified verbatim against the stored source' : 'A supporting quote could not be verified'}</TooltipContent>
    </Tooltip>
  );
}

export function Hint({ children, label }: { children: React.ReactNode; label: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="max-w-xs">{label}</TooltipContent>
    </Tooltip>
  );
}

export function QuestionIcon() { return <CircleHelp className="size-3.5" />; }

/** Split an issue's action_required into the action and Nyaya Setu's "why this needs you". */
export function splitWhy(action: string): { action: string; why: string } {
  const [a, ...rest] = (action || '').split(/\n+\s*Why this needs you:\s*/i);
  return { action: a.trim(), why: rest.join(' ').trim() };
}

export function daysUntil(date?: string | null, now = Date.now()): number | null {
  if (!date) return null;
  const d = new Date(date.replace(' ', 'T'));
  if (isNaN(d.getTime())) return null;
  return Math.ceil((d.getTime() - now) / 86400000);
}
