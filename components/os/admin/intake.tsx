'use client';
// Firm intake: the provisioning questionnaire (read-only).
import * as React from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { EmptyState, Panel, SectionTitle } from '@/components/os/ui';
import { useLiveList } from '@/lib/os/hooks';
import { DataTable, ErrorNote, Lede, Mono, TableSkeleton } from './shared';

interface IntakeRow { id: string; section: string; field_id: string; question: string; required: string; value: string; allowed: string; variable: string; effect: string; seq?: number }

const isRequired = (r: IntakeRow) => /^y/i.test(r.required || '');
const isMissing = (r: IntakeRow) => isRequired(r) && !String(r.value || '').trim();

export function Intake() {
  const { items, loading, error } = useLiveList<IntakeRow>('firm_intake', { sort: 'seq' });
  const [onlyMissing, setOnlyMissing] = React.useState(false);
  const sections = React.useMemo(() => {
    const m = new Map<string, IntakeRow[]>();
    for (const r of items) m.set(r.section || 'Other', [...(m.get(r.section || 'Other') || []), r]);
    return Array.from(m.entries());
  }, [items]);
  const required = items.filter(isRequired);
  const missing = required.filter((r) => !String(r.value || '').trim());

  return (
    <div className="space-y-10">
      <Lede>Provisioning answers, each mapped to a variable and a policy effect.</Lede>

      {!loading && !error && items.length > 0 && (
        <Panel className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-start gap-3">
            {missing.length ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-judgment" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />}
            <div>
              <p className="text-[14px] font-medium">{missing.length ? `${missing.length} required field${missing.length === 1 ? '' : 's'} missing` : 'Every required field is answered'}</p>
              <p className="mt-0.5 text-[13px] text-muted-foreground nums">
                {required.length - missing.length} of {required.length} required · {items.length} fields in {sections.length} sections{missing.length ? '. Production provisioning waits for the rest.' : ''}
              </p>
            </div>
          </div>
          {(missing.length > 0 || onlyMissing) && (
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
              <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="size-4 accent-[var(--primary)]" />
              Missing only
            </label>
          )}
        </Panel>
      )}

      {error ? <ErrorNote message={error} /> : loading ? <TableSkeleton rows={8} /> : !items.length ? (
        <EmptyState title="No intake questionnaire loaded" body="Seed the firm workbook to see provisioning readiness." />
      ) : sections.map(([section, rows]) => {
        const shown = onlyMissing ? rows.filter(isMissing) : rows;
        if (!shown.length) return null;
        const miss = rows.filter(isMissing).length;
        return (
          <section key={section}>
            <SectionTitle action={miss ? <span className="text-xs text-judgment nums">{miss} missing</span> : <span className="text-xs text-muted-foreground">Complete</span>}>{section}</SectionTitle>
            <DataTable>
              <thead><tr><th>Field</th><th>Question</th><th>Value</th><th>Allowed values</th><th>Variable</th><th>Policy effect</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap"><Mono>{r.field_id}</Mono>{isRequired(r) && <div className="mt-0.5 text-[11.5px] text-muted-foreground">Required</div>}</td>
                    <td className="min-w-[220px] text-[13px] leading-relaxed">{r.question}</td>
                    <td className="min-w-[140px] text-[13px] leading-relaxed">{r.value ? r.value : <span className={isRequired(r) ? 'font-medium text-judgment' : 'text-muted-foreground/50'}>{isRequired(r) ? 'Missing' : '–'}</span>}</td>
                    <td className="min-w-[160px] text-xs leading-relaxed text-muted-foreground">{r.allowed}</td>
                    <td className="whitespace-nowrap"><Mono className="text-muted-foreground">{r.variable}</Mono></td>
                    <td className="min-w-[240px] text-xs leading-relaxed text-muted-foreground">{r.effect}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </section>
        );
      })}
    </div>
  );
}
