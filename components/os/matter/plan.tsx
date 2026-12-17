'use client';
// Nyaya Setu's plan: compact (overview) and full (Plan tab, with the review bar
// for a proposed plan: approve with removed steps, revise, cancel).
import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, CircleHelp, CornerDownRight, History, ListChecks, RotateCcw, X } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useNow } from '@/lib/os/hooks';
import { CAPABILITY_LABEL, dateTime, dedash, relTime, usd } from '@/lib/os/format';
import { Panel, Pill, Progress, RiskBadge, SectionTitle, STEP_META, StepGlyph } from '@/components/os/ui';
import type { PlanRecord, PlanStepRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { useCockpitNav } from './nav';
import { Btn, Skel, humanPolicy } from './bits';
import { ObjectiveComposer, PlanCompiling } from './objective-composer';
import { terms, lawyerWord } from '@/lib/os/country';

const PLAN_STATUS: Record<string, { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' }> = {
  compiling: { label: 'Drafting', tone: 'run' },
  proposed: { label: 'Awaiting your review', tone: 'judgment' },
  approved: { label: 'Approved', tone: 'run' },
  running: { label: 'Running', tone: 'run' },
  paused: { label: 'Paused', tone: 'judgment' },
  completed: { label: 'Complete', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  failed: { label: 'Failed', tone: 'blocked' },
};

export function PlanStatusPill({ status }: { status: PlanRecord['status'] }) {
  const m = PLAN_STATUS[status] || { label: status, tone: 'muted' as const };
  return <Pill tone={m.tone}>{m.label}</Pill>;
}

/** A capability in words ("tabular.review" reads "Tabular review" when it has no label yet). */
const capabilityLabel = (c: string) => CAPABILITY_LABEL[c] || (c.replace(/[._]+/g, ' ').trim().replace(/^\w/, (x) => x.toUpperCase()) || c);

function duration(a?: string, b?: string, now = Date.now()): string {
  if (!a) return '';
  const s = new Date(a.replace(' ', 'T')).getTime();
  const e = b ? new Date(b.replace(' ', 'T')).getTime() : now;
  const sec = Math.max(0, Math.round((e - s) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  return m < 60 ? `${m}m ${sec % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function policyText(step: PlanStepRecord): { text: string; tone: 'ok' | 'judgment' | 'blocked' | 'muted' } {
  const p = step.policy_decision;
  const reason = humanPolicy(dedash(p?.reason || '')).replace(/\.$/, '');
  if (!p) return { text: step.requires_approval ? `Requires ${lawyerWord()} approval` : 'Awaiting policy check', tone: step.requires_approval ? 'judgment' : 'muted' };
  if (p.rule === 'blocked') return { text: `Blocked: ${reason || `not permitted under ${terms().matter} policy`}`, tone: 'blocked' };
  if (p.rule === 'approval' || step.requires_approval) return { text: `Requires ${lawyerWord()} approval: ${reason || `${terms().matter} policy`}`, tone: 'judgment' };
  return { text: `Automatic: ${reason || `permitted under ${terms().matter} policy`}`, tone: 'muted' };
}

/** Right-hand status for a step (link targets for approval / judgment). */
function StepStatusCell({ step }: { step: PlanStepRecord }) {
  const nav = useCockpitNav();
  const meta = STEP_META[step.status];
  if (step.status === 'waiting_approval') {
    return <Link href={step.approval ? `/approvals?id=${step.approval}` : '/approvals'} className="text-xs font-medium text-judgment hover:underline">Waiting for your approval →</Link>;
  }
  if (step.status === 'waiting_judgment') {
    return <button onClick={() => nav.setTab('issues', { view: 'judgment' })} className="text-xs font-medium text-judgment hover:underline">Needs your judgment →</button>;
  }
  if (step.status === 'running') return <span className="text-xs font-medium text-run">Running</span>;
  if (step.status === 'blocked') return <span className="text-xs font-medium text-blocked">Blocked by policy</span>;
  if (step.status === 'failed') return <span className="text-xs font-medium text-blocked">Failed</span>;
  return <span className={cn('text-xs', meta.tone === 'ok' ? 'text-muted-foreground' : 'text-muted-foreground/80')}>{meta.label}</span>;
}

/** Compact plan (Overview). */
export function PlanCompact() {
  const { plan, planSteps, loading } = useMatter();
  const nav = useCockpitNav();
  if (loading) return <div className="space-y-3 p-5">{[0, 1, 2, 3, 4].map((i) => <Skel key={i} className="h-4" />)}</div>;
  if (!plan) return <p className="px-5 py-5 text-[13px] text-muted-foreground">No plan yet. Give Nyaya Setu the objective and it will propose one for your approval.</p>;
  if (plan.status === 'compiling') return <PlanCompiling className="border-0" objective={plan.objective} />;
  const steps = planSteps.filter((s) => s.status !== 'skipped');
  const done = steps.filter((s) => s.status === 'completed').length;
  return (
    <div>
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
          <PlanStatusPill status={plan.status} />
          {plan.status !== 'completed' && steps.length > 0 && <span className="nums">{done} of {steps.length} steps done</span>}
        </div>
        <Btn variant="link" onClick={() => nav.setTab('plan')} className="text-xs">Full plan</Btn>
      </div>
      {plan.status === 'proposed' && (
        <div className="flex items-center justify-between gap-3 border-b bg-judgment-soft/60 px-5 py-3 text-[13.5px]">
          <span>Nyaya Setu proposed a {steps.length}-step plan. Nothing runs until you approve it.</span>
          <Btn onClick={() => nav.setTab('plan')}>Review plan</Btn>
        </div>
      )}
      <ol className="divide-y">
        {steps.map((s) => (
          <li key={s.id} className={cn('px-5 py-3.5', s.status === 'running' && 'bg-run-soft/40')}>
            <div className="flex items-center gap-3">
              <StepGlyph status={s.status} />
              <span className={cn('min-w-0 flex-1 truncate text-[13.5px]', s.status === 'completed' && 'text-muted-foreground', s.status === 'running' && 'font-medium')}>{dedash(s.title)}</span>
              <span className="shrink-0"><StepStatusCell step={s} /></span>
            </div>
            {s.status === 'running' && (
              <div className="mt-2 pl-7">
                <Progress value={s.progress} />
                {s.progress_note && <p className="mt-1.5 truncate text-xs text-muted-foreground">{dedash(s.progress_note)}</p>}
              </div>
            )}
            {s.status === 'completed' && s.progress_note && <p className="mt-0.5 truncate pl-7 text-xs text-muted-foreground/80">{dedash(s.progress_note)}</p>}
            {s.status === 'blocked' && s.policy_decision?.reason && <p className="mt-0.5 pl-7 text-xs text-blocked">{humanPolicy(dedash(s.policy_decision.reason))}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Full Plan tab. */
export function PlanTab() {
  const { plan, plans, planSteps, steps, sources, loading, matter, userById } = useMatter();
  const now = useNow(5_000);
  const [skip, setSkip] = React.useState<Set<string>>(new Set());
  const [revise, setRevise] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  if (loading) return <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skel key={i} className="h-16" />)}</div>;
  if (!plan) return <ObjectiveComposer />;
  if (plan.status === 'compiling') return <PlanCompiling objective={plan.objective} />;

  const proposed = plan.status === 'proposed';
  const byKey = new Map(planSteps.map((s) => [s.key, s]));
  const active = planSteps.filter((s) => !skip.has(s.id) && s.status !== 'skipped');
  const modelSteps = active.filter((s) => !['source.ingest', 'deadlines.track', 'email.send_external', 'workproduct.approve'].includes(s.capability)).length;
  const estCalls = Math.max(10, Math.round((matter?.health?.sources_total || sources.length || 20) * 2.2 + modelSteps * 3));
  const previous = plans.filter((p) => p.id !== plan.id);
  const done = planSteps.filter((s) => s.status === 'completed').length;
  const totalCost = planSteps.reduce((a, s) => a + (s.cost_usd || 0), 0) || plan.cost_usd;

  const act = async (action: 'approve' | 'cancel' | 'revise', extra: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      await osApi(`/plans/${plan.id}`, { method: 'POST', json: { action, ...extra } });
      toast.success(action === 'approve' ? 'Plan approved. Nyaya Setu is starting.' : action === 'cancel' ? 'Plan cancelled.' : 'Nyaya Setu is revising the plan.');
      setSkip(new Set()); setRevise(null);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const live = !['completed', 'cancelled', 'failed'].includes(plan.status);
  return (
    <div className="space-y-10">
      <Panel className="p-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <PlanStatusPill status={plan.status} />
          {plan.kind === 'incremental' && <span>Update run</span>}
          {plan.approved_by && <span>Approved by {userById(plan.approved_by)?.name || 'a lawyer'} {relTime(plan.approved_at, now)}</span>}
          <span className="ml-auto nums">{live && planSteps.length > 0 && `${done} of ${planSteps.filter((s) => s.status !== 'skipped').length} done · `}{usd(totalCost)} API-equivalent</span>
        </div>
        <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Objective</p>
        <p className="mt-1.5 max-w-3xl font-serif text-xl leading-snug text-balance">{dedash(plan.objective)}</p>
        {plan.summary && <p className="mt-3 max-w-3xl font-serif text-[15.5px] leading-relaxed text-foreground/85">{dedash(plan.summary)}</p>}
        {(plan.assumptions?.length > 0 || plan.questions?.length > 0) && (
          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2">
            {plan.assumptions?.length > 0 && (
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"><ListChecks className="size-3.5" /> Nyaya Setu’s assumptions</p>
                <ul className="space-y-1.5 text-[13px] leading-relaxed">{plan.assumptions.map((a, i) => <li key={i} className="flex gap-2"><span className="text-muted-foreground">·</span><span>{dedash(a)}</span></li>)}</ul>
              </div>
            )}
            {plan.questions?.length > 0 && (
              <div className="rounded-lg border border-judgment/30 bg-judgment-soft/50 p-4">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-judgment"><CircleHelp className="size-3.5" /> Nyaya Setu’s questions for you</p>
                <ul className="space-y-1.5 text-[13px] leading-relaxed">{plan.questions.map((q, i) => <li key={i} className="flex gap-2"><span className="font-mono text-xs text-judgment">{i + 1}.</span><span>{dedash(q)}</span></li>)}</ul>
                <p className="mt-2 text-xs text-muted-foreground">Answer in the Nyaya Setu tab, or when you revise the plan.</p>
              </div>
            )}
          </div>
        )}
      </Panel>

      {proposed && (
        <div className="glass sticky top-[var(--cockpit-sticky,112px)] z-10 rounded-xl border border-primary/25 p-4 sm:px-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-tight">Review Nyaya Setu’s plan</p>
              <p className="mt-1 text-xs text-muted-foreground nums">
                {active.length} steps{skip.size ? ` (${skip.size} removed)` : ''} · about {estCalls} model calls, usually 8–15 min. Steps that need approval stop for you.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn variant="ghost" disabled={busy} onClick={() => act('cancel')}><X /> Cancel</Btn>
              <Btn disabled={busy} onClick={() => setRevise(revise === null ? '' : null)}><RotateCcw /> Revise</Btn>
              <Btn variant="primary" disabled={busy || !active.length} onClick={() => act('approve', { skip: [...skip] })}><Check /> Approve &amp; start</Btn>
            </div>
          </div>
          <AnimatePresence>
            {revise !== null && (
              <motion.form initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden"
                onSubmit={(e) => { e.preventDefault(); act('revise', { objective: revise.trim() ? `${plan.objective}\n\nRevision from the lawyer: ${revise.trim()}` : plan.objective }); }}>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <textarea autoFocus value={revise} onChange={(e) => setRevise(e.target.value)} rows={2}
                    placeholder="Tell Nyaya Setu what to change, e.g. “Skip the email; add a regulatory approvals check for HSR and CFIUS.”"
                    className="min-h-16 flex-1 resize-y rounded-md border bg-card px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20" />
                  <Btn type="submit" variant="primary" disabled={busy}>Send to Nyaya Setu</Btn>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      )}

      <section>
        <SectionTitle>Steps</SectionTitle>
        <ol className="overflow-hidden rounded-xl border bg-card">
          {planSteps.map((s, idx) => (
            <StepRow key={s.id} step={s} index={idx} byKey={byKey} now={now} proposed={proposed}
              removed={skip.has(s.id)} onToggle={() => setSkip((prev) => { const n = new Set(prev); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n; })} />
          ))}
        </ol>
      </section>

      {(plan.status === 'completed' || plan.status === 'failed') && (
        <section>
          <SectionTitle>Next objective</SectionTitle>
          <ObjectiveComposer variant="inline" />
        </section>
      )}

      {previous.length > 0 && (
        <section>
          <SectionTitle>Earlier plans &amp; update runs</SectionTitle>
          <ul className="divide-y rounded-xl border bg-card">
            {previous.map((p) => <PreviousPlan key={p.id} plan={p} steps={steps.filter((s) => s.plan === p.id)} />)}
          </ul>
        </section>
      )}
    </div>
  );
}

function StepRow({ step: s, index, byKey, now, proposed, removed, onToggle }: {
  step: PlanStepRecord; index: number; byKey: Map<string, PlanStepRecord>; now: number; proposed: boolean; removed: boolean; onToggle: () => void;
}) {
  const [open, setOpen] = React.useState(s.status === 'running' || s.status === 'failed' || s.status === 'blocked');
  const pol = policyText(s);
  const deps = (s.depends_on || []).map((k) => byKey.get(k)?.title).filter(Boolean).map((t) => dedash(t as string));
  const out = s.output as { summary?: string } | null;
  const skipped = removed || s.status === 'skipped';
  return (
    <li className={cn('border-b last:border-b-0', s.status === 'running' && 'bg-run-soft/30', skipped && 'opacity-55')}>
      <div className="flex items-start gap-3 px-5 py-4">
        <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-xs text-muted-foreground/70">{index + 1}</span>
        <span className="mt-0.5"><StepGlyph status={removed ? 'skipped' : s.status} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <button onClick={() => setOpen((v) => !v)} className={cn('text-left text-[14px] font-medium hover:underline underline-offset-2', skipped && 'line-through decoration-muted-foreground/50')}>{dedash(s.title)}</button>
            <Pill tone="muted">{capabilityLabel(s.capability)}</Pill>
            <RiskBadge riskClass={s.risk_class} />
          </div>
          {!open && s.status === 'completed' && s.progress_note && <p className="mt-1.5 text-[13px] text-foreground/75">{dedash(s.progress_note)}</p>}
          <p className={cn('mt-1 text-xs', pol.tone === 'blocked' ? 'text-blocked' : pol.tone === 'judgment' ? 'text-judgment' : 'text-muted-foreground')}>{pol.text}</p>
          {s.status === 'running' && (
            <div className="mt-2 max-w-xl">
              <Progress value={s.progress} />
              <p className="mt-1 text-xs text-muted-foreground">{dedash(s.progress_note) || 'Working…'} <span className="tabular-nums text-muted-foreground/70">· {duration(s.started_at, undefined, now)}</span></p>
            </div>
          )}
          <AnimatePresence initial={false}>
            {open && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="mt-2 space-y-2 text-[13px] leading-relaxed">
                  {s.description && <p className="text-foreground/85">{dedash(s.description)}</p>}
                  {deps.length > 0 && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><CornerDownRight className="size-3.5" /> After: {deps.join(' · ')}</p>}
                  {out?.summary && s.status !== 'running' && <p className="rounded-md bg-muted/50 px-3 py-2 text-xs"><span className="font-medium">Output:</span> {dedash(out.summary)}</p>}
                  {s.error && <p className="rounded-md bg-blocked-soft px-3 py-2 text-xs text-blocked">{humanPolicy(dedash(s.error))}</p>}
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                    {s.started_at && <span>Started {dateTime(s.started_at)}</span>}
                    {s.finished_at && <span>Finished {dateTime(s.finished_at)} ({duration(s.started_at, s.finished_at)})</span>}
                    {(s.cost_usd || 0) > 0 && <span>{usd(s.cost_usd)} API-equivalent</span>}
                    {s.attempts > 1 && <span>{s.attempts} attempts</span>}
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {proposed && s.status === 'queued' ? (
            <Btn variant={removed ? 'outline' : 'ghost'} className="h-8 px-2.5" onClick={onToggle} aria-pressed={removed}>
              {removed ? 'Restore step' : 'Remove step'}
            </Btn>
          ) : (
            <StepStatusCell step={s} />
          )}
          <button onClick={() => setOpen((v) => !v)} aria-label={open ? 'Collapse step' : 'Expand step'} aria-expanded={open} className="-mr-1.5 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground">
            <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
          </button>
        </div>
      </div>
    </li>
  );
}

function PreviousPlan({ plan, steps }: { plan: PlanRecord; steps: PlanStepRecord[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <li>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="row-hover flex w-full items-center gap-3 px-5 py-3.5 text-left">
        <History className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px]">{dedash(plan.objective)}</span>
          <span className="text-xs text-muted-foreground nums">{plan.kind === 'incremental' ? 'Update run' : 'Objective plan'} · {dateTime(plan.created)} · {steps.length} steps · {usd(plan.cost_usd)}</span>
        </span>
        <PlanStatusPill status={plan.status} />
        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ol className="space-y-2 border-t bg-muted/20 px-5 py-4">
          {plan.summary && <p className="mb-2 text-[13px] leading-relaxed text-foreground/80">{dedash(plan.summary)}</p>}
          {steps.map((s) => (
            <li key={s.id} className="flex items-center gap-2.5 text-[13px]">
              <StepGlyph status={s.status} className="size-3.5" />
              <span className="min-w-0 flex-1 truncate">{dedash(s.title)}</span>
              <span className="truncate text-xs text-muted-foreground">{dedash(s.progress_note)}</span>
            </li>
          ))}
          {!steps.length && <li className="text-[13px] text-muted-foreground/80">No steps recorded</li>}
        </ol>
      )}
    </li>
  );
}
