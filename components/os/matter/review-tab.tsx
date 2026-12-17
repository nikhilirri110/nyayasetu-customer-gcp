'use client';
// Review grid: tabular review: the same lawyer questions asked of every
// document, each answer tied to a verified quote that opens in the drawer.
import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, Download, FileText, Gauge, Plus, ShieldCheck, Table2 } from 'lucide-react';
import { EmptyState, Progress, SectionTitle } from '@/components/os/ui';
import { relTime } from '@/lib/os/format';
import { useNow } from '@/lib/os/hooks';
import type { PlanStepRecord, WorkProductRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { useCockpitNav } from './nav';
import { Btn, Skel } from './bits';
import { GridComposer } from './review/composer';
import { FilterChips, ReviewGrid, type Filters, type PendingDoc } from './review/grid';
import { TEMPLATES, downloadText, gridCsv, gridData } from './review/model';

type GridStatus = 'starting' | 'running' | 'complete' | 'failed';
interface GridEntry {
  key: string;                         // work product id, or `plan:<id>` before it exists
  wp: WorkProductRecord | null;
  step: PlanStepRecord | null;
  title: string;
  status: GridStatus;
  progress: number;
  created: string;
}

function statusOf(step: PlanStepRecord | null, wp: WorkProductRecord | null): GridStatus {
  if (!step) return wp ? 'complete' : 'starting';
  if (step.status === 'completed') return 'complete';
  if (step.status === 'failed' || step.status === 'cancelled' || step.status === 'skipped') return 'failed';
  return wp ? 'running' : 'starting';
}

export function ReviewTab() {
  const { id, workProducts, steps, sources, loading } = useMatter();
  const nav = useCockpitNav();
  const now = useNow(30_000);
  const [composer, setComposer] = React.useState<{ open: boolean; template?: string | null }>({ open: false });
  const [awaitPlan, setAwaitPlan] = React.useState<string | null>(null);
  const [filters, setFilters] = React.useState<Filters>({});

  const entries = React.useMemo<GridEntry[]>(() => {
    const gridSteps = steps.filter((s) => s.capability === 'tabular.review');
    const wps = workProducts.filter((w) => w.kind === 'tabular_review');
    const out: GridEntry[] = wps.map((wp) => {
      const step = gridSteps.find((s) => s.id === wp.step) || gridSteps.find((s) => s.plan === wp.plan) || null;
      const st = statusOf(step, wp);
      return { key: wp.id, wp, step, title: wp.title, status: st, progress: st === 'complete' ? 100 : step?.progress || 0, created: wp.created };
    });
    for (const s of gridSteps) {
      if (wps.some((w) => w.step === s.id || w.plan === s.plan)) continue;
      const st = statusOf(s, null);
      out.push({ key: `plan:${s.plan}`, wp: null, step: s, title: String((s.params as any)?.title || s.title.replace(/^Fill the grid:\s*/, '')), status: st, progress: s.progress || 0, created: s.created });
    }
    return out.sort((a, b) => (a.created < b.created ? 1 : -1));
  }, [steps, workProducts]);

  const param = nav.params.get('grid');
  const selected = entries.find((e) => e.key === param)
    || (awaitPlan ? entries.find((e) => e.key === `plan:${awaitPlan}` || e.wp?.plan === awaitPlan) : undefined)
    || entries[0] || null;

  // Once the grid Nyaya Setu just started gets its work product, pin the URL to it.
  React.useEffect(() => {
    if (!awaitPlan) return;
    const e = entries.find((x) => x.wp?.plan === awaitPlan);
    if (e) { setAwaitPlan(null); nav.go({ grid: e.key }, false); }
  }, [awaitPlan, entries, nav]);
  React.useEffect(() => { setFilters({}); }, [selected?.key]);

  const select = (key: string) => { setAwaitPlan(null); nav.go({ grid: key }, false); };
  const openComposer = (template?: string) => setComposer({ open: true, template: template ?? null });

  const composerEl = (
    <GridComposer matterId={id} open={composer.open} template={composer.template}
      onOpenChange={(open) => setComposer((c) => ({ ...c, open }))}
      onStarted={(planId) => { setAwaitPlan(planId); nav.go({ grid: null }, false); }} />
  );

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="flex gap-2">{[0, 1, 2].map((i) => <Skel key={i} className="h-[74px] w-64" />)}</div>
        <Skel className="h-8 w-80" />
        <Skel className="h-[420px] w-full" />
      </div>
    );
  }

  if (!entries.length) {
    return (
      <>
        <EmptyState icon={<Table2 className="size-6" />} title="Ask every document the same questions"
          body="Documents down the side, your questions across the top. Every answer is tied to a quote you can open and check."
          action={<Btn variant="primary" onClick={() => openComposer()}><Plus /> New review grid</Btn>} />
        <div className="mx-auto mt-4 grid max-w-3xl gap-3 sm:grid-cols-3">
          {TEMPLATES.map((t) => (
            <button key={t.id} type="button" onClick={() => openComposer(t.id)} className="rounded-xl border bg-card px-5 py-4 text-left transition-colors duration-(--dur-1) hover:border-primary/40">
              <span className="text-[13.5px] font-medium">{t.name}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{t.columns.length} questions · {t.blurb}</span>
            </button>
          ))}
        </div>
        {composerEl}
      </>
    );
  }

  const newGrid = <Btn variant="primary" onClick={() => openComposer()}><Plus /> New grid</Btn>;
  return (
    <div className="space-y-8">
      {/* One grid needs no switcher: its title below says it all. */}
      {entries.length > 1 && (
        <section>
          <SectionTitle action={newGrid}>Review grids · {entries.length}</SectionTitle>
          <div role="tablist" aria-label="Review grids" className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {entries.map((e) => <GridCard key={e.key} e={e} active={selected?.key === e.key} onClick={() => select(e.key)} now={now} />)}
          </div>
        </section>
      )}

      {selected && <GridView entry={selected} filters={filters} setFilters={setFilters} allSources={sources} extra={entries.length > 1 ? undefined : newGrid} />}
      {composerEl}
    </div>
  );
}

function GridCard({ e, active, onClick, now }: { e: GridEntry; active: boolean; onClick: () => void; now: number }) {
  const d = gridData(e.wp);
  const cols = d.columns.length || ((e.step?.params as any)?.columns?.length ?? 0);
  const docs = d.rows.length;
  const expected = expectedCount(e);
  const total = e.wp?.citations_total || 0, ver = e.wp?.citations_verified || 0;
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick}
      className={cn('flex w-[272px] shrink-0 flex-col rounded-xl border bg-card px-4 py-3 text-left transition-colors duration-(--dur-1) hover:border-primary/40',
        active && 'border-primary/60 ring-1 ring-primary/25')}>
      <span className="flex items-center gap-1.5">
        {d.fast_screen ? <Gauge className="size-3.5 shrink-0 text-muted-foreground" /> : <Table2 className="size-3.5 shrink-0 text-primary" />}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{e.title}</span>
        <StatusDot status={e.status} />
      </span>
      <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-mono">{e.status === 'complete' ? docs : `${docs}${expected ? `/${expected}` : ''}`} × {cols}</span>
        {!d.fast_screen && total > 0 && <span className={cn('inline-flex items-center gap-0.5', ver === total ? 'text-ok' : 'text-judgment')}><ShieldCheck className="size-3" />{ver}/{total}</span>}
        {d.fast_screen && <span>fast screen</span>}
        <span className="ml-auto">{relTime(e.created, now)}</span>
      </span>
      {(e.status === 'running' || e.status === 'starting') && <Progress value={Math.max(3, e.progress)} className="mt-2 h-1" />}
      {e.status === 'failed' && <span className="mt-1 line-clamp-1 text-xs text-blocked">{e.step?.error || 'Stopped before finishing'}</span>}
    </button>
  );
}

function StatusDot({ status }: { status: GridStatus }) {
  const m = { starting: ['bg-run animate-pulse', 'Starting'], running: ['bg-run animate-pulse', 'Filling'], complete: ['bg-ok', 'Complete'], failed: ['bg-blocked', 'Failed'] }[status];
  return <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><span className={cn('size-1.5 rounded-full', m[0])} />{m[1]}</span>;
}

function expectedIds(e: GridEntry, allSources: { id: string; kind: string; status: string }[]): string[] {
  const ids = (e.step?.params as any)?.source_ids;
  if (Array.isArray(ids) && ids.length) return ids;
  return allSources.filter((s) => s.kind !== 'playbook' && s.status !== 'queued' && s.status !== 'failed').map((s) => s.id);
}
function expectedCount(e: GridEntry): number {
  const ids = (e.step?.params as any)?.source_ids;
  const m = /of (\d+) documents/.exec(e.step?.progress_note || '') || /Reviewing (\d+) documents/.exec(e.step?.progress_note || '');
  return m ? Number(m[1]) : Array.isArray(ids) ? ids.length : 0;
}

function GridView({ entry, filters, setFilters, allSources, extra }: { entry: GridEntry; filters: Filters; setFilters: (f: Filters) => void; allSources: import('@/lib/os/types').SourceRecord[]; extra?: React.ReactNode }) {
  const { wp, step, status } = entry;
  const data = gridData(wp);
  const cols = data.columns.length ? data.columns : (((step?.params as any)?.columns || []) as typeof data.columns);
  const live = status === 'running' || status === 'starting';
  const pending: PendingDoc[] = React.useMemo(() => {
    if (!live) return [];
    const done = new Set(data.rows.map((r) => r.source));
    const byId = new Map(allSources.map((s) => [s.id, s]));
    return expectedIds(entry, allSources).filter((sid) => !done.has(sid)).map((sid) => {
      const s = byId.get(sid);
      return { source: sid, document: s?.title || 'Document', counterparty: s?.counterparty };
    }).sort((a, b) => a.document.localeCompare(b.document));
  }, [live, data.rows, allSources, entry]);

  const docCount = data.rows.length + pending.length;
  const total = wp?.citations_total || 0, verified = wp?.citations_verified || 0;
  const errors = data.rows.filter((r) => r.error).length;

  const exportCsv = () => {
    const name = `${(entry.title || 'review-grid').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase()}.csv`;
    downloadText(name, gridCsv({ ...data, columns: cols }));
  };

  return (
    <section aria-label={entry.title} className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-[26px] leading-tight tracking-[-0.01em]">{entry.title}</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground nums">
            <span><span className="font-medium text-foreground">{docCount}</span> documents × <span className="font-medium text-foreground">{cols.length}</span> questions</span>
            <span aria-hidden>·</span>
            {data.fast_screen ? (
              <span className="inline-flex items-center gap-1"><Gauge className="size-3.5" />Fast screen, no quotes attached. Confirm with a full review.</span>
            ) : (
              <span className={cn('inline-flex items-center gap-1', total && verified === total ? 'text-ok' : total ? 'text-judgment' : '')}>
                <ShieldCheck className="size-3.5" /><span><span className="font-medium">{verified}</span> of <span className="font-medium">{total}</span> answers verified against source</span>
              </span>
            )}
            {errors > 0 && <><span aria-hidden>·</span><span className="inline-flex items-center gap-1 text-blocked"><AlertTriangle className="size-3.5" />{errors} document{errors === 1 ? '' : 's'} failed</span></>}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Btn onClick={exportCsv} disabled={!data.rows.length}><Download /> Export CSV</Btn>
          {wp && <Link href={`/work/${wp.id}`}><Btn tabIndex={-1}><FileText /> Open as document</Btn></Link>}
          {extra}
        </div>
      </div>

      {live && (
        <div className="rounded-xl border bg-run-soft/40 px-4 py-3" aria-live="polite">
          <div className="mb-2 flex items-center gap-2 text-[13px]">
            <span className="size-1.5 animate-pulse rounded-full bg-run" />
            <span className="font-medium text-run">Nyaya Setu is filling the grid</span>
            <span className="min-w-0 truncate text-muted-foreground">{step?.progress_note || 'Reading documents…'}</span>
            <span className="ml-auto text-xs nums text-muted-foreground">{Math.round(entry.progress)}%</span>
          </div>
          <Progress value={Math.max(2, entry.progress)} className="h-1" />
        </div>
      )}
      {status === 'failed' && (
        <p className="flex items-start gap-2 rounded-xl border border-blocked/25 bg-blocked-soft/50 px-4 py-3 text-[13px] text-blocked">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>This review stopped before finishing{step?.error ? `: ${step.error}` : '.'} Answers already filled are shown below.</span>
        </p>
      )}

      <FilterChips cols={cols} filters={filters} setFilters={setFilters} />

      {!cols.length ? <Skel className="h-[360px] w-full" /> : (
        <ReviewGrid data={{ ...data, columns: cols }} pending={pending} filters={filters} setFilters={setFilters} />
      )}
      {!data.fast_screen && data.rows.length > 0 && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Click an answer to open its passage. <ShieldCheck className="inline size-3 -translate-y-px text-ok" aria-label="Verified" /> found verbatim in the stored document; <span className="text-blocked">Not verified</span> means check it before relying on it.
        </p>
      )}
    </section>
  );
}
