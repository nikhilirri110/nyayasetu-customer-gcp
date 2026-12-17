'use client';
// The review grid: documents × questions. Sticky document column and question
// header, dense cells, every quoted answer opens its passage in the Evidence Drawer.
import * as React from 'react';
import { AlertTriangle, Check, ChevronDown, ListFilter, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useEvidence } from '@/components/os/evidence-drawer';
import { VerifiedMark } from '@/components/os/ui';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { answerBucket, isNotAddressed, splitYesNo, TYPE_LABEL, type GridCell, type GridColumn, type GridData, type GridRow } from './model';

export interface PendingDoc { source: string; document: string; counterparty?: string }
export type Filters = Record<string, string>;

const NOT_VERIFIED = 'Not verified';
const colLetter = (i: number) => String.fromCharCode(65 + i);
const colWidth = (c: GridColumn) => (c.type === 'yes_no' ? 'w-[210px] min-w-[210px]' : 'w-[250px] min-w-[250px]');

export function matchesFilters(row: GridRow, cols: GridColumn[], filters: Filters): boolean {
  for (const [k, v] of Object.entries(filters)) {
    const col = cols.find((c) => c.key === k);
    if (!col) continue;
    if (row.error) return false;
    const cell = row.cells?.[k];
    if (v === NOT_VERIFIED) { if (!(cell?.evidence && !cell.verified)) return false; continue; }
    if (answerBucket(col, cell) !== v) return false;
  }
  return true;
}

function bucketsFor(col: GridColumn, rows: GridRow[]) {
  const counts = new Map<string, number>();
  let unverified = 0;
  for (const r of rows) {
    if (r.error) continue;
    const b = answerBucket(col, r.cells?.[col.key]);
    counts.set(b, (counts.get(b) || 0) + 1);
    const x = r.cells?.[col.key];
    if (x?.evidence && !x.verified) unverified++;
  }
  const order = ['Yes', 'No', 'Answered', 'Other', 'Not addressed'];
  const list = order.filter((o) => counts.has(o)).map((o) => ({ value: o, count: counts.get(o)! }));
  if (unverified) list.push({ value: NOT_VERIFIED, count: unverified });
  return list;
}

// ───────────────────────────────── desktop grid

export function ReviewGrid({ data, pending, filters, setFilters }: {
  data: GridData; pending: PendingDoc[]; filters: Filters; setFilters: (f: Filters) => void;
}) {
  const { columns: cols, rows: all } = data;
  const rows = all.filter((r) => matchesFilters(r, cols, filters));
  const showPending = !Object.keys(filters).length;

  return (
    <>
      {/* ≥ md: the grid */}
      <div className="hidden md:block">
        <div className="relative max-h-[calc(100vh-var(--cockpit-sticky,120px)-150px)] min-h-[320px] overflow-auto rounded-xl border bg-card [scrollbar-width:thin]">
          <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th scope="col" className="sticky top-0 left-0 z-30 w-[268px] min-w-[268px] border-r border-b bg-muted/95 px-3 py-2 text-left align-bottom backdrop-blur">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Document</span>
                  <span className="ml-1.5 font-mono text-[11px] text-muted-foreground/80">{rows.length}{rows.length !== all.length && ` of ${all.length}`}</span>
                </th>
                {cols.map((c, i) => (
                  <th key={c.key} scope="col" className={cn('sticky top-0 z-20 border-r border-b bg-muted/95 px-3 py-2 text-left align-top font-normal backdrop-blur last:border-r-0', colWidth(c))}>
                    <ColumnHeader col={c} index={i} rows={all} value={filters[c.key]} onChange={(v) => {
                      const n = { ...filters }; if (v) n[c.key] = v; else delete n[c.key]; setFilters(n);
                    }} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => <GridRowView key={r.source} row={r} n={n + 1} cols={cols} />)}
              {showPending && pending.map((p) => (
                <tr key={p.source} aria-busy="true">
                  <DocCell n={null} document={p.document} counterparty={p.counterparty} pending />
                  {cols.map((c, i) => (
                    <td key={c.key} className="border-r border-b px-3 py-3 align-top last:border-r-0">
                      <div className="h-3 animate-pulse rounded bg-muted" style={{ width: `${55 + ((i * 17 + p.document.length) % 40)}%`, animationDelay: `${i * 90}ms` }} />
                      <div className="mt-2 h-2.5 w-2/5 animate-pulse rounded bg-muted/70" style={{ animationDelay: `${i * 90 + 60}ms` }} />
                    </td>
                  ))}
                </tr>
              ))}
              {!rows.length && !(showPending && pending.length) && (
                <tr><td colSpan={cols.length + 1} className="px-6 py-12 text-center text-sm text-muted-foreground">No documents match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* < md: one card per document */}
      <ul className="space-y-3 md:hidden">
        {rows.map((r) => (
          <li key={r.source} className="rounded-xl border bg-card">
            <div className="border-b px-4 py-3">
              <p className="text-[14px] font-medium leading-snug">{r.document}</p>
              {r.counterparty && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{r.counterparty}</p>}
            </div>
            {r.error ? <RowError error={r.error} className="px-4 py-3" /> : (
              <dl className="divide-y">
                {cols.map((c, i) => (
                  <div key={c.key} className="px-4 py-2.5">
                    <dt className="mb-1 text-xs text-muted-foreground"><span className="mr-1 font-mono">{colLetter(i)}</span>{c.question}</dt>
                    <dd><CellView col={c} cell={r.cells?.[c.key]} /></dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
        {showPending && pending.map((p) => (
          <li key={p.source} className="rounded-xl border bg-card px-4 py-3" aria-busy="true">
            <p className="text-[14px] font-medium leading-snug text-muted-foreground">{p.document}</p>
            <div className="mt-3 space-y-2">{cols.slice(0, 3).map((c) => <div key={c.key} className="h-3 animate-pulse rounded bg-muted" />)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}

function DocCell({ n, document, counterparty, pending }: { n: number | null; document: string; counterparty?: string; pending?: boolean }) {
  return (
    <th scope="row" className="sticky left-0 z-10 border-r border-b bg-card px-3 py-2.5 text-left align-top font-normal group-hover:bg-[color-mix(in_oklab,var(--card),var(--muted)_45%)]">
      <div className="flex gap-2">
        <span className="w-5 shrink-0 pt-px text-right font-mono text-[11px] text-muted-foreground/70">{n ?? ''}</span>
        <div className="min-w-0">
          <p className={cn('line-clamp-2 text-[13px] leading-snug font-medium', pending && 'text-muted-foreground')} title={document}>{document}</p>
          {counterparty && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground" title={counterparty}>{counterparty}</p>}
          {pending && <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-run"><span className="size-1.5 animate-pulse rounded-full bg-run" />Reading…</p>}
        </div>
      </div>
    </th>
  );
}

function GridRowView({ row, n, cols }: { row: GridRow; n: number; cols: GridColumn[] }) {
  return (
    <tr className="group">
      <DocCell n={n} document={row.document} counterparty={row.counterparty} />
      {row.error ? (
        <td colSpan={cols.length} className="border-b bg-blocked-soft/40 px-3 py-2.5 align-top"><RowError error={row.error} /></td>
      ) : cols.map((c) => (
        <td key={c.key} className="border-r border-b p-0 align-top group-hover:bg-muted/25 last:border-r-0">
          <GridCellButton col={c} cell={row.cells?.[c.key]} document={row.document} />
        </td>
      ))}
    </tr>
  );
}

function RowError({ error, className }: { error: string; className?: string }) {
  return (
    <p className={cn('flex items-start gap-1.5 text-[12.5px] text-blocked', className)}>
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span>Nyaya Setu couldn’t review this document: <span className="text-blocked/80">{error}</span>. It is left out of the counts; rerun the grid to retry.</span>
    </p>
  );
}

function GridCellButton({ col, cell, document }: { col: GridColumn; cell?: GridCell; document: string }) {
  const { openEvidence } = useEvidence();
  const inner = <div className="px-3 py-2.5"><CellView col={col} cell={cell} dense /></div>;
  const hasTip = !!cell && !!(cell.evidence || cell.note || (cell.answer || '').length > 90 || cell.screen);
  const body = cell?.evidence ? (
    <button type="button" onClick={() => openEvidence(cell.evidence!)}
      aria-label={`${col.question}: ${cell.answer}. Open the source passage in ${document}`}
      className="relative block h-full w-full text-left outline-none hover:bg-primary/[0.04] focus-visible:bg-primary/[0.05] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      {inner}
    </button>
  ) : (
    <div className="relative h-full" tabIndex={hasTip ? 0 : undefined}>{inner}</div>
  );
  if (!hasTip || !cell) return body;
  return (
    <Tooltip delayDuration={350}>
      <TooltipTrigger asChild>{body}</TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-sm space-y-1.5 px-3 py-2.5 text-left">
        <p className="text-[11px] opacity-70">{col.question}</p>
        <p className="text-[12.5px] leading-snug">{cell.answer}</p>
        {cell.note && <p className="border-l-2 border-current/30 pl-2 text-[12px] leading-snug opacity-90">{cell.note}</p>}
        {cell.screen ? (
          <p className="text-[11px] opacity-70">Fast screen · p(yes) {typeof cell.p === 'number' ? `${Math.round(cell.p * 100)}%` : '–'} · no quote attached. Confirm with a full review</p>
        ) : cell.evidence ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <VerifiedMark verified={cell.verified} match={cell.verified ? 'exact' : 'unverified'} compact />
            {cell.locator && <span className="font-mono text-[11px] opacity-80">{cell.locator}</span>}
            <span className="text-[11px] opacity-70">· click to open the passage</span>
          </div>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

export function YesNoPill({ yn }: { yn: 'yes' | 'no' }) {
  return (
    <span className={cn('inline-flex h-[18px] items-center rounded px-1.5 text-[11px] font-semibold tracking-wide',
      yn === 'yes' ? 'bg-primary/10 text-primary ring-1 ring-inset ring-primary/20' : 'bg-muted text-muted-foreground ring-1 ring-inset ring-border')}>
      {yn === 'yes' ? 'Yes' : 'No'}
    </span>
  );
}

/** Cell content, shared by the grid and the mobile cards. */
export function CellView({ col, cell, dense }: { col: GridColumn; cell?: GridCell; dense?: boolean }) {
  if (!cell || !cell.answer || cell.answer === '—' || cell.answer === '-') return <span className="text-[12px] text-muted-foreground/50" aria-label="None">–</span>;
  if (isNotAddressed(cell.answer)) {
    return (
      <div className="space-y-1">
        <span className="text-[12px] italic text-muted-foreground/70">Not addressed</span>
        {cell.note && <p className={cn('text-xs leading-snug text-muted-foreground/80', dense && 'line-clamp-2')}>{cell.note}</p>}
      </div>
    );
  }

  if (cell.screen) {
    const p = typeof cell.p === 'number' ? Math.max(0, Math.min(1, cell.p)) : null;
    const { yn } = splitYesNo(cell.answer);
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          {yn ? <YesNoPill yn={yn} /> : <span>{cell.answer}</span>}
          <span className="rounded border border-dashed px-1 text-[11px] uppercase tracking-wide text-muted-foreground">screen</span>
        </div>
        {p !== null && (
          <div className="flex items-center gap-2" aria-label={`Screen probability of yes: ${Math.round(p * 100)}%`}>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-foreground/45" style={{ width: `${p * 100}%` }} /></div>
            <span className="w-8 text-right font-mono text-[11px] text-muted-foreground">{Math.round(p * 100)}%</span>
          </div>
        )}
      </div>
    );
  }

  const { yn, rest } = col.type === 'yes_no' ? splitYesNo(cell.answer) : { yn: null, rest: cell.answer };
  return (
    <div className="space-y-1.5">
      <div className={cn('leading-snug', dense && 'line-clamp-3')}>
        {yn && <YesNoPill yn={yn} />}
        {rest && <span className={cn(yn && 'ml-1.5 text-[12.5px] text-muted-foreground')}>{rest}</span>}
      </div>
      {cell.note && <p className={cn('text-xs leading-snug text-muted-foreground', dense && 'line-clamp-2')}>{cell.note}</p>}
      {cell.evidence && (
        <div className="flex min-w-0 items-center gap-1.5">
          {cell.verified
            ? <ShieldCheck className="size-3 shrink-0 text-ok" aria-label="Verified against source" />
            : <ShieldAlert className="size-3 shrink-0 text-blocked" aria-label="Not verified against source" />}
          {!cell.verified && <span className="shrink-0 text-[11px] font-medium text-blocked">Not verified</span>}
          {cell.locator && <span className="truncate font-mono text-[11px] text-muted-foreground" title={cell.locator}>{cell.locator}</span>}
        </div>
      )}
    </div>
  );
}

function ColumnHeader({ col, index, rows, value, onChange }: { col: GridColumn; index: number; rows: GridRow[]; value?: string; onChange: (v: string | null) => void }) {
  const buckets = React.useMemo(() => bucketsFor(col, rows), [col, rows]);
  return (
    <div className="flex items-start gap-1.5">
      <span className="mt-px shrink-0 font-mono text-[11px] text-muted-foreground/70">{colLetter(index)}</span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-3 text-[12.5px] leading-snug font-medium text-foreground" title={col.question}>{col.question}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{TYPE_LABEL[col.type]}</p>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Filter by answer: ${col.question}`}
            className={cn('-mr-1 inline-flex h-6 shrink-0 items-center gap-0.5 rounded px-1 text-muted-foreground hover:bg-background hover:text-foreground data-[state=open]:bg-background',
              value && 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary')}>
            <ListFilter className="size-3.5" />{value ? <span className="max-w-16 truncate text-[11px] font-medium">{value}</span> : <ChevronDown className="size-3" />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="bottom" align="end" className="w-56">
          <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Show only rows where the answer is</DropdownMenuLabel>
          {buckets.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No answers yet</p>}
          {buckets.map((b) => (
            <DropdownMenuItem key={b.value} onSelect={() => onChange(value === b.value ? null : b.value)} className="text-[13px]">
              <span className="grid size-4 place-items-center">{value === b.value && <Check className="size-3.5" />}</span>
              <span className="flex-1">{b.value}</span>
              <span className="font-mono text-[11px] text-muted-foreground">{b.count}</span>
            </DropdownMenuItem>
          ))}
          {value && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onChange(null)} className="text-[13px]"><X className="size-3.5" />Clear filter</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function FilterChips({ cols, filters, setFilters }: { cols: GridColumn[]; filters: Filters; setFilters: (f: Filters) => void }) {
  const entries = Object.entries(filters);
  if (!entries.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <ListFilter className="size-3.5 text-muted-foreground" />
      {entries.map(([k, v]) => {
        const i = cols.findIndex((c) => c.key === k);
        return (
          <button key={k} type="button" onClick={() => { const n = { ...filters }; delete n[k]; setFilters(n); }}
            className="inline-flex max-w-[320px] items-center gap-1 rounded-full border border-primary/25 bg-primary/5 py-0.5 pr-1.5 pl-2 text-xs text-primary hover:bg-primary/10">
            <span className="font-mono">{colLetter(i)}</span><span className="truncate">{cols[i]?.question}</span><span className="font-medium">= {v}</span><X className="size-3" />
          </button>
        );
      })}
      <button type="button" onClick={() => setFilters({})} className="text-xs text-muted-foreground hover:text-foreground">Clear all</button>
    </div>
  );
}

