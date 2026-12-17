'use client';
// Evaluations: benchmark runs recorded by Nyaya Setu's evaluation harness.
import { FlaskConical } from 'lucide-react';
import { EmptyState, Panel, Stat } from '@/components/os/ui';
import { useLiveList } from '@/lib/os/hooks';
import { shortDate } from '@/lib/os/format';
import type { EvaluationRecord } from '@/lib/os/types';
import { ErrorNote, Lede, Mono, TableSkeleton, noDash } from './shared';

function fmt(v: number | string) {
  if (typeof v !== 'number') return String(v);
  if (v > 0 && v <= 1 && !Number.isInteger(v)) return `${(v * 100).toFixed(1)}%`;
  return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/** "presence_f1" → "Presence f1": metric keys read in sentence case. */
const metricLabel = (k: string) => { const s = k.replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };

export function Evaluations() {
  const { items, loading, error } = useLiveList<EvaluationRecord>('evaluations', { sort: '-run_at,-created' });
  return (
    <div className="space-y-10">
      <Lede>Benchmarks on legal workflows, per dataset and exact model id.</Lede>
      {error ? <ErrorNote message={error} /> : loading ? <TableSkeleton rows={3} /> : !items.length ? (
        <EmptyState icon={<FlaskConical strokeWidth={1.5} />} title="No evaluation runs yet" body="Each benchmark run shows its dataset, model and metrics here." />
      ) : (
        <div className="space-y-6">
          {items.map((e) => {
            const metrics = Object.entries(e.metrics || {});
            return (
              <Panel key={e.id}>
                <header className="border-b px-5 py-4 sm:px-6">
                  <h3 className="text-[15px] font-medium">{noDash(e.name)}</h3>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                    {noDash(e.dataset)} · <Mono className="text-[11.5px]">{e.model}</Mono>{(e.run_at || e.created) && <> · {shortDate(e.run_at || e.created)}</>}
                  </p>
                </header>
                {metrics.length ? (
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-5 px-5 py-5 sm:grid-cols-3 sm:px-6 lg:grid-cols-5">
                    {metrics.map(([k, v]) => (
                      <div key={k} className="min-w-0">
                        <dt className="text-[12.5px] leading-snug text-muted-foreground">{metricLabel(k)}</dt>
                        <dd className="mt-1 text-xl font-semibold tracking-[-0.02em] nums">{fmt(v)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : <p className="px-5 py-4 text-[13px] text-muted-foreground sm:px-6">No metrics recorded.</p>}
                {e.notes && <p className="border-t px-5 py-3.5 text-xs leading-relaxed text-muted-foreground sm:px-6">{noDash(e.notes)}</p>}
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
