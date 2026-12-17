'use client';
// "Give Nyaya Setu the objective." The matter-first entry point: an outcome, not a prompt.
import * as React from 'react';
import { toast } from 'sonner';
import { ArrowUp } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { terms } from '@/lib/os/country';
import { LisaMark } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { Btn } from './bits';

const EXAMPLES = [
  'Prepare the diligence report and keep us ready for signing',
  'Build the consent matrix and draft the consent request letters for my approval',
  'Tell me what changed in the new data-room uploads and update the memo',
];

// Non-transactional matters (immigration, litigation, family, advisory…).
const generalExamples = () => [
  `Get me up to speed: brief this ${terms().matter}, calendar the key dates and flag open items`,
  'What is due in the next 30 days, and what is missing from the file?',
  'Draft a status update to the client for my approval',
];

export function ObjectiveComposer({ className, variant = 'full' }: { className?: string; variant?: 'full' | 'inline' }) {
  const { id, plan, matter } = useMatter();
  const [value, setValue] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const submit = async (objective = value) => {
    const o = objective.trim();
    if (o.length < 8) { toast.error('Describe the outcome in a sentence.'); return; }
    setBusy(true);
    try {
      await osApi(`/matters/${id}/objective`, { method: 'POST', json: { objective: o } });
      setValue('');
      toast.success('Nyaya Setu is drafting a plan. You approve it before anything runs.');
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  if (plan?.status === 'compiling') return <PlanCompiling className={className} objective={plan.objective} />;
  const ready = value.trim().length >= 8;
  const inline = variant === 'inline';

  return (
    <div className={cn(!inline && 'rounded-xl border bg-card p-6', className)}>
      {!inline && (
        <div className="mb-4 flex items-center gap-3">
          <LisaMark />
          <div>
            <p className="font-serif text-lg leading-tight">Give Nyaya Setu the objective.</p>
            <p className="mt-0.5 text-xs text-muted-foreground">It proposes a plan. Nothing runs until you approve it.</p>
          </div>
        </div>
      )}
      <form
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        className={cn('flex items-end gap-2 border transition-[border-color,box-shadow] duration-(--dur-2)',
          inline
            ? 'glass rounded-2xl border-foreground/[0.08] py-1.5 pr-1.5 pl-4 focus-within:border-ring/50'
            : 'rounded-lg bg-background px-3 py-2 focus-within:border-ring focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--ring)_14%,transparent)]')}
      >
        <label htmlFor="objective" className="sr-only">Objective for Nyaya Setu</label>
        <textarea
          id="objective"
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
          placeholder={plan ? 'Next objective for Nyaya Setu…' : 'Give Nyaya Setu the objective…'}
          className="field-sizing-content max-h-40 min-h-8 flex-1 resize-none bg-transparent py-1 text-[15px] leading-6 outline-none placeholder:text-muted-foreground/80"
          disabled={busy}
        />
        {/* Quiet until there is an objective to send. */}
        <Btn type="submit" variant={ready ? 'primary' : 'ghost'} disabled={busy || !ready} aria-label="Send objective to Nyaya Setu"
          className={cn('h-8 rounded-lg', inline && 'rounded-xl', !ready && 'text-muted-foreground')}>
          <ArrowUp /> <span className="hidden sm:inline">Plan it</span>
        </Btn>
      </form>
      {!inline && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {(() => { const ex = (matter as any)?.deal?.buyer ? EXAMPLES : generalExamples(); return matter?.objective && !ex.includes(matter.objective) ? [matter.objective, ...ex.slice(1)] : ex; })().map((ex: string) => (
            <button key={ex} type="button" onClick={() => setValue(ex)} className="rounded-full border bg-card px-3 py-1.5 text-left text-[13px] text-muted-foreground transition-colors duration-(--dur-1) hover:border-foreground/20 hover:text-foreground">
              {ex}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PlanCompiling({ className, objective }: { className?: string; objective?: string }) {
  return (
    <div className={cn('rounded-xl border bg-card p-6', className)} aria-live="polite">
      <div className="flex items-center gap-3">
        <LisaMark state="planning" />
        <div className="min-w-0">
          <p className="text-sm font-medium">Nyaya Setu is drafting a plan…</p>
          {objective && <p className="truncate text-[14px] text-muted-foreground">“{objective}”</p>}
        </div>
      </div>
      <div className="mt-4 space-y-3">
        {[70, 55, 62, 48, 58].map((w, i) => (
          <div key={i} className="flex items-center gap-3">
            <span className="size-4 shrink-0 animate-pulse rounded-full bg-muted" />
            <div className="h-3 animate-pulse rounded bg-muted" style={{ width: `${w}%`, animationDelay: `${i * 120}ms` }} />
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Nothing runs until you approve the plan.</p>
    </div>
  );
}
