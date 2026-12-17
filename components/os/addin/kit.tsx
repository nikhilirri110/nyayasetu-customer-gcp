'use client';
// Task-pane kit: compact chrome and controls for a 320–450px Office pane.
// Glass is used on the sticky header only (restrained, over warm paper);
// content stays crisp and opaque.
import * as React from 'react';
import { ChevronDown, ExternalLink, LogOut, ShieldAlert, Square, UserRound, CircleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NyayaSetuMark } from '@/components/brand';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ApiError, useSession, webUrl } from './session';
import { openExternal } from './office';
import { terms } from '@/lib/os/country';

export function Monogram({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 128 128" aria-hidden className={cn('size-6 shrink-0', className)}>
      <rect width="128" height="128" rx="30" className="fill-primary" />
      <path d="M 84.74 40.96 A 31 31 0 1 0 84.74 87.04" fill="none" className="stroke-primary-foreground" strokeWidth="13" strokeLinecap="round" />
    </svg>
  );
}

// ── Buttons ─────────────────────────────────────────────────────────────────
type BtnProps = React.ComponentProps<'button'> & { tone?: 'primary' | 'quiet' | 'ghost'; size?: 'sm' | 'md' };
export const Btn = React.forwardRef<HTMLButtonElement, BtnProps>(function Btn({ tone = 'quiet', size = 'md', className, ...p }, ref) {
  return (
    <button
      ref={ref}
      {...p}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap outline-none transition-[background-color,color,box-shadow,transform] duration-150 ease-out',
        'focus-visible:ring-2 focus-visible:ring-ring/45 focus-visible:ring-offset-1 focus-visible:ring-offset-background active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-3.5 [&_svg]:shrink-0',
        size === 'md' ? 'h-8 px-3 text-[13px]' : 'h-7 px-2 text-xs',
        tone === 'primary' && 'bg-primary text-primary-foreground shadow-[0_1px_2px_oklch(0.3_0.06_245/0.25)] hover:bg-primary/92',
        tone === 'quiet' && 'border bg-card text-foreground hover:bg-muted',
        tone === 'ghost' && 'text-muted-foreground hover:bg-muted hover:text-foreground',
        className,
      )}
    />
  );
});

export function Chip({ active, className, ...p }: React.ComponentProps<'button'> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...p}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs whitespace-nowrap outline-none transition-colors',
        'focus-visible:ring-2 focus-visible:ring-ring/45',
        active ? 'border-primary/40 bg-primary/8 text-primary' : 'bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground',
        className,
      )}
    />
  );
}

/** Two- or three-way segmented control. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; disabled?: boolean }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border bg-muted/60 p-0.5">
      {options.map((o) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-6 rounded-[5px] px-2.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 disabled:opacity-40',
            value === o.value ? 'bg-card font-medium text-foreground shadow-[0_1px_2px_oklch(0_0_0/0.08)]' : 'text-muted-foreground hover:text-foreground',
          )}
        >{o.label}</button>
      ))}
    </div>
  );
}

export function Label({ children, htmlFor, aside }: { children: React.ReactNode; htmlFor?: string; aside?: React.ReactNode }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      <label htmlFor={htmlFor} className="text-[11px] font-semibold tracking-[0.07em] text-muted-foreground uppercase">{children}</label>
      {aside}
    </div>
  );
}

export const fieldCls = 'w-full rounded-md border bg-card px-2.5 text-[13px] outline-none transition-shadow placeholder:text-muted-foreground/80 focus-visible:border-ring/60 focus-visible:ring-2 focus-visible:ring-ring/25';

export function Select({ className, children, ...p }: React.ComponentProps<'select'>) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <select {...p} className={cn(fieldCls, 'h-8 appearance-none truncate pr-7')}>{children}</select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}

// ── Header ──────────────────────────────────────────────────────────────────
export function PaneHeader({ preview, hostLabel, children }: { preview: boolean; hostLabel: string; children?: React.ReactNode }) {
  const { session, matterId, setMatter, matter } = useSession();
  return (
    <header className="glass sticky top-0 z-30 border-b border-foreground/[0.07]">
      <div className="flex h-11 items-center gap-2 px-3">
        <Monogram />
        {session ? (
          <Select aria-label={terms().Matter} value={matterId} onChange={(e) => setMatter(e.target.value)} className="flex-1" title={matter ? `${matter.name} · ${matter.number}` : `No ${terms().matter}`}>
            <option value="">No {terms().matter} · this {hostLabel === 'Outlook' ? 'email' : 'document'} only</option>
            {session.matters.map((m) => <option key={m.id} value={m.id}>{m.name}{m.number ? ` · ${m.number}` : ''}</option>)}
          </Select>
        ) : <span className="flex-1 text-[13px] font-medium">Nyaya Setu</span>}
        {preview && (
          <span title={`Running outside Office on a real ${terms().matter} document. Open in Word or Outlook for live editing.`} className="shrink-0 rounded-full border border-judgment/30 bg-judgment-soft px-2 py-0.5 text-[10px] font-medium text-judgment">
            Preview
          </span>
        )}
        {session && <AccountMenu />}
      </div>
      {children}
    </header>
  );
}

function daysLeft(iso?: string) {
  if (!iso) return null;
  const d = Math.round((Date.parse(iso.replace(' ', 'T')) - Date.now()) / 86400000);
  return Number.isFinite(d) ? d : null;
}

function AccountMenu() {
  const { session, signOut, matterId } = useSession();
  if (!session) return null;
  const left = daysLeft(session.token?.expires);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label="Account" className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring/45 focus-visible:ring-offset-1">
          {session.user.initials || <UserRound className="size-3.5" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="text-[13px] font-medium">{session.user.name}</div>
          <div className="truncate text-xs text-muted-foreground">{session.user.email}</div>
          {left !== null && <div className="mt-1 text-[11px] text-muted-foreground">Paired · renews in {left} days</div>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openExternal(webUrl(matterId ? `/matters/${matterId}` : '/today'))}>
          <ExternalLink className="size-3.5" /> Open Nyaya Setu
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => signOut()}>
          <LogOut className="size-3.5" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface TabDef<T extends string> { id: T; label: string; icon: React.ComponentType<{ className?: string }> }
export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: TabDef<T>[]; value: T; onChange: (t: T) => void }) {
  return (
    <nav role="tablist" aria-label="Actions" className="flex px-1.5">
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id} role="tab" aria-selected={on} id={`tab-${t.id}`} aria-controls={`panel-${t.id}`}
            onClick={() => onChange(t.id)}
            className={cn(
              'relative flex h-11 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] outline-none transition-colors',
              'focus-visible:bg-muted/70',
              on ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <t.icon className={cn('size-4', on && 'text-primary')} />
            {t.label}
            <span className={cn('absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-primary transition-opacity duration-200', on ? 'opacity-100' : 'opacity-0')} />
          </button>
        );
      })}
    </nav>
  );
}

// ── Progress, errors, footers ─────────────────────────────────────────────
export function Working({ stages, startedAt, onStop }: { stages: string[]; startedAt: number; onStop?: () => void }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));
  const stage = stages[Math.min(stages.length - 1, Math.floor(secs / 12))];
  return (
    <div role="status" aria-live="polite" className="space-y-3 py-1">
      <div className="flex items-center gap-2 text-[13px]">
        <span className="relative inline-flex size-2 shrink-0 rounded-full bg-run">
          <span className="absolute inset-0 rounded-full bg-run opacity-60 motion-safe:animate-ping" />
        </span>
        <span className="min-w-0 flex-1 truncate">{stage}</span>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{secs}s</span>
        {onStop && <Btn tone="ghost" size="sm" onClick={onStop} aria-label="Stop"><Square className="fill-current" /> Stop</Btn>}
      </div>
      <div className="space-y-2.5" aria-hidden>
        {[92, 78, 85, 60].map((w, i) => (
          <div key={i} className="space-y-1.5 border-t pt-2.5 first:border-t-0 first:pt-0">
            <div className="h-2.5 rounded bg-muted motion-safe:animate-pulse" style={{ width: `${w}%` }} />
            <div className="h-2 rounded bg-muted/70 motion-safe:animate-pulse" style={{ width: `${w - 25}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: ApiError | Error | string; onRetry?: () => void }) {
  const msg = typeof error === 'string' ? error : error.message;
  const status = error instanceof ApiError ? error.status : 0;
  const policy = status === 403;
  return (
    <div role="alert" className={cn('rounded-lg px-3 py-2.5 text-[13px]', policy ? 'bg-blocked-soft text-blocked' : 'border bg-card')}>
      <div className="flex items-start gap-2">
        {policy ? <ShieldAlert className="mt-0.5 size-4 shrink-0" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-blocked" />}
        <div className="min-w-0 flex-1">
          <p className={cn('font-medium', !policy && 'text-foreground')}>{policy ? 'Blocked by policy' : status === 413 ? 'Too long for one pass' : 'That didn’t work'}</p>
          <p className={cn('mt-0.5 text-pretty', policy ? 'text-blocked/90' : 'text-muted-foreground')}>{msg.replace(/^Blocked by this matter's policy\.\s*/, '')}</p>
          {onRetry && !policy && <Btn size="sm" tone="quiet" className="mt-2" onClick={onRetry}>Try again</Btn>}
        </div>
      </div>
    </div>
  );
}

export function AuditLine({ what }: { what?: string }) {
  const { matter } = useSession();
  return (
    <p className="pt-3 text-[11px] text-muted-foreground">
      {what ? `${what} · ` : ''}Logged to {matter ? `${matter.name} audit trail` : 'the firm audit trail'}
    </p>
  );
}

export function Panel({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return <section id={`panel-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`} className={cn('space-y-4 px-3 pt-3 pb-8', className)}>{children}</section>;
}

export function pagesOf(text: string) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return Math.max(1, Math.round(words / 500));
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
