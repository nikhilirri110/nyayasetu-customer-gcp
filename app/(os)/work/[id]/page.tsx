'use client';
// Work product viewer: the document on paper, with the verification record,
// version history, approval state and exports in the right rail.
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, FileSpreadsheet, FileText, ShieldCheck, ShieldAlert, Stamp, Table2, Fingerprint, ArrowRight, Briefcase, Presentation, Lock } from 'lucide-react';
import { useLiveList, useLiveRecord, useDirectory } from '@/lib/os/hooks';
import type { ApprovalRecord, WorkProductRecord } from '@/lib/os/types';
import { dateTime, dedash, relTime } from '@/lib/os/format';
import { useShellData } from '@/components/os/shell/shell-data';
import { LisaMarkdown } from '@/components/os/lisa-markdown';
import { EmptyState, Pill, SectionTitle } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { kindLabel, StatusPill, VerifyBar, WP_STATUS, hasRows, downloadWorkProduct } from '@/components/os/work/shared';
import { RowsTable } from '@/components/os/work/rows-table';
import { STATUS_META } from '@/components/os/approvals/approval-detail';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

export default function WorkProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const { record: wp, loading, error } = useLiveRecord<WorkProductRecord>('work_products', id);
  const { matterById } = useShellData();
  const { byId } = useDirectory();
  const versions = useLiveList<WorkProductRecord>('work_products', {
    filter: wp ? `matter = "${wp.matter}" && kind = "${wp.kind}"` : '', sort: '-version', enabled: !!wp,
  });
  const approvals = useLiveList<ApprovalRecord>('approvals', { filter: `work_product = "${id}"`, sort: '-created' });
  const tabular = wp ? hasRows(wp) : false;
  const [view, setView] = React.useState<'document' | 'table'>('document');
  React.useEffect(() => { if (wp && hasRows(wp) && (wp.kind === 'consent_matrix' || wp.kind === 'issue_register' || wp.kind === 'tabular_review')) setView('table'); }, [wp?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 md:px-10 md:pt-12">
        <div className="h-4 w-40 animate-pulse rounded bg-muted" />
        <div className="mt-8 h-[60vh] animate-pulse rounded-xl bg-muted/50" />
      </div>
    );
  }
  if (!wp || error) {
    return (
      <div className="mx-auto max-w-xl px-5 pt-16">
        <EmptyState icon={<FileText className="size-6" />} title="This work product is not available" body={`It may have been removed, or an ethical wall prevents you from seeing its ${terms().matter}.`} action={<Button variant="outline" asChild><Link href="/matters">Back to {terms().matters}</Link></Button>} />
      </div>
    );
  }

  const matter = matterById(wp.matter);
  const all = wp.citations_total > 0 && wp.citations_verified === wp.citations_total;
  const approval = approvals.items[0];
  const approver = byId(wp.approved_by);
  const title = dedash(wp.title);
  const kind = kindLabel(wp.kind);
  // The kind only earns a place when the title does not already say it.
  const showKind = wp.kind !== 'other' && !title.toLowerCase().includes(kind.toLowerCase());
  const byline = [showKind ? kind : '', `v${wp.version}`, matter ? `${matter.name} #${matter.number}` : '', `Drafted by Nyaya Setu, ${dateTime(wp.updated)}`].filter(Boolean).join(' · ');

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
          {/* Work product lives on its matter: back goes to the matter's Work tab. */}
          <Link href={matter ? `/matters/${matter.id}?tab=work` : '/matters'} className="inline-flex min-w-0 items-center gap-1 hover:text-foreground"><ArrowLeft className="size-4 shrink-0" aria-hidden /><span className="truncate">{matter ? `${matter.name} · Work` : terms().Matters}</span></Link>
        </nav>
        {tabular && (
          <div className="inline-flex items-center gap-0.5 rounded-lg bg-foreground/[0.05] p-0.5 text-[12.5px]" role="tablist" aria-label="View">
            {(['table', 'document'] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 capitalize transition-[background-color,color,box-shadow] duration-(--dur-2) ease-(--ease-out)',
                  view === v ? 'bg-card font-medium text-foreground shadow-[0_1px_2px_oklch(0.27_0.02_248/0.08),0_0_0_0.5px_oklch(0.27_0.02_248/0.08)]' : 'text-muted-foreground hover:text-foreground')}>
                {v === 'table' ? <Table2 className="size-3.5" aria-hidden /> : <FileText className="size-3.5" aria-hidden />}{v}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-8 grid gap-12 xl:grid-cols-[minmax(0,1fr)_272px] xl:gap-14">
        <div className="min-w-0">
          {view === 'table' && tabular ? (
            <div>
              <header className="mb-6">
                <h1 className="font-serif text-[28px] leading-[1.2] tracking-[-0.015em] text-balance">{title}</h1>
                <p className="mt-2 text-[13px] text-muted-foreground">
                  {showKind && <>{kind} · </>}v{wp.version} · <span className="nums">{wp.data.rows.length}</span> rows · click any clause to see the exact source text
                </p>
              </header>
              <RowsTable wp={wp} />
            </div>
          ) : (
            <article className="mx-auto max-w-[820px] rounded-xl border bg-card px-6 py-10 sm:px-12 md:px-16 md:py-14">
              {/* One reading column: header and body share the document's measure. */}
              <div className="mx-auto max-w-[66ch] text-[0.925rem]">
                {/* No rule under the header: Nyaya Setu's section headings carry their own. */}
                <header>
                  <h1 className="font-serif text-[30px] leading-[1.15] tracking-[-0.015em] text-balance md:text-[34px]">{title}</h1>
                  <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] leading-5 text-muted-foreground">
                    <span>{byline}</span>
                    {matter?.classification === 'privileged_confidential' && <Pill tone="judgment" icon={<Lock className="size-3" aria-hidden />}>Privileged &amp; confidential</Pill>}
                  </div>
                </header>
                <div className="pt-10">
                  {wp.content ? <LisaMarkdown content={stripTitle(wp.content, wp.title)} /> : <p className="text-sm text-muted-foreground">Nyaya Setu is still drafting this document.</p>}
                </div>
                <footer className="mt-12 flex items-start gap-2 border-t pt-5 text-xs leading-5 text-muted-foreground">
                  <Fingerprint className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>Numbered chips open the exact quoted span inside the stored source version.{wp.content_hash && <> Content hash <span className="font-mono">{wp.content_hash.slice(0, 16)}…</span></>}</span>
                </footer>
              </div>
            </article>
          )}
        </div>

        {/* Right rail */}
        <aside className="min-w-0 space-y-8 xl:sticky xl:top-8 xl:self-start">
          <RailBlock title="Status">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
              <StatusPill status={wp.status} /><span aria-hidden className="text-muted-foreground/40">·</span><span>Updated {relTime(wp.updated)}</span>
            </div>
            {approver && wp.approved_at && <p className="mt-2 text-[13px]">Approved by <b className="font-medium">{approver.name}</b> · {dateTime(wp.approved_at)}</p>}
            {approval && (
              <Link href={`/approvals?id=${approval.id}`} className="mt-3 flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-[13px] transition-colors hover:border-foreground/15">
                <span className="inline-flex items-center gap-2"><Stamp className="size-4 text-muted-foreground" aria-hidden />Approval</span>
                <Pill tone={STATUS_META[approval.status].tone}>{STATUS_META[approval.status].label}</Pill>
              </Link>
            )}
          </RailBlock>

          <RailBlock title="Citation verification">
            {wp.citations_total > 0 ? (
              <div className={cn('rounded-lg border px-3.5 py-3', all ? 'border-ok/20 bg-ok-soft/50' : 'border-judgment/20 bg-judgment-soft/50')}>
                <div className="flex items-center gap-2">
                  {all ? <ShieldCheck className="size-4 text-ok" aria-hidden /> : <ShieldAlert className="size-4 text-judgment" aria-hidden />}
                  <VerifyBar verified={wp.citations_verified} total={wp.citations_total} showText={false} />
                </div>
                <p className="mt-2 text-[13px] leading-5">
                  <b className="font-semibold nums">{wp.citations_verified} of {wp.citations_total}</b> citations resolve character-for-character to the source version.
                  {!all && <span className="text-muted-foreground"> The rest are flagged; unverifiable quotes are never presented as evidence.</span>}
                </p>
              </div>
            ) : <p className="text-[13px] text-muted-foreground">This document carries no source citations.</p>}
          </RailBlock>

          <RailBlock title="Export">
            <div className="divide-y divide-line overflow-hidden rounded-lg border bg-card">
              <ExportRow icon={<Download />} label="Word" ext=".docx" onClick={() => downloadWorkProduct(wp, 'docx')} />
              <ExportRow icon={<FileText />} label="PDF" onClick={() => downloadWorkProduct(wp, 'pdf')} />
              <ExportRow icon={<Presentation />} label="PowerPoint briefing" ext=".pptx" onClick={() => downloadWorkProduct(wp, 'pptx')} />
              {tabular && <ExportRow icon={<FileSpreadsheet />} label="Excel" ext=".xlsx" onClick={() => downloadWorkProduct(wp, 'xlsx')} />}
            </div>
            {tabular && <button onClick={() => downloadWorkProduct(wp, 'csv')} className="mt-2 px-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">or plain CSV</button>}
            <p className="mt-2 px-1 text-xs leading-5 text-muted-foreground">Privilege legend and citations as footnotes. Every export is recorded in the {terms().matter} audit trail.</p>
          </RailBlock>

          {/* One version is not a history: the list appears once there is a second. */}
          {versions.items.length > 1 && (
            <RailBlock title="Versions">
              <ol className="relative space-y-0.5 border-l pl-3">
                {versions.items.map((v) => (
                  <li key={v.id}>
                    <Link href={`/work/${v.id}`} aria-current={v.id === wp.id ? 'page' : undefined} className={cn('flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[13px]', v.id === wp.id ? 'bg-accent-soft font-medium' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
                      <span>v{v.version} <span className="font-normal text-muted-foreground">· {relTime(v.created)}</span></span>
                      <span className="text-xs text-muted-foreground">{WP_STATUS[v.status]?.label || v.status.replace(/_/g, ' ')}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </RailBlock>
          )}

          {matter && (
            <Link href={`/matters/${matter.id}?tab=work`} className="flex items-center gap-2.5 rounded-xl border bg-card px-3.5 py-3 text-[13px] transition-colors hover:border-foreground/15">
              <Briefcase className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{matter.name}</span><span className="text-xs text-muted-foreground">Back to the {terms().matter}</span></span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          )}
        </aside>
      </div>
    </div>
  );
}

function RailBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><SectionTitle>{title}</SectionTitle>{children}</section>;
}

function ExportRow({ icon, label, ext, onClick }: { icon: React.ReactNode; label: string; ext?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[13px] font-medium outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
      {icon}<span className="min-w-0 flex-1">{label}</span>{ext && <span className="text-xs font-normal text-muted-foreground">{ext}</span>}
    </button>
  );
}

/** The page renders the title as the document H1; drop a duplicate leading H1. */
function stripTitle(md: string, _title: string) {
  return md.replace(/^\s*#\s+[^\n]+\n+/, '');
}
