'use client';
// Playbook positions, editable inline: topic / preferred / fallback / escalate-if / severity.
// Desktop: a dense table. Phone: one stacked block per position.
import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { SeverityBadge } from '@/components/os/ui';
import { cn } from '@/lib/utils';

export type Position = { topic: string; preferred: string; fallback: string; escalate: string; severity: 'high' | 'medium' | 'low' };

export const blankPosition = (): Position => ({ topic: '', preferred: '', fallback: '', escalate: '', severity: 'medium' });

const COLS: { key: keyof Position; label: string; width: string }[] = [
  { key: 'topic', label: 'Topic', width: 'w-[17%]' },
  { key: 'preferred', label: 'Preferred', width: 'w-[23%]' },
  { key: 'fallback', label: 'Fallback', width: 'w-[23%]' },
  { key: 'escalate', label: 'Escalate if', width: 'w-[25%]' },
];

function Cell({ value, onChange, label, readOnly, strong }: { value: string; onChange: (v: string) => void; label: string; readOnly?: boolean; strong?: boolean }) {
  if (readOnly) return <p className={cn('whitespace-pre-line', strong && 'font-medium')}>{value || <span className="text-muted-foreground/50">–</span>}</p>;
  return (
    <textarea value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} rows={1}
      className={cn('block min-h-8 w-full resize-none rounded-md border border-transparent bg-transparent px-2 py-1.5 leading-[1.5] outline-none [field-sizing:content]',
        'hover:border-border focus:border-ring focus:bg-card focus:ring-2 focus:ring-ring/20', strong && 'font-medium')} />
  );
}

function SeverityControl({ value, onChange, readOnly }: { value: Position['severity']; onChange: (v: Position['severity']) => void; readOnly?: boolean }) {
  if (readOnly) return <SeverityBadge severity={value} />;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Position['severity'])} aria-label="Severity"
      className={cn('h-8 rounded-md border bg-card px-1.5 text-[13px] font-medium outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20',
        value === 'high' ? 'text-blocked' : value === 'medium' ? 'text-judgment' : 'text-muted-foreground')}>
      <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
    </select>
  );
}

export function PositionsTable({ rows, onChange, readOnly }: { rows: Position[]; onChange: (rows: Position[]) => void; readOnly?: boolean }) {
  const set = (i: number, patch: Partial<Position>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => onChange(rows.filter((_, j) => j !== i));
  const add = () => onChange([...rows, blankPosition()]);

  return (
    <div>
      {/* Desktop */}
      <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
        <table className="w-full table-fixed text-[13px]">
          <thead>
            <tr className="border-b text-left text-[11px] font-medium uppercase tracking-[0.07em] text-muted-foreground">
              {COLS.map((c) => <th key={c.key} className={cn('px-3.5 pt-3 pb-2.5 font-medium', c.width)}>{c.label}</th>)}
              <th className="w-[92px] px-3 pt-3 pb-2.5 font-medium">Severity</th>
              {!readOnly && <th className="w-10" aria-label="Actions" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {rows.map((r, i) => (
              <tr key={i} className="group align-top">
                {COLS.map((c) => (
                  <td key={c.key} className={cn(readOnly ? 'px-3.5 py-3.5' : 'px-1.5 py-2')}>
                    <Cell value={r[c.key] as string} onChange={(v) => set(i, { [c.key]: v })} label={`${c.label}, row ${i + 1}`} readOnly={readOnly} strong={c.key === 'topic'} />
                  </td>
                ))}
                <td className={cn(readOnly ? 'px-3 py-3.5' : 'px-2 py-2')}><SeverityControl value={r.severity} onChange={(v) => set(i, { severity: v })} readOnly={readOnly} /></td>
                {!readOnly && (
                  <td className="px-1 py-2">
                    <button onClick={() => remove(i)} aria-label={`Delete ${r.topic || `row ${i + 1}`}`}
                      className="rounded-md p-1.5 text-muted-foreground opacity-100 transition-opacity hover:bg-blocked-soft hover:text-blocked focus-visible:opacity-100 group-focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100">
                      <Trash2 className="size-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">No positions</p>}
      </div>

      {/* Phone */}
      <ol className="space-y-2 md:hidden">
        {rows.map((r, i) => (
          <li key={i} className="rounded-xl border bg-card p-3 text-[13px]">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1"><Cell value={r.topic} onChange={(v) => set(i, { topic: v })} label="Topic" readOnly={readOnly} strong /></div>
              <SeverityControl value={r.severity} onChange={(v) => set(i, { severity: v })} readOnly={readOnly} />
              {!readOnly && <button onClick={() => remove(i)} aria-label="Delete position" className="rounded-md p-1.5 text-muted-foreground hover:text-blocked"><Trash2 className="size-3.5" /></button>}
            </div>
            {COLS.slice(1).map((c) => (
              <div key={c.key} className="mt-2">
                <p className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{c.label}</p>
                <Cell value={r[c.key] as string} onChange={(v) => set(i, { [c.key]: v })} label={c.label} readOnly={readOnly} />
              </div>
            ))}
          </li>
        ))}
      </ol>

      {!readOnly && (
        <button onClick={add} className="mt-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground">
          <Plus className="size-3.5" />Add position
        </button>
      )}
    </div>
  );
}
