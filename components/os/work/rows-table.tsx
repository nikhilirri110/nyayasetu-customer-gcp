'use client';
// Table view for tabular work product (consent matrix, issue register, tabular
// review). Sortable; every clause opens its evidence in the drawer.
import * as React from 'react';
import { ArrowDown, ArrowUp, ShieldCheck } from 'lucide-react';
import { useEvidence } from '@/components/os/evidence-drawer';
import { SeverityBadge, Pill } from '@/components/os/ui';
import type { WorkProductRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';

type Col = { key: string; label: string; get: (r: any) => any; render?: (r: any) => React.ReactNode; className?: string };

const SEV = { high: 0, medium: 1, low: 2 } as Record<string, number>;
const Dash = () => <span className="text-muted-foreground/50"><span aria-hidden>–</span><span className="sr-only">None</span></span>;

function ClauseButton({ section, evidence, verified }: { section: string; evidence?: string; verified?: boolean }) {
  const { openEvidence } = useEvidence();
  if (!evidence) return <span className="font-mono text-xs">{section || <Dash />}</span>;
  return (
    <button onClick={(e) => { e.stopPropagation(); openEvidence(evidence); }}
      className="inline-flex items-center gap-1 rounded border border-primary/25 bg-primary/5 px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-primary hover:bg-primary/10"
      title="Show the source clause">
      {verified && <ShieldCheck className="size-3" />}{section || 'Source'}
    </button>
  );
}

function statusTone(s: string): 'ok' | 'judgment' | 'muted' | 'run' {
  const x = s.toLowerCase();
  if (x.includes('judgment')) return 'judgment';
  if (x.includes('decided') || x.includes('resolved') || x.includes('accepted')) return 'ok';
  if (x.includes('open')) return 'run';
  return 'muted';
}

function columnsFor(wp: WorkProductRecord): Col[] {
  if (wp.kind === 'consent_matrix') {
    return [
      { key: 'n', label: '#', get: (r) => r.__n, className: 'w-10 font-mono text-xs text-muted-foreground' },
      { key: 'counterparty', label: 'Counterparty', get: (r) => r.counterparty, className: 'font-medium' },
      { key: 'agreement', label: 'Agreement', get: (r) => r.agreement, className: 'text-muted-foreground' },
      { key: 'section', label: 'Clause', get: (r) => r.section, render: (r) => <ClauseButton section={r.section} evidence={r.evidence} verified={r.verified} /> },
      { key: 'requirement', label: 'Requirement', get: (r) => r.requirement },
      { key: 'severity', label: 'Severity', get: (r) => SEV[r.severity] ?? 9, render: (r) => r.severity ? <SeverityBadge severity={r.severity} /> : <Dash /> },
      { key: 'action', label: 'Next action', get: (r) => r.action, className: 'min-w-[220px] text-muted-foreground' },
      { key: 'status', label: 'Status', get: (r) => r.status, render: (r) => r.status ? <Pill tone={statusTone(r.status)}>{humanKey(r.status)}</Pill> : <Dash /> },
    ];
  }
  if (wp.kind === 'issue_register') {
    return [
      { key: 'ref', label: 'Ref', get: (r) => r.ref, className: 'font-mono text-xs text-muted-foreground whitespace-nowrap' },
      { key: 'severity', label: 'Severity', get: (r) => SEV[r.severity] ?? 9, render: (r) => r.severity ? <SeverityBadge severity={r.severity} /> : <Dash /> },
      { key: 'title', label: 'Issue', get: (r) => r.title, className: 'min-w-[260px] font-medium' },
      { key: 'topic', label: 'Topic', get: (r) => r.topic, className: 'text-muted-foreground whitespace-nowrap' },
      { key: 'document', label: 'Document', get: (r) => r.document, className: 'text-muted-foreground' },
      { key: 'section', label: 'Clause', get: (r) => r.section, render: (r) => <ClauseButton section={r.section} evidence={r.evidence} verified={r.verified} /> },
      { key: 'consent_required', label: 'Consent', get: (r) => r.consent_required, className: 'whitespace-nowrap' },
      { key: 'status', label: 'Status', get: (r) => r.status, render: (r) => r.status ? <Pill tone={statusTone(String(r.status))}>{humanKey(r.status)}</Pill> : <Dash /> },
    ];
  }
  if (Array.isArray(wp.data?.columns)) {
    const cols: any[] = wp.data.columns;
    return [
      { key: 'document', label: 'Document', get: (r) => r.document, className: 'min-w-[240px] font-medium' },
      ...cols.map((c) => ({
        key: c.key, label: c.label || c.question || c.name || humanKey(c.key), get: (r: any) => r.cells?.[c.key]?.answer || '',
        render: (r: any) => {
          const x = r.cells?.[c.key] || {};
          // The source chip sits beside a short answer and drops below a long one, so the answer keeps the cell's width.
          return <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1.5">{x.answer || <Dash />}{x.evidence && <ClauseButton section="§" evidence={x.evidence} verified={x.verified} />}</span>;
        },
        className: 'min-w-[180px]',
      })),
    ];
  }
  const first = wp.data?.rows?.[0] || {};
  return Object.keys(first).filter((k) => typeof first[k] !== 'object' && k !== 'evidence' && k !== 'issue').map((k) => ({ key: k, label: humanKey(k), get: (r: any) => r[k] }));
}

/** "change_of_control_triggers" reads as "Change of control triggers". */
const humanKey = (k: string) => { const s = String(k || '').replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };

export function RowsTable({ wp }: { wp: WorkProductRecord }) {
  const cols = React.useMemo(() => columnsFor(wp), [wp]);
  const [sort, setSort] = React.useState<{ key: string; dir: 1 | -1 } | null>(null);
  const rows = React.useMemo(() => {
    const base = (wp.data?.rows || []).map((r: any, i: number) => ({ ...r, __n: i + 1 }));
    if (!sort) return base;
    const col = cols.find((c) => c.key === sort.key);
    if (!col) return base;
    return [...base].sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * sort.dir;
      return String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }) * sort.dir;
    });
  }, [wp.data, sort, cols]);

  const toggle = (key: string) => setSort((s) => (s?.key === key ? (s.dir === 1 ? { key, dir: -1 } : null) : { key, dir: 1 }));

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b">
            {cols.map((c) => {
              // A review question as a header reads as a sentence, wrapped, not as one long uppercase line.
              const long = String(c.label).length > 28;
              return (
                <th key={c.key} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} className="px-3.5 py-2.5 text-left align-bottom first:pl-5 last:pr-5">
                  <button onClick={() => toggle(c.key)} className={cn('inline-flex items-center gap-1 rounded-sm text-left font-medium text-muted-foreground transition-colors hover:text-foreground',
                    long ? 'max-w-[36ch] text-[12px] leading-snug' : 'text-[11px] uppercase tracking-[0.06em] whitespace-nowrap')}>
                    {c.label}
                    {sort?.key === c.key && (sort.dir === 1 ? <ArrowUp className="size-3 shrink-0" /> : <ArrowDown className="size-3 shrink-0" />)}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r: any, i: number) => (
            <tr key={r.issue || r.ref || i} className="row-hover align-top">
              {cols.map((c) => <td key={c.key} className={cn('px-3.5 py-3.5 leading-5 first:pl-5 last:pr-5', c.className)}>{c.render ? c.render(r) : String(c.get(r) ?? '') || <Dash />}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
