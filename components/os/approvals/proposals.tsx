'use client';
// Proposed updates: what Nyaya Setu suggests from an email, hearing notes, the
// calendar or a closure. Nothing changes until a lawyer approves; the lawyer
// can correct the date, title, kind or owner first (lib/os/proposals.ts).
import * as React from 'react';
import Link from 'next/link';
import { Check, Loader2, Mail, Gavel, CalendarDays, Archive, X, Quote } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { useDirectory } from '@/lib/os/hooks';
import { relTime } from '@/lib/os/format';
import { NATIVE_SELECT, Pill } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { MatterRecord, ProposalRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';

const SOURCE: Record<string, { label: string; icon: React.ReactNode }> = {
  email: { label: 'From an email', icon: <Mail className="size-3.5" /> },
  hearing_note: { label: 'From hearing notes', icon: <Gavel className="size-3.5" /> },
  calendar: { label: 'From your calendar', icon: <CalendarDays className="size-3.5" /> },
  closure: { label: 'From the closure', icon: <Archive className="size-3.5" /> },
  voice: { label: 'From a call with Nyaya Setu', icon: <Mail className="size-3.5" /> },
  system: { label: 'From Nyaya Setu', icon: <Mail className="size-3.5" /> },
};

/** "2026-11-14T05:00:00.000Z" -> value for <input type=datetime-local> or date. */
const toLocalInput = (iso: string, dateOnly: boolean) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  if (dateOnly) return d.toISOString().slice(0, 10);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function ProposalCard({ proposal: p, matter, team, compact }: { proposal: ProposalRecord; matter?: MatterRecord; team?: string[]; compact?: boolean }) {
  const dir = useDirectory();
  const isDate = p.change === 'add_deadline' || p.change === 'update_deadline';
  const isTask = p.change === 'add_task';
  // A plain date ("2026-10-20") is a day, not midnight UTC: shown and edited as a date.
  const dateOnly = !!p.payload?.all_day || /^\d{4}-\d{2}-\d{2}$/.test(String(p.payload?.due || ''));
  const [title, setTitle] = React.useState<string>(String(p.payload?.title || ''));
  const [due, setDue] = React.useState(toLocalInput(String(p.payload?.due || ''), dateOnly || isTask));
  const [assignee, setAssignee] = React.useState<string>(String(p.payload?.assignee || ''));
  const [busy, setBusy] = React.useState<'' | 'approve' | 'reject'>('');
  const src = SOURCE[p.source_kind] || SOURCE.system;
  const decided = p.status !== 'pending';
  const people = (team || matter?.team || []).map((id) => dir.byId?.(id)).filter(Boolean) as { id: string; name: string }[];

  const act = async (action: 'approve' | 'reject') => {
    setBusy(action);
    try {
      const edits: Record<string, string> = {};
      if ((isDate || isTask) && title && title !== p.payload?.title) edits.title = title;
      if ((isDate || isTask) && due && due !== toLocalInput(String(p.payload?.due || ''), dateOnly || isTask)) edits.due = /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : new Date(due).toISOString();
      if (isTask && assignee !== String(p.payload?.assignee || '')) edits.assignee = assignee;
      await osApi(`/proposals/${p.id}`, { method: 'POST', json: { action, ...(action === 'approve' && Object.keys(edits).length ? { edits } : {}) } });
      toast.success(action === 'approve' ? 'Approved' : 'Declined', { description: action === 'approve' ? 'Applied and recorded in the audit trail.' : undefined });
    } catch (e: any) {
      toast.error(e?.message || 'Could not save');
    } finally { setBusy(''); }
  };

  return (
    <div className={cn('rounded-xl border bg-card', compact ? 'p-4' : 'p-5')}>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">{src.icon}{src.label}</span>
        {matter && <><span aria-hidden>·</span><Link href={`/matters/${matter.id}`} className="truncate hover:text-foreground hover:underline">{matter.name}</Link></>}
        <span aria-hidden>·</span><span>{relTime(p.created)}</span>
        {p.confidence > 0 && p.confidence < 0.6 && <Pill tone="judgment">Check carefully</Pill>}
        {decided && <Pill tone={p.status === 'approved' ? 'ok' : p.status === 'failed' ? 'blocked' : 'muted'}>{p.status}</Pill>}
      </div>
      <p className="mt-2 text-[14.5px] font-medium leading-snug">{p.title}</p>
      {p.rationale && <p className="mt-1 text-[13px] text-muted-foreground">{p.rationale}</p>}
      {(p.evidence || []).filter((e) => e.quote).map((e, i) => (
        <blockquote key={i} className="mt-2 flex gap-2 rounded-lg bg-foreground/[0.03] px-3 py-2 text-[13px] leading-relaxed">
          <Quote className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span className="whitespace-pre-wrap">{e.quote}</span>
          {(e as any).verified === false && <span className="ml-auto shrink-0 text-[11.5px] text-judgment">not found word for word</span>}
        </blockquote>
      ))}
      {!decided && (isDate || isTask) && (
        // In a narrow column (compact) the title gets its own row so it is never cut down to a fragment.
        <div className={cn('mt-3 grid gap-2', compact ? 'grid-cols-[auto_minmax(0,1fr)]' : 'sm:grid-cols-[minmax(0,1fr)_auto_auto]')}>
          <Input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} className={cn('h-9', compact && 'col-span-full')} />
          <Input aria-label={isTask ? 'Due' : 'Date'} type={dateOnly || isTask ? 'date' : 'datetime-local'} value={due} onChange={(e) => setDue(e.target.value)} className={cn('h-9', compact ? (dateOnly || isTask ? 'w-44' : 'w-60') : cn('w-full', dateOnly || isTask ? 'sm:w-44' : 'sm:w-60'))} />
          {isTask && (
            <select aria-label="Owner" value={assignee} onChange={(e) => setAssignee(e.target.value)} className={NATIVE_SELECT}>
              <option value="">No owner yet</option>
              {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
        </div>
      )}
      {p.status === 'failed' && p.error && <p className="mt-2 text-[12.5px] text-blocked">{p.error}</p>}
      {!decided && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => act('approve')} disabled={!!busy || (isDate && !due)}>{busy === 'approve' ? <Loader2 className="animate-spin" /> : <Check />}Approve</Button>
          <Button size="sm" variant="outline" onClick={() => act('reject')} disabled={!!busy}>{busy === 'reject' ? <Loader2 className="animate-spin" /> : <X />}Decline</Button>
          {isDate && !due && <span className="self-center text-[12.5px] text-muted-foreground">Set the date to approve.</span>}
        </div>
      )}
    </div>
  );
}
