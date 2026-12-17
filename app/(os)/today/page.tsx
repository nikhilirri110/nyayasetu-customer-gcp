'use client';
// Today: the lawyer's operational dashboard (plan §6.2).
// First answer "what needs my judgment, and what can I approve?", then show
// what Nyaya Setu is doing, what it finished, what is due and what changed.
import * as React from 'react';
import Link from 'next/link';
import { Scale, Stamp, CircleDot, CheckCheck, CalendarClock, GitCompareArrows } from 'lucide-react';
import { useLiveList, useUser, useNow } from '@/lib/os/hooks';
import type { DeadlineRecord, EventRecord, IssueRecord, PlanRecord, PlanStepRecord, WorkProductRecord } from '@/lib/os/types';
import { useShellData } from '@/components/os/shell/shell-data';
import { useLisaCommand } from '@/components/os/shell/command';
import { Section, DecisionQueue, ApprovalQueue, WorkingList, CompletedList, DeadlineList, ChangesList, LisaPanel } from '@/components/os/today/sections';
import { cn } from '@/lib/utils';
import { AtAGlance, BriefCard, TasksSection } from '@/components/os/today/workflow';
import { CourtCard } from '@/components/os/today/court-card';
import { useCountry } from '@/components/os/country';
import { ListenButton } from '@/components/os/listening/listen-button';
import { ReadyRecordings, RecordingsLink } from '@/components/os/listening/recordings-view';
import { useWorkflow } from '@/components/os/features';
import { HearingsCard } from '@/components/os/hearing/hearings-card';
import { ConfirmCard } from '@/components/os/causelist/confirm-view';
import { IdentityCard } from '@/components/os/identity/identity-prompt';
import { terms } from '@/lib/os/country';

const pbTime = (d: Date) => d.toISOString().replace('T', ' ');

const DONE_TYPES = ['step.completed', 'plan.completed', 'workproduct.created', 'review.completed', 'deadlines.updated', 'action.external_email_sent', 'action.external_email_not_delivered'];

type View = 'all' | 'decisions' | 'approvals' | 'progress' | 'due';

export default function TodayPage() {
  const user = useUser();
  const now = useNow(30_000);
  const { matters, mattersLoading, pending, pendingLoading, matterById, archivedIds } = useShellData();
  // Archived matters stay out of Today (the limited lists are also filtered at the source).
  const keep = <T extends { matter?: string }>(q: { items: T[]; loading: boolean }) => ({ ...q, items: q.items.filter((x) => !x.matter || !archivedIds.has(x.matter)) });
  const { open } = useLisaCommand();
  const [view, setView] = React.useState<View>('all');
  // India site: the advocate's day starts with the court (cause lists).
  const india = useCountry().code === 'IN';
  const wf = useWorkflow();

  // Stable time windows (computed once per mount so live filters don't churn).
  const [win] = React.useState(() => {
    const t = Date.now();
    return { since: pbTime(new Date(t - 86400000)), now: pbTime(new Date(t - 86400000 / 2)), until: pbTime(new Date(t + 21 * 86400000)) };
  });

  const judgments = keep(useLiveList<IssueRecord>('issues', { filter: 'status = "needs_judgment"', sort: '-updated' }));
  const plans = keep(useLiveList<PlanRecord>('plans', { filter: 'status = "compiling" || status = "proposed" || status = "approved" || status = "running" || status = "paused"', sort: '-updated' }));
  const steps = keep(useLiveList<PlanStepRecord>('plan_steps', { filter: 'plan.status = "running" || plan.status = "approved" || plan.status = "paused"', sort: 'seq' }));
  const events = keep(useLiveList<EventRecord>('events', {
    // Nyaya Setu's own work only: a date a person added is theirs, not something Nyaya Setu finished.
    filter: `(${DONE_TYPES.map((t) => `type = "${t}"`).join(' || ')}) && actor_type != "user" && created >= "${win.since}"`, sort: '-created', limit: 80,
  }));
  const deadlines = keep(useLiveList<DeadlineRecord>('deadlines', { filter: `status = "open" && due >= "${win.now}" && due <= "${win.until}"`, sort: 'due' }));
  const reports = keep(useLiveList<WorkProductRecord>('work_products', { filter: 'kind = "change_report" && status != "superseded" && matter.status != "archived"', sort: '-created', limit: 3 }));
  const changed = keep(useLiveList<IssueRecord>('issues', { filter: '(change = "new" || change = "changed") && status != "superseded" && matter.status != "archived"', sort: '-updated', limit: 6 }));

  const proposed = plans.items.filter((p) => p.status === 'proposed');
  const working = matters.filter((m) => m.lisa_state === 'running' || m.lisa_state === 'planning');

  const attention = React.useMemo(() => {
    const s = new Set<string>();
    judgments.items.forEach((i) => s.add(i.matter));
    pending.forEach((a) => s.add(a.matter));
    proposed.forEach((p) => s.add(p.matter));
    matters.forEach((m) => m.lisa_state === 'blocked' && s.add(m.id));
    return s.size;
  }, [judgments.items, pending, proposed, matters]);

  const d = new Date(now);
  const h = d.getHours();
  const greet = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const first = user?.name?.split(' ')[0] || '';
  const approvalsCount = pending.length + proposed.length;
  const changes = reports.items.length + changed.items.length;
  const statusLoading = mattersLoading || pendingLoading || judgments.loading || plans.loading;
  const workingNote = working.length ? ` Nyaya Setu is working on ${working.length} ${working.length === 1 ? terms().matter : terms().matters}.` : '';
  const status = attention === 0
    ? <>Nothing needs you right now.{workingNote}</>
    : <><span className="font-medium text-foreground nums">{attention} {attention === 1 ? terms().matter : terms().matters}</span> {attention === 1 ? 'needs' : 'need'} your attention.{workingNote}</>;

  const filters: { key: View; label: string; count?: number; tone?: string; loading?: boolean }[] = [
    { key: 'all', label: 'Everything' },
    { key: 'decisions', label: 'Decisions', count: judgments.items.length, tone: 'text-judgment', loading: judgments.loading },
    { key: 'approvals', label: 'Approvals', count: approvalsCount, tone: 'text-judgment', loading: pendingLoading || plans.loading },
    { key: 'progress', label: 'In progress', count: working.length, tone: 'text-run', loading: mattersLoading },
    { key: 'due', label: 'Due in 21 days', count: deadlines.items.length, loading: deadlines.loading },
  ];
  // A filter with nothing behind it is hidden (unless it is the one selected); Everything stays.
  const shownFilters = filters.filter((f) => f.key === 'all' || f.key === view || (!f.loading && (f.count || 0) > 0));
  // Completed work is secondary: with nothing to show, the section steps aside.
  const showCompleted = events.loading || events.items.length > 0;

  const decisions = (
    <Section id="today-decisions" title="Decisions for you" count={judgments.items.length} icon={<Scale className="size-3.5 text-judgment" />}>
      <DecisionQueue issues={judgments.items} byId={matterById} loading={judgments.loading} limit={view === 'decisions' ? 50 : 6} />
    </Section>
  );
  const approvals = (
    <Section id="today-approvals" title="Ready for approval" count={approvalsCount} icon={<Stamp className="size-3.5 text-judgment" />}>
      <ApprovalQueue approvals={pending} proposed={proposed} byId={matterById} userRole={user?.role} loading={pendingLoading || plans.loading} />
    </Section>
  );
  const completed = (
    <Section id="today-completed" title="Completed by Nyaya Setu, last 24 hours" count={events.items.length} icon={<CheckCheck className="size-3.5 text-ok" />}>
      <CompletedList events={events.items} byId={matterById} loading={events.loading} now={now} />
    </Section>
  );
  const progress = (
    <Section id="today-progress" title="Nyaya Setu is working" count={working.length} icon={<CircleDot className="size-3.5 text-run" />}>
      <WorkingList matters={working} steps={steps.items} plans={plans.items} now={now} />
    </Section>
  );
  const due = (
    <Section id="today-due" title="Coming up" count={deadlines.items.length} icon={<CalendarClock className="size-3.5" />}>
      <DeadlineList deadlines={deadlines.items} byId={matterById} loading={deadlines.loading} now={now} />
    </Section>
  );
  const whatChanged = (
    <Section id="today-changes" title="What changed" count={changes} icon={<GitCompareArrows className="size-3.5" />}>
      <ChangesList reports={reports.items} issues={changed.items} byId={matterById} loading={reports.loading || changed.loading} />
    </Section>
  );

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      {/* A morning brief: the greeting, then one quiet line that says what is true. */}
      <header>
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-serif text-[28px] leading-[1.15] tracking-[-0.015em] text-balance sm:text-[32px]">{greet}{first ? `, ${first}` : ''}.</h1>
          <div className="mt-1 flex shrink-0 items-center gap-1">
            <RecordingsLink />
            <ListenButton />
          </div>
        </div>
        <p className="mt-2 text-[14px] leading-6 text-pretty text-muted-foreground">
          {d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          <span aria-hidden className="mx-2 text-muted-foreground/45">·</span>
          {statusLoading
            ? <span aria-hidden className="inline-block h-3.5 w-56 max-w-[45%] translate-y-[3px] animate-pulse rounded bg-muted" />
            : status}
        </p>
      </header>

      {/* Counts filter the actual records below. On phones the row scrolls edge to edge. */}
      <div role="toolbar" aria-label="Filter Today" className="no-scrollbar -mx-5 mt-6 flex gap-1.5 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
        {shownFilters.map((f) => {
          const on = view === f.key;
          return (
            <button key={f.key} type="button" aria-pressed={on} onClick={() => setView(f.key)}
              className={cn('inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[13.5px] transition-colors duration-(--dur-1)',
                f.key !== 'all' && 'animate-fade',
                on ? 'border-primary/35 bg-accent-soft font-medium text-foreground' : 'border-line bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground')}>
              {f.label}
              {f.count !== undefined && (f.loading
                ? <span className="h-3.5 w-4 animate-pulse rounded bg-muted" />
                : <span className={cn('font-semibold nums', f.count > 0 ? f.tone || 'text-foreground' : 'text-muted-foreground/50')}>{f.count}</span>)}
            </button>
          );
        })}
      </div>

      {view === 'all' && (
        <>
          {(india || wf.hearing_capture) && <div className="mt-8 empty:hidden"><HearingsCard now={now} /></div>}
          {india && <div className="mt-8 empty:hidden"><ConfirmCard /></div>}
          {india && <div className="mt-8"><CourtCard now={now} /></div>}
          {india && <div className="mt-8 empty:hidden"><IdentityCard /></div>}
          <AtAGlance now={now} />
          <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-10"><ReadyRecordings />{decisions}</div>
            <div className="min-w-0 space-y-10">
              <BriefCard now={now} />
              {approvals}
              {showCompleted && completed}
            </div>
          </div>
          {/* Second tier, same proportions as the first: what moved on the left, what is next on the right. */}
          <div className="mt-12 grid gap-10 border-t border-line pt-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-10">
              {working.length > 0 && progress}
              <TasksSection now={now} />
              {whatChanged}
            </div>
            <div className="min-w-0 space-y-10">
              {due}
              <LisaPanel working={working.length} onObjective={() => open()} />
            </div>
          </div>
        </>
      )}
      {view === 'decisions' && <div className="mt-8">{decisions}</div>}
      {view === 'approvals' && <div className="mt-8 max-w-[860px]">{approvals}</div>}
      {view === 'progress' && (
        <div className="mt-8 max-w-[860px]">
          {progress}
          {!working.length && <p className="mt-2 text-[13px] text-muted-foreground"><button type="button" onClick={() => open()} className="font-medium text-primary hover:underline">Give Nyaya Setu an objective</button> or <Link href="/matters/new" className="font-medium text-primary hover:underline">open a new {terms().matter}</Link>.</p>}
        </div>
      )}
      {view === 'due' && <div className="mt-8 max-w-[860px]">{due}</div>}
    </div>
  );
}
