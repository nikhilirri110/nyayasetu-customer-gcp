'use client';
// Overview: answers the six questions (plan §6.3): what are we trying to do,
// where does it stand, what changed, what is Nyaya Setu doing, what needs a lawyer,
// and what evidence supports the work.
import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarClock, FileDiff, Lock, Scale } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { useLiveList, useNow } from '@/lib/os/hooks';
import { cleanRefs, dedash, relTime, shortDate } from '@/lib/os/format';
import { useEvidence } from '@/components/os/evidence-drawer';
import { Panel, Pill, SectionTitle, SeverityBadge, Stat } from '@/components/os/ui';
import type { EventRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { useMatter, primaryEvidence, isOpen } from './data';
import { useCockpitNav } from './nav';
import { PlanCompact } from './plan';
import { Btn, ChangeBadge, NONE, Skel, daysUntil, humanPolicy, splitWhy } from './bits';
import { EventRow } from './activity-tab';
import { LisaMarkdown } from '@/components/os/lisa-markdown';
import { ClientContactCard } from '@/components/os/listening/client-call';
import { terms } from '@/lib/os/country';

const SEV = { high: 0, medium: 1, low: 2 } as const;
// flex-col keeps every cell top-aligned (a button centres its content otherwise).
const STAT = 'flex min-w-0 flex-col rounded-lg px-4 py-3.5 text-left outline-none transition-colors duration-(--dur-1) hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring/40';
/** Zero is a quiet number, not a headline. */
const quiet = (v: React.ReactNode) => <span className="text-muted-foreground/50">{v}</span>;
const num = (n: number) => (n ? n : quiet(0));

export function Overview() {
  const { matter, plan, issues, approvals, deadlines, sources, loading, issueRef } = useMatter();
  const nav = useCockpitNav();
  const now = useNow(60_000);
  if (!matter) return null;
  const h = matter.health || ({} as any);
  const open = issues.filter(isOpen).length;
  const high = issues.filter((i) => i.severity === 'high' && isOpen(i)).length;
  const judgments = issues.filter((i) => i.status === 'needs_judgment');
  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const reviewable = sources.filter((s) => s.kind !== 'playbook');
  const total = h.sources_total || reviewable.length;
  const reviewed = h.sources_reviewed ?? reviewable.filter((s) => s.status === 'reviewed').length;
  const pctScope = total ? Math.round((reviewed / total) * 100) : 0;
  const upcoming = deadlines.filter((d) => d.status === 'open').sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  const next = upcoming.find((d) => (daysUntil(d.due, now) ?? 0) >= 0) || upcoming[0];
  const nextDays = next ? daysUntil(next.due, now) : null;

  return (
    <div className="space-y-10">
      <Panel className="grid grid-cols-2 gap-1 p-1.5 sm:grid-cols-3 lg:grid-cols-5">
        {loading ? Array.from({ length: 5 }).map((_, i) => <div key={i} className="space-y-2 px-4 py-3.5"><Skel className="h-3 w-24" /><Skel className="h-7 w-12" /></div>) : <>
          <button className={STAT} onClick={() => nav.setTab('issues')}><Stat label="High priority" value={num(high)} tone={high ? 'blocked' : undefined} hint={open ? `${open} open` : undefined} /></button>
          <button className={STAT} onClick={() => nav.setTab('issues', { view: 'judgment' })}><Stat label="Needs your judgment" value={num(judgments.length)} tone={judgments.length ? 'judgment' : undefined} /></button>
          <Link href="/approvals" className={STAT}><Stat label="Approvals" value={num(pendingApprovals.length)} tone={pendingApprovals.length ? 'judgment' : undefined} hint={pendingApprovals.length ? 'Held for you' : undefined} /></Link>
          <button className={STAT} onClick={() => nav.setTab('documents')}><Stat label="Scope reviewed" value={total ? `${pctScope}%` : quiet(NONE)} tone={total ? (pctScope >= 100 ? 'ok' : 'run') : undefined} hint={total ? `${reviewed} of ${total} documents` : undefined} /></button>
          <div className={cn(STAT, 'hover:bg-transparent')}><Stat label="Next deadline" value={next ? <span className="text-lg">{shortDate(next.due).replace(/, \d{4}$/, '')}</span> : quiet(NONE)} tone={nextDays !== null && nextDays <= 7 ? 'judgment' : undefined}
            hint={next ? `${dedash(next.title)}${nextDays !== null ? ` · ${nextDays >= 0 ? `in ${nextDays}d` : `${-nextDays}d ago`}` : ''}` : undefined} /></div>
        </>}
      </Panel>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-10">
          <MatterBrief />
          {/* Without a plan, the objective composer above already asks for one. */}
          {(loading || plan) && (
            <section>
              <SectionTitle>Nyaya Setu’s plan</SectionTitle>
              <Panel className="overflow-hidden"><PlanCompact /></Panel>
            </section>
          )}
          <WhatChanged />
          <RecentActivity />
        </div>
        <div className="min-w-0 space-y-10">
          <JudgmentCards />
          {pendingApprovals.length > 0 && (
            <section>
              <SectionTitle action={<Link href="/approvals" className="text-xs text-primary hover:underline">All approvals</Link>}>Approvals waiting</SectionTitle>
              <ul className="space-y-3">
                {pendingApprovals.map((a) => (
                  <li key={a.id}>
                    <Link href={`/approvals?id=${a.id}`} className="block rounded-xl border bg-card p-5 transition-colors duration-(--dur-1) hover:border-foreground/20">
                      <div className="flex items-center gap-2.5">
                        <Lock className="size-4 shrink-0 text-judgment" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{dedash(a.title)}</span>
                        {a.required_role === 'partner' && <Pill tone="judgment">Partner approval</Pill>}
                      </div>
                      <p className="mt-2 line-clamp-2 text-[13.5px] leading-relaxed text-foreground/80">{humanPolicy(cleanRefs(a.reason || a.summary, (id) => issueRef.get(id)))}</p>
                      <p className="mt-2.5 text-xs text-muted-foreground nums">Basis: {a.basis_count} sources · {a.unresolved_count ? `${a.unresolved_count} unresolved ${a.unresolved_count === 1 ? 'issue' : 'issues'}` : 'No unresolved issues'} · {relTime(a.created, now)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {upcoming.length ? (
            <section>
              <SectionTitle>Coming up</SectionTitle>
              <ul className="divide-y rounded-xl border bg-card">
                {upcoming.slice(0, 5).map((d) => {
                  const dd = daysUntil(d.due, now);
                  return (
                    <li key={d.id} className="flex items-center gap-3 px-5 py-3.5">
                      <CalendarClock className={cn('size-4 shrink-0', dd !== null && dd <= 7 ? 'text-judgment' : 'text-muted-foreground')} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px]">{dedash(d.title)}</span>
                        <span className="text-xs text-muted-foreground">{dedash(d.due_text) || shortDate(d.due)}{d.kind && <> · {d.kind.replace(/_/g, ' ')}</>}</span>
                      </span>
                      <span className="shrink-0 text-xs nums text-muted-foreground">{dd === null ? '' : dd >= 0 ? `${dd}d` : 'past'}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground/80"><CalendarClock className="size-4" aria-hidden /> No upcoming deadlines</p>
          )}
          <ClientContactCard matter={matter} />
        </div>
      </div>
    </div>
  );
}

function MatterBrief() {
  const { workProducts } = useMatter();
  const [open, setOpen] = React.useState(false);
  const brief = workProducts.find((w) => w.status !== 'superseded' && (w.data as any)?.brief);
  if (!brief) return null;
  return (
    <section>
      <SectionTitle action={<Link href={`/work/${brief.id}`} className="text-xs text-primary hover:underline">Open</Link>}>{terms().Matter} brief</SectionTitle>
      <Panel className="relative overflow-hidden px-6 pt-5 pb-4">
        <div className={cn('text-[14px] leading-relaxed [&_h2]:mt-4 [&_h2]:mb-1 [&_h2]:text-[12px] [&_h2]:font-semibold [&_h2]:uppercase [&_h2]:tracking-[0.06em] [&_h2]:text-muted-foreground [&_h2:first-child]:mt-0', !open && 'max-h-64 overflow-hidden')}>
          <LisaMarkdown content={brief.content || ''} passages={[]} />
        </div>
        {!open && <div className="pointer-events-none absolute inset-x-0 bottom-10 h-16 bg-gradient-to-t from-card to-transparent" />}
        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>Nyaya Setu · {relTime(brief.created)} · from {(brief.data as any)?.documents ?? 0} documents</span>
          <button onClick={() => setOpen(!open)} className="text-primary hover:underline">{open ? 'Show less' : 'Read full brief'}</button>
        </div>
      </Panel>
    </section>
  );
}

function JudgmentCards() {
  const { issues, evidenceByIssue, sourceById, issueRef } = useMatter();
  const nav = useCockpitNav();
  const { openEvidence } = useEvidence();
  const list = issues.filter((i) => i.status === 'needs_judgment').sort((a, b) => SEV[a.severity] - SEV[b.severity] || (b.readings?.length || 0) - (a.readings?.length || 0));
  return (
    <section>
      <SectionTitle action={list.length > 4 ? <button onClick={() => nav.setTab('issues', { view: 'judgment' })} className="text-xs text-primary hover:underline">All {list.length}</button> : undefined}>
        Needs your judgment
      </SectionTitle>
      {!list.length ? (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground/80"><Scale className="size-4" aria-hidden /> Nothing waiting on a lawyer</p>
      ) : (
        <ul className="space-y-3">
          {list.slice(0, 4).map((i) => {
            const ev = primaryEvidence(evidenceByIssue.get(i.id));
            const { why } = splitWhy(i.action_required);
            const reason = why || (i.council && (i.council as any).agree === false ? 'The two reviewers disagree on this point.' : '') || i.deviation;
            const readings = i.readings?.length || 0;
            return (
              <li key={i.id} className="rounded-xl border bg-card p-5 transition-colors duration-(--dur-1) hover:border-foreground/15">
                <div className="flex items-start gap-3">
                  <Scale className="mt-0.5 size-4 shrink-0 text-judgment" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <button onClick={() => nav.openIssue(i.id)} className="text-left text-[14.5px] font-medium leading-snug text-balance hover:underline underline-offset-2">{i.title}</button>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="max-w-full truncate">{i.counterparty || sourceById.get(i.source)?.title}</span>
                      {i.section && <span className="font-mono text-primary">{i.section}</span>}
                      <SeverityBadge severity={i.severity} />
                    </p>
                    {reason && <p className="mt-3 line-clamp-2 text-[13.5px] leading-relaxed text-foreground/80">{cleanRefs(reason, (id) => issueRef.get(id))}</p>}
                    <div className="mt-4 flex flex-wrap items-center gap-1">
                      <Btn variant="primary" className="mr-1 px-3" onClick={() => nav.openIssue(i.id)}>Resolve</Btn>
                      {ev && <Btn variant="ghost" className="px-2.5 text-muted-foreground hover:text-foreground" onClick={() => openEvidence(ev.id)}>Evidence</Btn>}
                      {readings > 1 && <Btn variant="ghost" className="px-2.5 text-muted-foreground hover:text-foreground" onClick={() => nav.openIssue(i.id)}>Compare {readings} readings</Btn>}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function WhatChanged() {
  const { issues, workProducts, issueRef } = useMatter();
  const nav = useCockpitNav();
  const changed = issues.filter((i) => i.change === 'new' || i.change === 'changed');
  const report = workProducts.find((w) => w.kind === 'change_report');
  // Nothing new: the section steps aside (the page has plenty else to say).
  if (!report && !changed.length) return null;
  return (
    <section className="min-w-0">
      <SectionTitle action={changed.length ? <button onClick={() => nav.setTab('issues', { view: 'changed' })} className="text-xs text-primary hover:underline">Show in register</button> : undefined}>What changed</SectionTitle>
      <Panel className="overflow-hidden">
        {report && (
          <Link href={`/work/${report.id}`} className={cn('row-hover flex items-center gap-3 px-5 py-3.5', changed.length > 0 && 'border-b')}>
            <FileDiff className="size-4 shrink-0 text-run" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{report.title}</span>
              <span className="text-xs text-muted-foreground">Change report · {relTime(report.created)}</span>
            </span>
            <ArrowRight className="size-4 text-muted-foreground" />
          </Link>
        )}
        {changed.length > 0 && (
          <ul className="divide-y">
            {changed.slice(0, 6).map((i) => (
              <li key={i.id}>
                <button onClick={() => nav.openIssue(i.id)} className="row-hover flex w-full items-start gap-3 px-5 py-3.5 text-left">
                  <span className="mt-0.5 font-mono text-xs text-muted-foreground">{issueRef.get(i.id)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{i.title}</span>
                    {i.change_note && <span className="line-clamp-1 text-xs text-muted-foreground">{cleanRefs(i.change_note, (id) => issueRef.get(id))}</span>}
                  </span>
                  <ChangeBadge change={i.change} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </section>
  );
}

// "Exported X as PPTX", "... as DOCX", ... by the same person in a row read as one line.
const EXPORT_RE = /^(.+?)\s+as\s+(pptx|docx|pdf|md|csv|xlsx|json|html|txt|eml|zip)\.?$/i;
function collapseExports(items: EventRecord[]): EventRecord[] {
  const out: { e: EventRecord; base?: string; formats: string[] }[] = [];
  for (const e of items) {
    const m = EXPORT_RE.exec((e.summary || '').trim());
    const prev = out[out.length - 1];
    if (m && prev?.base === m[1] && prev.e.type === e.type && prev.e.actor_label === e.actor_label && prev.e.actor_type === e.actor_type) {
      const fmt = m[2].toUpperCase();
      if (!prev.formats.includes(fmt)) prev.formats.push(fmt);
      continue;
    }
    out.push({ e, base: m?.[1], formats: m ? [m[2].toUpperCase()] : [] });
  }
  return out.map((g) => (g.base && g.formats.length > 1 ? { ...g.e, summary: `${g.base} as ${g.formats.join(', ')}` } : g.e));
}

function RecentActivity() {
  const { id } = useMatter();
  const nav = useCockpitNav();
  const f = React.useMemo(() => pb().filter('matter = {:m}', { m: id }), [id]);
  const { items, loading } = useLiveList<EventRecord>('events', { filter: f, sort: '-created', limit: 40 });
  const rows = React.useMemo(() => collapseExports(items).slice(0, 5), [items]);
  return (
    <section className="min-w-0">
      <SectionTitle action={<button onClick={() => nav.setTab('activity')} className="text-xs text-primary hover:underline">Audit trail</button>}>Recent activity</SectionTitle>
      {loading ? <Panel className="space-y-3 p-5">{[0, 1, 2, 3].map((i) => <Skel key={i} className="h-4" />)}</Panel>
        : rows.length ? <Panel className="overflow-hidden"><ul className="divide-y">{rows.map((e) => <EventRow key={e.id} e={e} compact />)}</ul></Panel>
        : <p className="text-[13px] text-muted-foreground/80">No activity yet</p>}
    </section>
  );
}
