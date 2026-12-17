'use client';
// Work Product: shared labels, status pills, verification bar and download helper.
import * as React from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { Pill } from '@/components/os/ui';
import type { WorkProductRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { KIND_LABEL } from '@/lib/os/work-kinds';
import { toast } from 'sonner';
import { terms } from '@/lib/os/country';

export { KIND_LABEL } from '@/lib/os/work-kinds';
export const kindLabel = (k: string) => KIND_LABEL[k] || k.replace(/_/g, ' ');

export const WP_STATUS: Record<WorkProductRecord['status'], { label: string; tone: 'ok' | 'run' | 'judgment' | 'muted' | 'primary' }> = {
  draft: { label: 'Draft', tone: 'muted' },
  in_review: { label: 'In review', tone: 'judgment' },
  approved: { label: 'Approved', tone: 'ok' },
  delivered: { label: 'Delivered', tone: 'primary' },
  superseded: { label: 'Superseded', tone: 'muted' },
};

/** Review, approval and delivery get a coloured pill; the everyday states
 *  (draft, superseded) are said quietly so the ones that matter stand out. */
export function StatusPill({ status }: { status: WorkProductRecord['status'] }) {
  const m = WP_STATUS[status] || WP_STATUS.draft;
  if (m.tone === 'muted') return <span className="text-[12.5px] whitespace-nowrap text-muted-foreground">{m.label}</span>;
  return <Pill tone={m.tone}>{m.label}</Pill>;
}

export function VerifyBar({ verified, total, className, showText = true }: { verified: number; total: number; className?: string; showText?: boolean }) {
  if (!total) return <span className={cn('text-xs text-muted-foreground/50', className)} title="No source citations"><span aria-hidden>–</span><span className="sr-only">No citations</span></span>;
  const pct = Math.round((verified / total) * 100);
  const all = verified === total;
  return (
    <span className={cn('inline-flex items-center gap-2', className)} title={`${verified} of ${total} citations resolve to the source`}>
      <span className="relative inline-block h-1 w-12 overflow-hidden rounded-full bg-muted">
        <span className={cn('absolute inset-y-0 left-0 rounded-full', all ? 'bg-ok' : 'bg-judgment')} style={{ width: `${Math.max(4, pct)}%` }} />
      </span>
      {showText && (
        <span className={cn('inline-flex items-center gap-1 text-[12px] font-medium nums', all ? 'text-ok' : 'text-judgment')}>
          {all ? <ShieldCheck className="size-3" aria-hidden /> : <ShieldAlert className="size-3" aria-hidden />}{verified}/{total}
        </span>
      )}
    </span>
  );
}

export function hasRows(wp: Pick<WorkProductRecord, 'data'>) {
  return Array.isArray(wp.data?.rows) && wp.data.rows.length > 0;
}

/** Download through the audited export route (Bearer auth → blob → save). */
export async function downloadWorkProduct(wp: WorkProductRecord, format: 'docx' | 'pdf' | 'pptx' | 'xlsx' | 'csv' | 'md') {
  const label = { docx: 'Word file', pdf: 'PDF', pptx: 'briefing deck', xlsx: 'workbook', csv: 'CSV', md: 'Markdown' }[format];
  const busy = toast.loading(`Preparing the ${label}…`);
  try {
    const res = await fetch(`/api/os/work-products/${wp.id}?format=${format}`, { headers: { Authorization: `Bearer ${pb().authStore.token}` } });
    if (!res.ok) {
      const t = await res.text();
      let msg = `Export failed (${res.status})`;
      try { msg = JSON.parse(t).error || msg; } catch {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const name = cd.match(/filename="([^"]+)"/)?.[1] || `${wp.title}.${format}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast.success(`Exported ${name}`, { id: busy, description: `The export is recorded in the ${terms().matter} audit trail.` });
  } catch (e: any) {
    toast.error(e?.message || 'Export failed', { id: busy });
  }
}
