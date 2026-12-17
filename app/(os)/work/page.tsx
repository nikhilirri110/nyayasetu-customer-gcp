'use client';
// Work Product library: everything Nyaya Setu has produced across the lawyer's
// matters, with citation verification visible at a glance.
import * as React from 'react';
import Link from 'next/link';
import { MatterItemMenu } from '@/components/os/context-menus';
import { useRouter } from 'next/navigation';
import { FileText, Search } from 'lucide-react';
import { useLiveList, useNow } from '@/lib/os/hooks';
import type { WorkProductRecord } from '@/lib/os/types';
import { dedash, relTime } from '@/lib/os/format';
import { useShellData } from '@/components/os/shell/shell-data';
import { EmptyState, PageHeader } from '@/components/os/ui';
import { KIND_LABEL, kindLabel, StatusPill, VerifyBar, WP_STATUS } from '@/components/os/work/shared';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

export default function WorkPage() {
  const router = useRouter();
  const now = useNow(60_000);
  const { matters, matterById, archivedIds } = useShellData();
  const [showSuperseded, setShowSuperseded] = React.useState(false);
  const wp = useLiveList<WorkProductRecord>('work_products', {
    sort: '-updated', filter: showSuperseded ? '' : 'status != "superseded"',
  });
  const loading = wp.loading;
  const items = React.useMemo(() => wp.items.filter((w) => !archivedIds.has(w.matter)), [wp.items, archivedIds]);
  const [kind, setKind] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [matter, setMatter] = React.useState('');
  const [q, setQ] = React.useState('');

  const kinds = React.useMemo(() => [...new Set(items.map((w) => w.kind))], [items]);
  const rows = items.filter((w) =>
    (!kind || w.kind === kind) && (!status || w.status === status) && (!matter || w.matter === matter) &&
    (!q || `${w.title} ${matterById(w.matter)?.name || ''}`.toLowerCase().includes(q.toLowerCase())));
  const totals = React.useMemo(() => rows.reduce((t, w) => ({ v: t.v + (w.citations_verified || 0), n: t.n + (w.citations_total || 0) }), { v: 0, n: 0 }), [rows]);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <PageHeader
        title="Work Product"
        className="pb-8"
        meta={totals.n > 0 ? <><span className="font-medium text-foreground nums">{totals.v.toLocaleString()}</span> of <span className="nums">{totals.n.toLocaleString()}</span> citations verified against source</> : undefined}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search work product" aria-label="Search work product" className="h-9 w-full rounded-lg border bg-card pr-3 pl-9 text-[14px] outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
          </div>
          <Filter value={matter} onChange={setMatter} label={`All ${terms().matters}`} options={matters.map((m) => [m.id, m.name])} />
          <Filter value={kind} onChange={setKind} label="All kinds" options={(kinds.length ? kinds : Object.keys(KIND_LABEL)).map((k) => [k, kindLabel(k)])} />
          <Filter value={status} onChange={setStatus} label="Any status" options={Object.entries(WP_STATUS).filter(([k]) => showSuperseded || k !== 'superseded').map(([k, v]) => [k, v.label])} />
          <label className="ml-auto flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
            <input type="checkbox" checked={showSuperseded} onChange={(e) => setShowSuperseded(e.target.checked)} className="size-4 accent-[var(--primary)]" />
            Show earlier versions
          </label>
        </div>
      </PageHeader>

      {loading ? (
        <div aria-hidden className="divide-y divide-line overflow-hidden rounded-xl border bg-card">{[0, 1, 2, 3].map((i) => <div key={i} className="px-5 py-4"><div className="h-4 w-2/5 animate-pulse rounded bg-muted" /></div>)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<FileText className="size-6" />} title={items.length ? 'No work product matches these filters' : 'No work product yet'}
          body={items.length ? undefined : 'Memos, matrices and registers appear here as Nyaya Setu drafts them.'} />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="border-b text-left text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                  <th className="py-2.5 pr-3 pl-5 font-medium">Title</th>
                  <th className="px-3 py-2.5 font-medium">{terms().Matter}</th>
                  <th className="px-3 py-2.5 font-medium">Kind</th>
                  <th className="px-3 py-2.5 text-right font-medium">Ver.</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Citations</th>
                  <th className="py-2.5 pr-5 pl-3 text-right font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((w) => (
                  <MatterItemMenu key={w.id} href={`/work/${w.id}`} label={dedash(w.title)} matterId={w.matter} matterName={matterById(w.matter)?.name}>
                  <tr onClick={() => router.push(`/work/${w.id}`)} className={cn('row-hover cursor-pointer', w.status === 'superseded' && 'opacity-60')}>
                    <td className="max-w-[380px] py-4 pr-3 pl-5">
                      <Link href={`/work/${w.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-2.5 rounded-sm font-medium underline-offset-4 hover:underline">
                        <FileText className="size-4 shrink-0 text-muted-foreground/70" aria-hidden /><span className="truncate">{dedash(w.title)}</span>
                      </Link>
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-4 text-muted-foreground">{matterById(w.matter)?.name || <span className="text-muted-foreground/50">–</span>}</td>
                    <td className="px-3 py-4 whitespace-nowrap text-muted-foreground">{kindLabel(w.kind)}</td>
                    <td className="px-3 py-4 text-right text-[12.5px] text-muted-foreground/70 nums">v{w.version}</td>
                    <td className="px-3 py-4"><StatusPill status={w.status} /></td>
                    <td className="px-3 py-4"><VerifyBar verified={w.citations_verified} total={w.citations_total} /></td>
                    <td className="py-4 pr-5 pl-3 text-right text-[12.5px] whitespace-nowrap text-muted-foreground">{relTime(w.updated, now)}</td>
                  </tr>
                  </MatterItemMenu>
                ))}
              </tbody>
            </table>
          </div>
          {/* Mobile list */}
          <ul className="divide-y divide-line overflow-hidden rounded-xl border bg-card md:hidden">
            {rows.map((w) => (
              <li key={w.id}>
                <MatterItemMenu href={`/work/${w.id}`} label={dedash(w.title)} matterId={w.matter} matterName={matterById(w.matter)?.name}>
                <Link href={`/work/${w.id}`} className={cn('block px-4 py-4 outline-none transition-colors hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.025] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60', w.status === 'superseded' && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 text-[14px] font-medium leading-snug">{dedash(w.title)}</span>
                    <StatusPill status={w.status} />
                  </div>
                  <div className="mt-1 truncate text-[12.5px] text-muted-foreground">{[matterById(w.matter)?.name, kindLabel(w.kind), `v${w.version}`].filter(Boolean).join(' · ')}</div>
                  <div className="mt-2.5 flex items-center justify-between">
                    <VerifyBar verified={w.citations_verified} total={w.citations_total} />
                    <span className="text-[12px] text-muted-foreground">{relTime(w.updated, now)}</span>
                  </div>
                </Link>
                </MatterItemMenu>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Filter({ value, onChange, label, options }: { value: string; onChange: (v: string) => void; label: string; options: [string, string][] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
      className={cn('h-9 max-w-[200px] rounded-lg border bg-card px-2.5 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20', value ? 'text-foreground' : 'text-muted-foreground')}>
      <option value="">{label}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
