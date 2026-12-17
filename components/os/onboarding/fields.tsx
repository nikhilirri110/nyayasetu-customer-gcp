'use client';
// Small form primitives for the new-matter flow. Quiet, hairline, keyboard-first.
import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ALL_STEPS } from './draft';

/** Fields Nyaya Setu filled from intake, by label: a quiet marker with the words it came from. */
export interface IntakeMark { quote: string; source: string; confidence: 'high' | 'medium' | 'low' }
export const IntakeMarks = React.createContext<Record<string, IntakeMark>>({});

export function Field({ label, hint, error, required, children, className, htmlFor }: {
  label: string; hint?: React.ReactNode; error?: string | null; required?: boolean; children: React.ReactNode; className?: string; htmlFor?: string;
}) {
  const mark = React.useContext(IntakeMarks)[label];
  return (
    <div className={cn('min-w-0 space-y-2', className)}>
      <label htmlFor={htmlFor} className="flex items-baseline gap-1 text-[13px] font-medium text-foreground">
        {label}
        {required && <span className="text-muted-foreground" aria-hidden>*</span>}
        {mark && (
          <span title={mark.quote ? `From ${mark.source || 'intake'}: “${mark.quote}”` : `From ${mark.source || 'intake'}`}
            className={cn('ml-1 cursor-help text-xs font-normal', mark.confidence === 'low' ? 'text-judgment' : 'text-primary')}>
            {mark.confidence === 'low' ? 'From intake, check' : 'From intake'}
          </span>
        )}
      </label>
      {children}
      {error ? <p className="text-xs leading-5 text-blocked">{error}</p> : hint ? <p className="text-xs leading-5 text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export const inputCls = 'h-10 w-full rounded-lg border bg-card px-3 text-[14px] outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-blocked/60';

export const TextInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, ...p }, ref) {
  return <input ref={ref} {...p} className={cn(inputCls, className)} />;
});

export function NativeSelect({ className, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...p} className={cn(inputCls, 'appearance-none bg-[length:12px] bg-[right_10px_center] bg-no-repeat pr-8', className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}>
      {children}
    </select>
  );
}

/** Segmented control (radio group). Same material as the shared ui Segmented; md sits level with a 40px input. */
export function Segmented<T extends string>({ value, onChange, options, className, size = 'md', ariaLabel }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode; disabled?: boolean; title?: string }[]; className?: string; size?: 'sm' | 'md'; ariaLabel?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-foreground/[0.05] p-0.5', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} disabled={o.disabled} title={o.title}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center justify-center rounded-md whitespace-nowrap transition-[background-color,color,box-shadow] duration-(--dur-2) ease-(--ease-out) outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-40',
              size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-9 px-3.5 text-[13px]',
              on ? 'bg-card font-medium text-foreground shadow-[0_1px_2px_oklch(0.27_0.02_248/0.08),0_0_0_0.5px_oklch(0.27_0.02_248/0.08)]' : 'text-muted-foreground hover:text-foreground',
            )}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Free-text chips (jurisdictions, uses). Enter or comma adds. */
export function ChipsInput({ value, onChange, placeholder, suggestions = [], id }: {
  value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[]; id?: string;
}) {
  const [draft, setDraft] = React.useState('');
  const add = (s: string) => {
    const t = s.trim().replace(/,$/, '');
    if (t && !value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
    setDraft('');
  };
  const rest = suggestions.filter((s) => !value.includes(s));
  return (
    <div className="space-y-2">
      <div className={cn(inputCls, 'flex h-auto min-h-10 flex-wrap items-center gap-1.5 py-1.5')}>
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground">
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="text-muted-foreground hover:text-foreground">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input id={id} value={draft} placeholder={value.length ? '' : placeholder}
          onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); add(draft); }
            else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => draft && add(draft)}
          className="min-w-[8rem] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70" />
      </div>
      {rest.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {rest.map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-md border border-dashed px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-solid hover:text-foreground">
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Toggleable option chips (multi-select from a preset list). */
export function ToggleChips({ options, value, onChange, tone = 'primary' }: { options: string[]; value: string[]; onChange: (v: string[]) => void; tone?: 'primary' | 'blocked' }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
            className={cn('rounded-md border px-2.5 py-1.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
              on ? (tone === 'primary' ? 'border-primary/30 bg-primary/10 text-primary' : 'border-blocked/30 bg-blocked-soft text-blocked') : 'text-muted-foreground hover:text-foreground')}>
            {o}
          </button>
        );
      })}
    </div>
  );
}

export function StepHeader({ n, title, lede }: { n: number; title: string; lede: React.ReactNode }) {
  return (
    <header className="mb-10">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-serif text-[30px] leading-[1.15] tracking-[-0.015em]">{title}</h2>
        {/* Below lg the progress strip above already shows the count. */}
        <p className="hidden shrink-0 text-[12px] text-muted-foreground nums lg:block">Step {n} of {ALL_STEPS.length}</p>
      </div>
      <p className="mt-2 max-w-[60ch] text-[14px] leading-6 text-muted-foreground">{lede}</p>
    </header>
  );
}

/** A quiet explanatory aside ("what this means"). */
export function Note({ children, tone = 'muted', icon, className }: { children: React.ReactNode; tone?: 'muted' | 'ok' | 'judgment' | 'blocked'; icon?: React.ReactNode; className?: string }) {
  const t = { muted: 'bg-muted/50 text-muted-foreground', ok: 'bg-ok-soft text-ok', judgment: 'bg-judgment-soft text-judgment', blocked: 'bg-blocked-soft text-blocked' }[tone];
  return (
    <div className={cn('flex gap-2.5 rounded-lg px-3.5 py-3 text-[13px] leading-relaxed', t, className)}>
      {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>}
      <div className="min-w-0 [&_strong]:font-semibold">{children}</div>
    </div>
  );
}
