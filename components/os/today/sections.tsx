'use client';
// Today: section building blocks. The page answers one question first, "what
// needs my judgment, and what can I approve?", then what Nyaya Setu is doing, what
// it finished, what is due and what changed.
import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ChevronRight, FileSearch, ListChecks, FileText, CalendarClock, GitCompareArrows, Users, Plus } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { useEvidence } from '@/components/os/evidence-drawer';
import { MatterItemMenu, MatterMenu } from '@/components/os/context-menus';
import { ApprovalSummary } from '@/components/os/approvals/approval-summary';
import { Dot, Pill, SeverityBadge, SectionTitle, Progress, StepGlyph, LisaMark, COUNCIL_META } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import type { ApprovalRecord, DeadlineRecord, EventRecord, IssueRecord, MatterRecord, PlanRecord, PlanStepRecord, WorkProductRecord } from '@/lib/os/types';
import { ago, pbDate, plainSummary, cleanRefs, TOPIC_LABEL, CAPABILITY_LABEL } from '@/lib/os/format';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { terms } from '@/lib/os/country';

type ById = (id?: string) => MatterRecord | undefined;

/** Fallback for enum values with no label yet: "data_privacy" reads "Data privacy". */
const humanize = (s?: string) => (s || '').replace(/[._]+/g, ' ').trim().replace(/^\w/, (c) => c.toUpperCase());

const fade = { initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 }, transition: { duration: 0.2 } };

export function Section({ title, count, icon, action, children, className, id }: { title: string; count?: number; icon?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section className={cn('min-w-0', className)} aria-labelledby={id}>
      <SectionTitle action={action} className="pb-3">
        <span id={id} className="inline-flex items-center gap-1.5">
          {icon}
          {title}
          {count !== undefined && count > 0 && <span className="ml-0.5 rounded bg-foreground/[0.06] px-1.5 py-px text-[11px] font-medium text-foreground/75 nums">{count}</span>}
        </span>
      </SectionTitle>
      {children}
    </section>
  );
}

/** One muted line for an empty section: says what is true, no box around it. */
export function Quiet({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('text-[13px] leading-5 text-muted-foreground', className)}>{children}</p>;
}

/** Secondary row actions on pointer devices: hidden until the row is hovered or
 *  focused. Always visible on touch screens, where there is no hover. */
const REVEAL = 'opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/row:opacity-100 [@media(hover:hover)]:group-focus-within/row:opacity-100 focus-visible:opacity-100';

export function SkeletonRows({ n = 3, h = 'h-16' }: { n?: number; h?: string }) {
  return <div className="space-y-2" aria-busy="true" aria-label="Loading">{Array.from({ length: n }).map((_, i) => <div key={i} className={cn('animate-pulse rounded-xl bg-muted/70', h)} />)}</div>;
}

const SEV_RANK = { high: 0, medium: 1, low: 2 } as const;
export const sortDecisions = (issues: IssueRecord[]) => [...issues].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || (a.updated < b.updated ? 1 : -1));

/** Why does this issue need a lawyer? Say it plainly, from what Nyaya Setu recorded. */
function whyJudgment(i: IssueRecord): string {
  if (i.readings && i.readings.length > 1) return `${i.readings.length} plausible readings: ${i.readings.map((r) => r.label).join(' vs. ')}. Nyaya Setu will not pick one for you.`;
  if (i.council?.verdict === 'disputed') return 'An independent second review disagreed with Nyaya Setu’s reading. The call is yours.';
  if (i.consent_required === 'ambiguous') return 'Whether consent is required is genuinely ambiguous on the text.';
  const r = i.checks?.jev?.escalate ? i.checks.jev.reason : '';
  if (r && r.length > 40) return r;
  if (i.deviation) return `Deviates from the playbook: ${i.deviation}`;
  if (r && /partly|weak|not/.test(r)) return `The quoted text only partly supports the finding. ${i.action_required || ''}`.trim();
  return i.action_required || i.description;
}

/** The decision queue: compact rows, highest severity first; a row expands for the detail. */
export function DecisionQueue({ issues, byId, loading, limit = 6 }: { issues: IssueRecord[]; byId: ById; loading: boolean; limit?: number }) {
  const [all, setAll] = React.useState(false);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const sorted = React.useMemo(() => sortDecisions(issues), [issues]);
  const shown = all ? sorted : sorted.slice(0, limit);
  if (loading) return <SkeletonRows n={4} h="h-[84px]" />;
  if (!issues.length) return <Quiet>Nothing needs your judgment right now.</Quiet>;
  return (
    <div>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border bg-card">
        <AnimatePresence initial={false}>
          {shown.map((i) => (
            <motion.li key={i.id} {...fade} layout="position">
              <DecisionRow issue={i} matter={byId(i.matter)} open={openId === i.id} onToggle={() => setOpenId((v) => (v === i.id ? null : i.id))} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {sorted.length > limit && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 w-full rounded-lg py-2 text-center text-[13px] text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground">
          {all ? 'Show fewer' : `Show ${sorted.length - limit} more`}
        </button>
      )}
    </div>
  );
}

function useReviewEvidence(issueId: string) {
  const { openEvidence } = useEvidence();
  const [busy, setBusy] = React.useState(false);
  const review = async () => {
    setBusy(true);
    try {
      const ev = await pb().collection('evidence').getList(1, 1, { filter: pb().filter('issue = {:i}', { i: issueId }), sort: 'created' });
      if (ev.items[0]) openEvidence(ev.items[0].id);
      else toast('No stored evidence for this issue yet', { description: `Open the ${terms().matter} to see Nyaya Setu’s working.` });
    } finally { setBusy(false); }
  };
  return { review, busy };
}

function DecisionRow({ issue: i, matter, open, onToggle }: { issue: IssueRecord; matter?: MatterRecord; open: boolean; onToggle: () => void }) {
  const { review, busy } = useReviewEvidence(i.id);
  const detailId = `decision-${i.id}`;
  const council = i.council ? COUNCIL_META[i.council.verdict] : null;
  const title = cleanRefs(i.title);
  return (
    <article className={cn('group/row relative transition-colors duration-(--dur-1)', open ? 'bg-accent-soft/40' : 'hover:bg-foreground/[0.02]')}>
      <div className="px-5 py-4">
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={detailId} className="group -m-1 flex items-start gap-2 rounded-md p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
          <ChevronRight aria-hidden className={cn('mt-[3px] size-4 shrink-0 text-muted-foreground/70 transition-transform duration-(--dur-2) ease-(--ease-out)', open && 'rotate-90')} />
          <span className="min-w-0 flex-1">
            {/* One short meta line: severity, matter, clause (the topic is in the detail).
                Its right end leaves room for Review evidence, so the title can use the full width. */}
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pr-[88px] text-[12.5px] text-muted-foreground sm:pr-36">
              <SeverityBadge severity={i.severity} />
              <span className="font-medium text-foreground/80">{matter?.name || terms().Matter}</span>
              {i.section && <span className="font-mono text-[12px]">{i.section}</span>}
            </span>
            <span className={cn('mt-1.5 block text-[15px] font-medium leading-snug text-pretty text-foreground group-hover:underline group-hover:decoration-foreground/25 group-hover:underline-offset-4', !open && 'line-clamp-2')}>{title}</span>
          </span>
        </button>
      </div>
      <Button size="sm" variant="ghost" className={cn('absolute top-2.5 right-2 h-8 gap-1.5 px-3 text-[13px] text-muted-foreground transition-[opacity,background-color,color] hover:text-foreground', !open && REVEAL)} onClick={review} disabled={busy} aria-label={`Review evidence: ${title}`}>
        <FileSearch /><span className="sm:hidden">Review</span><span className="hidden sm:inline">Review evidence</span>
      </Button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={detailId} key="detail" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="space-y-3 px-5 pb-5 pl-11">
              <p className="max-w-[72ch] text-[14px] leading-6 text-foreground/85">{cleanRefs(whyJudgment(i))}</p>
              {i.readings && i.readings.length > 1 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {i.readings.map((r, k) => (
                    <div key={k} className="rounded-lg bg-foreground/[0.03] px-3.5 py-3">
                      <div className="text-[13px] font-semibold">{cleanRefs(r.label)}</div>
                      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{cleanRefs(r.consequence || r.reading)}</p>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {i.topic && <span className="text-[13px] text-muted-foreground">Topic: <span className="text-foreground/85">{TOPIC_LABEL[i.topic] || humanize(i.topic)}</span></span>}
                {i.counterparty && <span className="text-[13px] text-muted-foreground">Counterparty: <span className="text-foreground/85">{i.counterparty}</span></span>}
                {council && i.council && (
                  <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground" title={council.meaning}>
                    <Users className="size-3.5" />Second review: <span className="text-foreground/85">{council.label}</span>
                  </span>
                )}
                <Button size="sm" variant="ghost" className="ml-auto h-8 px-2.5 text-[13px]" asChild>
                  <Link href={`/matters/${i.matter}?tab=issues&issue=${i.id}`}>Open in {terms().matter}<ArrowRight /></Link>
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

/** Approvals beside decisions: proposed plans first, then consequential actions. */
export function ApprovalQueue({ approvals, proposed, byId, userRole, loading }: { approvals: ApprovalRecord[]; proposed: PlanRecord[]; byId: ById; userRole?: string; loading: boolean }) {
  if (loading) return <SkeletonRows n={2} h="h-[104px]" />;
  if (!approvals.length && !proposed.length) return <Quiet>No approvals pending.</Quiet>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border bg-card">
      {/* A proposed plan reads like an approval card: status and time, the objective, the matter. */}
      {proposed.map((p) => (
        <li key={p.id}>
          <MatterItemMenu href={`/matters/${p.matter}?tab=plan`} label="Plan to review" matterId={p.matter} matterName={byId(p.matter)?.name}><Link href={`/matters/${p.matter}?tab=plan`} className="group block px-5 py-4 outline-none transition-colors duration-(--dur-1) hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <span className="flex items-center gap-2 text-[12.5px]">
              <Dot tone="judgment" />
              <span className="font-medium text-judgment">Plan to review</span>
              <span className="ml-auto shrink-0 text-muted-foreground nums">{ago(p.updated)}</span>
            </span>
            <span className="mt-1.5 line-clamp-2 text-[14px] font-medium leading-snug text-pretty text-foreground">{cleanRefs(p.objective)}</span>
            <span className="mt-2 flex min-w-0 items-center gap-2 text-[12.5px] text-muted-foreground">
              <span className="min-w-0 truncate">{byId(p.matter)?.name || terms().Matter}</span>
              <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-medium text-primary group-hover:underline">
                Review plan<ArrowRight className="size-3.5 transition-transform duration-(--dur-1) group-hover:translate-x-0.5" aria-hidden />
              </span>
            </span>
          </Link></MatterItemMenu>
        </li>
      ))}
      {approvals.map((a) => (
        <li key={a.id}>
          <ApprovalSummary approval={{ ...a, title: cleanRefs(a.title) }} matterName={byId(a.matter)?.name} userRole={userRole} href={`/approvals?id=${a.id}`} compact />
        </li>
      ))}
    </ul>
  );
}

export function WorkingList({ matters, steps, plans, now }: { matters: MatterRecord[]; steps: PlanStepRecord[]; plans: PlanRecord[]; now: number }) {
  if (!matters.length) return <Quiet>Nyaya Setu is idle.</Quiet>;
  return (
    <div className="space-y-3">
      {matters.map((m) => {
        const mine = steps.filter((s) => s.matter === m.id);
        const planIds = new Set(mine.map((s) => s.plan));
        const plan = plans.find((p) => p.matter === m.id && (planIds.has(p.id) || p.status === 'compiling'));
        const planSteps = mine.filter((s) => !plan || s.plan === plan.id);
        const done = planSteps.filter((s) => ['completed', 'skipped', 'cancelled'].includes(s.status)).length;
        const running = planSteps.filter((s) => s.status === 'running');
        const cur = running[0];
        const started = pbDate(cur?.started_at);
        const mins = started ? Math.max(0, Math.round((now - started.getTime()) / 60000)) : null;
        const objective = cleanRefs(m.objective || plan?.objective || '');
        return (
          <MatterMenu key={m.id} matter={m} href={`/matters/${m.id}?tab=plan`}><Link href={`/matters/${m.id}?tab=plan`} className="block rounded-xl border bg-card p-5 transition-colors hover:border-foreground/20">
            <div className="flex items-center gap-2">
              <LisaMark state="running" className="size-5" />
              <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{m.name}</span>
              {planSteps.length > 0 && <span className="text-[12px] text-muted-foreground nums">{done} of {planSteps.length} steps</span>}
            </div>
            {m.lisa_state === 'planning' || plan?.status === 'compiling' ? (
              <p className="mt-2 line-clamp-2 text-[13px] text-muted-foreground">{objective ? <>Drafting a plan for “{objective}”</> : 'Drafting a plan'}</p>
            ) : cur ? (
              <div className="mt-2.5">
                <div className="flex items-start gap-2">
                  <StepGlyph status="running" className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium leading-snug">{cleanRefs(cur.title)}</div>
                    <div className="mt-0.5 line-clamp-2 text-[12.5px] text-muted-foreground">{cleanRefs(cur.progress_note || '') || CAPABILITY_LABEL[cur.capability] || humanize(cur.capability)}</div>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <Progress value={cur.progress || 3} className="flex-1" />
                  <span className="shrink-0 text-[12px] text-muted-foreground nums">{cur.progress || 0}%{mins !== null ? ` · ${mins}m` : ''}</span>
                </div>
                {running.length > 1 && <p className="mt-1.5 text-[12px] text-muted-foreground">+{running.length - 1} more step{running.length > 2 ? 's' : ''} in parallel</p>}
              </div>
            ) : (
              <p className="mt-2 line-clamp-2 text-[13px] text-muted-foreground">{cleanRefs(m.lisa_note || '') || 'Preparing the next step.'}</p>
            )}
            {planSteps.length > 0 && (
              <div className="mt-3 flex gap-0.5" aria-hidden>
                {planSteps.map((s) => (
                  <span key={s.id} className={cn('h-1 flex-1 rounded-full',
                    s.status === 'completed' ? 'bg-ok' : s.status === 'running' ? 'bg-run' : s.status.startsWith('waiting') ? 'bg-judgment' : s.status === 'failed' || s.status === 'blocked' ? 'bg-blocked' : 'bg-muted')} />
                ))}
              </div>
            )}
          </Link></MatterMenu>
        );
      })}
    </div>
  );
}

const EVENT_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  'workproduct.created': FileText, 'plan.completed': ListChecks, 'deadlines.updated': CalendarClock,
};

/** Recent completed work: visible but secondary. One compact list, newest first. */
export function CompletedList({ events, byId, loading, now, limit = 5 }: { events: EventRecord[]; byId: ById; loading: boolean; now: number; limit?: number }) {
  if (loading) return <SkeletonRows n={2} h="h-10" />;
  if (!events.length) return <Quiet>Nothing completed in the last 24 hours.</Quiet>;
  return (
    <ul className="divide-y divide-line rounded-xl border bg-card">
      {events.slice(0, limit).map((e) => {
        const Icon = EVENT_ICON[e.type];
        const m = byId(e.matter);
        return (
          <li key={e.id}>
            <MatterItemMenu href={`/matters/${e.matter}?tab=activity`} matterId={e.matter} matterName={m?.name}><Link href={`/matters/${e.matter}?tab=activity`} className="flex items-start gap-2.5 px-5 py-3 transition-colors hover:bg-foreground/[0.02]">
              {Icon ? <Icon className="mt-0.5 size-4 shrink-0 text-ok" /> : <StepGlyph status="completed" className="mt-0.5" />}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[13px] leading-5">{cleanRefs(plainSummary(e).replace(/^Completed:\s*/, ''))}</span>
                {m && <span className="block truncate text-[12px] text-muted-foreground">{m.name}</span>}
              </span>
              <span className="shrink-0 pt-0.5 text-[12px] text-muted-foreground nums">{ago(e.created, now)}</span>
            </Link></MatterItemMenu>
          </li>
        );
      })}
      {events.length > limit && <li className="px-5 py-2.5 text-[12px] text-muted-foreground">and {events.length - limit} more in {terms().matter} activity</li>}
    </ul>
  );
}

export function DeadlineList({ deadlines, byId, loading, now }: { deadlines: DeadlineRecord[]; byId: ById; loading: boolean; now: number }) {
  if (loading) return <SkeletonRows n={2} h="h-12" />;
  if (!deadlines.length) return <Quiet>No deadlines in the next 21 days.</Quiet>;
  return (
    <ul className="divide-y divide-line rounded-xl border bg-card">
      {deadlines.map((d) => {
        const due = pbDate(d.due);
        const days = due ? Math.ceil((due.getTime() - now) / 86400000) : null;
        const urgent = days !== null && days <= 3;
        return (
          <li key={d.id}>
            <MatterItemMenu href={`/matters/${d.matter}?tab=deadlines`} label={cleanRefs(d.title)} matterId={d.matter} matterName={byId(d.matter)?.name}><Link href={`/matters/${d.matter}?tab=deadlines`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-foreground/[0.02]">
              <div className={cn('grid w-11 shrink-0 place-items-center rounded-md border py-1 text-center leading-none', urgent && 'border-judgment/40 bg-judgment-soft')}>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{due?.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</span>
                <span className={cn('mt-0.5 text-[15px] font-semibold nums', !due && 'text-muted-foreground')}>{due ? due.getUTCDate() : '–'}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium">{cleanRefs(d.title)}</div>
                <div className="truncate text-[12px] text-muted-foreground">{byId(d.matter)?.name}{d.due_text ? ` · ${d.due_text}` : ''}</div>
              </div>
              <span className={cn('shrink-0 text-[12px] nums', urgent ? 'font-medium text-judgment' : 'text-muted-foreground')}>
                {days === null ? '' : days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days`}
              </span>
            </Link></MatterItemMenu>
          </li>
        );
      })}
    </ul>
  );
}

export function ChangesList({ reports, issues, byId, loading }: { reports: WorkProductRecord[]; issues: IssueRecord[]; byId: ById; loading: boolean }) {
  if (loading) return <SkeletonRows n={2} h="h-12" />;
  if (!reports.length && !issues.length) return <Quiet>No changes since the last review.</Quiet>;
  return (
    <div className="space-y-3">
      {reports.map((r) => (
        <MatterItemMenu key={r.id} href={`/work/${r.id}`} label={cleanRefs(r.title)} matterId={r.matter} matterName={byId(r.matter)?.name}><Link href={`/work/${r.id}`} className="flex items-start gap-3 rounded-xl border bg-card px-5 py-3.5 transition-colors hover:border-foreground/20">
          <GitCompareArrows className="mt-0.5 size-4 shrink-0 text-run" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-medium">{cleanRefs(r.title)}</div>
            <div className="truncate text-[12px] text-muted-foreground">{byId(r.matter)?.name || terms().Matter} · {ago(r.created)}</div>
          </div>
        </Link></MatterItemMenu>
      ))}
      {issues.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border bg-card">
          {issues.map((i) => {
            // One muted line: what changed if Nyaya Setu noted it, otherwise which matter.
            const note = cleanRefs(i.change_note || '') || byId(i.matter)?.name || '';
            return (
              <li key={i.id}>
                <MatterItemMenu href={`/matters/${i.matter}?tab=issues&issue=${i.id}`} label={cleanRefs(i.title)} matterId={i.matter} matterName={byId(i.matter)?.name}><Link href={`/matters/${i.matter}?tab=issues&issue=${i.id}`} className="flex items-start gap-2.5 px-5 py-3 transition-colors hover:bg-foreground/[0.02]">
                  <Pill tone={i.change === 'new' ? 'run' : 'judgment'} className="mt-px">{i.change === 'new' ? 'New' : 'Changed'}</Pill>
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-[13px] leading-5">{cleanRefs(i.title)}</div>
                    {note && <div className="line-clamp-1 text-[12px] text-muted-foreground">{note}</div>}
                  </div>
                </Link></MatterItemMenu>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Nyaya Setu's state in one line and the one way to start new work. */
export function LisaPanel({ working, onObjective }: { working: number; onObjective: () => void }) {
  return (
    <Section id="today-lisa" title="Nyaya Setu" icon={<LisaMark className="size-3.5" state={working ? 'running' : undefined} />}>
      <div className="rounded-xl border bg-card p-5">
        <p className="flex items-center gap-2 text-[13.5px] font-medium">
          <Dot tone={working ? 'run' : 'muted'} pulse={working > 0} />
          {working ? `Working on ${working} ${working === 1 ? terms().matter : terms().matters}` : 'Ready for an objective'}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button size="sm" variant="outline" className="h-8 px-3 text-[13px]" onClick={onObjective}><Plus />Give Nyaya Setu an objective</Button>
          <Link href="/matters/new" className="text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground">New {terms().matter}</Link>
        </div>
      </div>
    </Section>
  );
}
