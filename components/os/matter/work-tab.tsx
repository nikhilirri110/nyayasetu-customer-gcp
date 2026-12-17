'use client';
// Work: the matter's work products (memos, matrices, registers, packs, drafts).
import * as React from 'react';
import Link from 'next/link';
import { ChevronRight, ClipboardList, FileDiff, FileText, Grid3X3, Mail, NotebookPen, PackageCheck, ScrollText, ShieldCheck } from 'lucide-react';
import { useEvidence } from '@/components/os/evidence-drawer';
import { EmptyState, Pill, SectionTitle, SeverityBadge } from '@/components/os/ui';
import { dedash, relTime } from '@/lib/os/format';
import type { WorkProductRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { useCockpitNav } from './nav';
import { ConsentPill, Empty, Skel, STATUS_LABEL } from './bits';

const KIND: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  diligence_memo: { label: 'Diligence memo', icon: ScrollText },
  consent_matrix: { label: 'Consent matrix', icon: Grid3X3 },
  issue_register: { label: 'Issue register', icon: ClipboardList },
  review_pack: { label: 'Partner review pack', icon: PackageCheck },
  email_draft: { label: 'Email draft', icon: Mail },
  closing_checklist: { label: 'Closing checklist', icon: ClipboardList },
  research_note: { label: 'Research note', icon: NotebookPen },
  change_report: { label: 'Change report', icon: FileDiff },
  tabular_review: { label: 'Tabular review', icon: Grid3X3 },
  other: { label: 'Work product', icon: FileText },
};
const WP_STATUS: Record<string, { label: string; tone: 'ok' | 'run' | 'judgment' | 'muted' }> = {
  draft: { label: 'Draft', tone: 'muted' },
  in_review: { label: 'In review', tone: 'judgment' },
  approved: { label: 'Approved', tone: 'ok' },
  delivered: { label: 'Delivered', tone: 'ok' },
  superseded: { label: 'Superseded', tone: 'muted' },
};

export function WorkTab() {
  const { workProducts, loading, plan } = useMatter();
  const current = workProducts.filter((w) => w.status !== 'superseded');
  const older = workProducts.filter((w) => w.status === 'superseded');
  const matrix = workProducts.find((w) => w.kind === 'consent_matrix' && w.status !== 'superseded');

  if (loading) return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skel key={i} className="h-16" />)}</div>;
  if (!workProducts.length) {
    return <EmptyState icon={<ScrollText className="size-6" />} title="No work product yet"
      body={plan && ['running', 'approved'].includes(plan.status) ? 'Nyaya Setu is working through the plan. Drafts appear here as each step completes.' : 'Memos, matrices, registers and drafts land here, each tied to its sources.'} />;
  }
  return (
    <div className="space-y-10">
      {current.length > 0 && (
        <section>
          <SectionTitle>Work product · {current.length}</SectionTitle>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className={cn('hidden gap-4 border-b bg-surface-muted px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground lg:grid', WP_COLS)}>
              <span>Title</span><span>Kind</span><span>Version</span><span>Status</span><span>Citations</span><span className="text-right">Updated</span><span aria-hidden />
            </div>
            <ul className="divide-y">
              {current.map((w) => <WPRow key={w.id} w={w} />)}
            </ul>
          </div>
        </section>
      )}
      {matrix && <ConsentPreview wp={matrix} />}
      {older.length > 0 && (
        <section>
          <SectionTitle>Earlier versions</SectionTitle>
          <ul className="divide-y rounded-xl border bg-card">
            {older.map((w) => (
              <li key={w.id}>
                <Link href={`/work/${w.id}`} className="row-hover flex items-center gap-3 px-5 py-3.5 text-[13px] text-muted-foreground">
                  <span className="min-w-0 flex-1 truncate">{dedash(w.title)}</span>
                  <span className="font-mono text-xs">v{w.version}</span>
                  <span className="text-xs nums">{relTime(w.created)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const WP_COLS = 'lg:grid-cols-[minmax(0,1fr)_148px_60px_108px_132px_96px_16px]';

/** One work product as a register row: full width, every column scannable, the whole row opens it. */
function WPRow({ w }: { w: WorkProductRecord }) {
  const k = KIND[w.kind] || KIND.other;
  const st = WP_STATUS[w.status] || WP_STATUS.draft;
  const all = w.citations_total > 0 && w.citations_verified === w.citations_total;
  const when = relTime(w.updated || w.created);
  const cites = w.citations_total > 0 ? (
    <span className={cn('inline-flex items-center gap-1 tabular-nums', all ? 'text-ok' : 'text-judgment')} title={`${w.citations_verified} of ${w.citations_total} citations verified against the source`}>
      <ShieldCheck className="size-3.5 shrink-0" /> {w.citations_verified}/{w.citations_total} verified
    </span>
  ) : <Empty />;
  return (
    <li>
      <Link href={`/work/${w.id}`} className={cn('group row-hover flex items-center gap-3 px-5 py-3.5 outline-none focus-visible:bg-muted/50 lg:grid lg:gap-4', WP_COLS)}>
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-primary"><k.icon className="size-4" /></span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-medium leading-snug" title={dedash(w.title)}>{dedash(w.title)}</span>
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground lg:hidden">
              <span>{k.label}</span><span className="font-mono">v{w.version}</span><Pill tone={st.tone}>{st.label}</Pill>
              {w.citations_total > 0 && cites}<span>{when}</span>
            </span>
            {w.author === 'lisa' && <span className="hidden text-xs text-muted-foreground lg:block">Drafted by Nyaya Setu</span>}
          </span>
        </span>
        <span className="hidden truncate text-[13px] text-foreground/80 lg:block">{k.label}</span>
        <span className="hidden font-mono text-xs text-muted-foreground lg:block">v{w.version}</span>
        <span className="hidden lg:block"><Pill tone={st.tone}>{st.label}</Pill></span>
        <span className="hidden text-xs lg:block">{cites}</span>
        <span className="hidden text-right text-xs nums text-muted-foreground lg:block">{when}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </li>
  );
}

interface MatrixRow { issue: string; counterparty: string; agreement: string; section: string; requirement: string; consent_required: any; severity: any; action: string; status: string; evidence: string; verified: boolean }

function ConsentPreview({ wp }: { wp: WorkProductRecord }) {
  const { openEvidence } = useEvidence();
  const nav = useCockpitNav();
  const rows: MatrixRow[] = Array.isArray(wp.data?.rows) ? wp.data.rows : [];
  if (!rows.length) return null;
  return (
    <section>
      <SectionTitle action={<Link href={`/work/${wp.id}`} className="text-xs text-primary hover:underline">Open matrix</Link>}>Consent &amp; notice matrix · {rows.length} provisions</SectionTitle>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead>
              <tr className="border-b bg-surface-muted text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                <th className="py-2.5 pr-2 pl-5">#</th><th className="px-2 py-2.5">Counterparty</th><th className="px-2 py-2.5">Agreement</th><th className="px-2 py-2.5">Clause</th>
                <th className="px-2 py-2.5">Requirement</th><th className="px-2 py-2.5">Consent</th><th className="px-2 py-2.5">Severity</th><th className="py-2.5 pr-5 pl-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 12).map((r, n) => (
                <tr key={n} className="cursor-pointer border-b transition-colors duration-(--dur-1) last:border-b-0 hover:bg-muted/40" onClick={() => r.issue && nav.openIssue(r.issue)}>
                  <td className="py-3 pr-2 pl-5 align-top font-mono text-xs text-muted-foreground">{n + 1}</td>
                  <td className="max-w-44 px-2 py-3 align-top"><span className="line-clamp-2">{r.counterparty || <Empty />}</span></td>
                  <td className="max-w-44 px-2 py-3 align-top"><span className="line-clamp-2 text-muted-foreground">{r.agreement}</span></td>
                  <td className="px-2 py-3 align-top">
                    {r.evidence ? (
                      <button onClick={(e) => { e.stopPropagation(); openEvidence(r.evidence); }} className="rounded border border-primary/20 bg-primary/5 px-1.5 py-px font-mono text-xs text-primary hover:bg-primary/10">{r.section || '§'}</button>
                    ) : <span className="font-mono text-xs">{r.section}</span>}
                  </td>
                  <td className="px-2 py-3 align-top"><span className="line-clamp-2">{dedash(r.requirement)}</span></td>
                  <td className="px-2 py-3 align-top"><ConsentPill value={r.consent_required} /></td>
                  <td className="px-2 py-3 align-top"><SeverityBadge severity={r.severity} /></td>
                  <td className="py-3 pr-5 pl-2 align-top text-xs text-muted-foreground">{STATUS_LABEL[r.status]?.label || (r.status || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 12 && <Link href={`/work/${wp.id}`} className="block border-t px-5 py-2.5 text-center text-xs text-primary hover:bg-muted/40">All {rows.length} provisions →</Link>}
      </div>
    </section>
  );
}
