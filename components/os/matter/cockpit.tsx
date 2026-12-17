'use client';
// The Matter Cockpit: open the matter, know exactly where it stands.
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, ShieldOff, UserX } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { Dot } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { MatterDataProvider, useMatter, isOpen } from './data';
import { useCockpitNav, TABS, type Tab } from './nav';
import { MatterHeader, LisaStatusBar } from './header';
import { ArchivedBanner } from './archive';
import { ObjectiveComposer } from './objective-composer';
import { Overview } from './overview';
import { PlanTab } from './plan';
import { IssuesTab } from './issues-tab';
import { IssueSheet } from './issue-panel';
import { DocumentsTab } from './documents-tab';
import { WorkTab } from './work-tab';
import { ReviewTab } from './review-tab';
import { LisaTab } from './lisa-tab';
import { GraphTab } from './graph/graph-tab';
import { BrowserWorkspace } from '@/components/os/browser/workspace';
import { useBrowserOn, useWorkflow } from '@/components/os/features';
import { useCountry } from '@/components/os/country';
import { CourtTab } from './court-tab';
import { ActivityTab } from './activity-tab';
import { JourneyTab, NextDateStrip } from '@/components/os/journey/journey-tab';
import { NotesTab } from '@/components/os/notes/notes-tab';
import { Btn, Skel } from './bits';
import { useLiveRecord, useUser } from '@/lib/os/hooks';
import type { FirmRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const TAB_LABEL: Record<Tab, string> = { overview: 'Overview', journey: 'Journey', notes: 'Notes', court: 'Court and tasks', plan: 'Plan', issues: 'Issues', documents: 'Documents', graph: 'Graph', review: 'Review grid', work: 'Work product', lisa: 'Nyaya Setu', browser: 'Browser', activity: 'Activity' };

export function MatterCockpit({ id }: { id: string }) {
  return (
    <MatterDataProvider id={id}>
      <CockpitInner />
    </MatterDataProvider>
  );
}

function CockpitInner() {
  const { matter, matterLoading, matterError } = useMatter();
  const [authed, setAuthed] = React.useState<boolean | null>(null);
  React.useEffect(() => { setAuthed(pb().authStore.isValid); }, []);

  if (authed === false) {
    return (
      <Shell>
        <Denied icon={<UserX className="size-6" />} title={`Sign in to open this ${terms().matter}`} body={`${terms().Matters} are private to their team.`} action={<Link href="/login"><Btn variant="primary">Sign in</Btn></Link>} />
      </Shell>
    );
  }
  if (matterLoading || authed === null) return <Shell><CockpitSkeleton /></Shell>;
  if (!matter || matterError) return <Shell><AccessDenied /></Shell>;
  return <Cockpit />;
}

// The matter workspace stays wider than other pages (dense registers and grids).
const PAGE = 'mx-auto w-full max-w-[1320px] px-5 pt-8 md:px-10 md:pt-12';

function Shell({ children }: { children: React.ReactNode }) {
  return <div className={cn(PAGE, 'pb-24')}>{children}</div>;
}

function CockpitSkeleton() {
  return (
    <div aria-busy="true">
      <Skel className="h-3 w-64" />
      <Skel className="mt-3 h-9 w-96 max-w-full" />
      <div className="mt-4 flex gap-1.5">{['w-12', 'w-24', 'w-28', 'w-32'].map((w) => <Skel key={w} className={cn('h-5 rounded-full', w)} />)}</div>
      <Skel className="mt-6 h-4 w-[520px] max-w-full" />
      <Skel className="mt-8 h-8 w-full" />
      <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skel key={i} className="h-20" />)}</div>
      <div className="mt-10 grid gap-10 lg:grid-cols-2"><Skel className="h-80" /><Skel className="h-80" /></div>
    </div>
  );
}

/** The ethical wall, respectfully: no matter data, only the fact of the boundary. */
function AccessDenied() {
  const { id } = useMatter();
  const [kind, setKind] = React.useState<'wall' | 'team' | 'missing' | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    // The server states which boundary applies (and logs the attempt); nothing about the matter is returned.
    fetch(`/api/os/matters/${id}/audit?format=json`, { headers: { Authorization: `Bearer ${pb().authStore.token}` } })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (r.status === 403 && /wall|screened/i.test(d.error || '')) setKind('wall');
        else if (r.status === 403) setKind('team');
        else setKind('missing');
      })
      .catch(() => !cancelled && setKind('missing'));
    return () => { cancelled = true; };
  }, [id]);
  if (!kind) return <CockpitSkeleton />;
  const copy = {
    wall: { icon: <ShieldOff className="size-6" />, title: `You’re screened from this ${terms().matter}`, body: `An ethical wall separates you from this ${terms().matter}. You can’t see its documents, work product or activity, and Nyaya Setu won’t use it in anything you ask. This check was recorded in the firm audit trail. If you think this is wrong, contact the responsible partner or the conflicts team.` },
    team: { icon: <UserX className="size-6" />, title: `Not on this ${terms().matter} team`, body: `${terms().Matters} are visible only to their team. Ask the responsible partner to add you if you need access.` },
    missing: { icon: <UserX className="size-6" />, title: `${terms().Matter} not found`, body: `This ${terms().matter} doesn’t exist, or you don’t have access to it.` },
  }[kind];
  return <Denied {...copy} action={<Link href="/matters"><Btn><ArrowLeft /> All {terms().matters}</Btn></Link>} />;
}

function Denied({ icon, title, body, action }: { icon: React.ReactNode; title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-2xl border bg-card px-8 py-12 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">{icon}</div>
      <h1 className="mt-4 font-serif text-2xl">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </div>
  );
}

function Cockpit() {
  const { matter, plan, issues, sources, workProducts, steps, loading } = useMatter();
  const nav = useCockpitNav();
  const me = useUser();
  const { record: firm } = useLiveRecord<FirmRecord>('firms', me?.firm);
  // Firm switch (Admin, Model governance): on unless turned off.
  const graphOn = firm?.settings?.model_policy?.knowledge_graph !== false;
  // Nyaya Setu's browser: this site has it and the firm turned it on (off unless turned on).
  const browserOn = useBrowserOn();
  // Court and tasks: with any of the lawyer workflow switches on (Admin, Model governance),
  // and always on the India site, where case numbers and cause-list items live there.
  const wf = useWorkflow();
  const india = useCountry().code === 'IN';
  const courtOn = india || wf.calendar || wf.hearing_capture || wf.closure_workflow || wf.email_triage || wf.daily_brief;
  const tabs = TABS.filter((t) => (t !== 'graph' || graphOn) && (t !== 'browser' || browserOn) && ((t !== 'court' && t !== 'journey') || courtOn));
  const sentinel = React.useRef<HTMLDivElement>(null);
  const bar = React.useRef<HTMLDivElement>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = React.useState(false);

  // "Stuck" just before the bar reaches its sticky offset (0 on desktop, under
  // the phone top bar on small screens), so the glass is in place before any
  // content can pass beneath it.
  React.useEffect(() => {
    const el = sentinel.current;
    const b = bar.current;
    if (!el || !b) return;
    let io: IntersectionObserver | null = null;
    const observe = () => {
      io?.disconnect();
      const edge = Math.round(parseFloat(getComputedStyle(b).top) || 0) + 24;
      io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top <= edge), { rootMargin: `-${edge}px 0px 0px 0px`, threshold: 0 });
      io.observe(el);
    };
    observe();
    const mq = window.matchMedia('(min-width: 768px)');
    mq.addEventListener('change', observe);
    return () => { io?.disconnect(); mq.removeEventListener('change', observe); };
  }, []);
  React.useEffect(() => {
    const el = bar.current;
    if (!el || !root.current) return;
    const ro = new ResizeObserver(() => root.current?.style.setProperty('--cockpit-sticky', `${el.offsetHeight + (parseFloat(getComputedStyle(el).top) || 0) + 12}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  React.useEffect(() => { if (matter) document.title = `${matter.name} · Nyaya Setu`; }, [matter]);

  if (!matter) return null;
  const openIssues = issues.filter(isOpen).length;
  const showComposer = !loading && matter.status !== 'archived' && (!plan || ['completed', 'cancelled', 'failed'].includes(plan.status));
  const count = (n: number) => (n ? <span className="text-[12px] font-normal nums text-muted-foreground/70">{n}</span> : null);
  const badge: Partial<Record<Tab, React.ReactNode>> = {
    plan: plan && ['running', 'compiling'].includes(plan.status) ? <Dot tone="run" pulse /> : plan?.status === 'proposed' ? <Dot tone="judgment" /> : null,
    issues: count(openIssues),
    documents: count(sources.filter((s) => !sources.some((o) => o.supersedes === s.id)).length),
    review: steps.some((s) => s.capability === 'tabular.review' && ['queued', 'running'].includes(s.status)) ? <Dot tone="run" pulse /> : null,
    work: count(workProducts.filter((w) => w.status !== 'superseded').length),
  };

  return (
    <div ref={root} className={PAGE}>
      <ArchivedBanner />
      <MatterHeader />
      {/* Directly above the bar: it tells us when the bar is about to stick. */}
      <div ref={sentinel} className="mt-8 h-px" aria-hidden />

      {/* Transparent over the canvas at rest; liquid glass once it sticks
          (the glass arrives at once and only fades on the way back). */}
      <div ref={bar} className={cn('glass-bleed sticky top-14 z-20 -mx-5 px-5 md:top-0 md:-mx-10 md:px-10',
        'before:transition-[opacity,box-shadow] before:ease-(--ease-out)',
        stuck ? 'glass-bleed-lifted before:duration-0' : 'before:opacity-0 before:duration-(--dur-2)')}>
        {/* Fixed height in both states: the bar never shifts the page as it sticks. */}
        <div className="flex min-h-11 min-w-0 items-center gap-3 py-2">
          {stuck && <span className="hidden max-w-[280px] shrink-0 animate-fade truncate font-serif text-[16px] leading-none tracking-[-0.01em] md:block">{matter.name}</span>}
          {stuck && <span className="hidden h-4 w-px bg-border md:block" aria-hidden />}
          <div className="min-w-0 flex-1"><LisaStatusBar compact={stuck} /></div>
          <NextAction />
        </div>
        <nav aria-label={`${terms().Matter} sections`} role="tablist"
          className={cn('no-scrollbar -mb-px flex gap-1 overflow-x-auto', !stuck && 'shadow-[inset_0_-1px_0_color-mix(in_oklab,var(--foreground)_8%,transparent)]')}>
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={nav.tab === t} onClick={() => nav.setTab(t)}
              className={cn('relative inline-flex min-h-9 shrink-0 items-center gap-1.5 px-3 pt-2 pb-3 text-[13.5px] whitespace-nowrap transition-colors duration-(--dur-1) outline-none first:pl-0.5 focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                'after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:transition-[background-color,transform] after:duration-(--dur-2) after:ease-(--ease-out) first:after:left-0.5',
                nav.tab === t ? 'font-medium text-foreground after:scale-x-100 after:bg-primary' : 'text-muted-foreground after:scale-x-50 after:bg-transparent hover:text-foreground')}>
              {TAB_LABEL[t]}{badge[t]}
            </button>
          ))}
        </nav>
      </div>

      {/* Nyaya Setu: no padding below, so the sticky composer never rides up at the end of the page. */}
      <div key={nav.tab} role="tabpanel" className={cn('animate-rise', nav.tab === 'lisa' ? '-mb-6 pt-8' : 'pt-8 pb-24')}>
        {showComposer && nav.tab === 'overview' && <ObjectiveComposer className="mb-8" variant={plan ? 'inline' : 'full'} />}
        {nav.tab === 'overview' && courtOn && <NextDateStrip className="mb-8" />}
        {nav.tab === 'overview' && <Overview />}
        {nav.tab === 'journey' && <JourneyTab />}
        {nav.tab === 'notes' && <NotesTab />}
        {nav.tab === 'court' && <CourtTab />}
        {nav.tab === 'plan' && <PlanTab />}
        {nav.tab === 'issues' && <IssuesTab />}
        {nav.tab === 'documents' && <DocumentsTab />}
        {nav.tab === 'browser' && matter && (browserOn ? <BrowserWorkspace matter={matter.id} /> : <p className="text-sm text-muted-foreground">Nyaya Setu's browser is turned off for this firm. An admin can turn it on in Admin, Model governance.</p>)}
        {nav.tab === 'graph' && (graphOn ? <GraphTab /> : <p className="text-sm text-muted-foreground">The knowledge graph is turned off for this firm. An admin can turn it on in Admin, Model governance.</p>)}
        {nav.tab === 'review' && <ReviewTab />}
        {nav.tab === 'work' && <WorkTab />}
        {nav.tab === 'lisa' && <LisaTab />}
        {nav.tab === 'activity' && <ActivityTab />}
      </div>
      <IssueSheet />
    </div>
  );
}

/** The one next step for this matter, visible from every tab. Navigation only:
 *  a proposed plan first, then open judgments, then held approvals. */
function NextAction() {
  const { plan, issues, approvals } = useMatter();
  const nav = useCockpitNav();
  const judgments = issues.filter((i) => i.status === 'needs_judgment').length;
  const held = approvals.filter((a) => a.status === 'pending').length;
  const cls = 'h-7 px-2.5 max-sm:h-9';
  if (plan?.status === 'proposed' && nav.tab !== 'plan') {
    return <Btn variant="primary" className={cls} onClick={() => nav.setTab('plan')}>Review plan <ArrowRight /></Btn>;
  }
  if (judgments && !(nav.tab === 'issues' && nav.params.get('view') === 'judgment')) {
    return <Btn variant="primary" className={cls} onClick={() => nav.setTab('issues', { view: 'judgment' })}>{judgments === 1 ? 'Resolve 1 judgment' : `Resolve ${judgments} judgments`} <ArrowRight /></Btn>;
  }
  if (held) {
    return <Link href="/approvals" className="shrink-0"><Btn variant="primary" className={cls} tabIndex={-1}>{held === 1 ? 'Review 1 approval' : `Review ${held} approvals`} <ArrowRight /></Btn></Link>;
  }
  return null;
}
