'use client';
// Calendar: the lawyer's day and week at a glance (LAWYER-WORKFLOW-PLAN.md
// section 11). Hearings and deadlines on their matters, their tasks and their
// own Google or Outlook events, with clashes flagged. Partners can switch to
// the firm view, where colleagues' own events show only as busy. Drawn by the
// ReUI event calendar (components/os/calendar/event-calendar-view.tsx).
import * as React from 'react';
import Link from 'next/link';
import { CalendarDays, Plus, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useUser } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import type { CalItem } from '@/lib/os/calendar';
import { useWorkflow } from '@/components/os/features';
import { useShellData } from '@/components/os/shell/shell-data';
import { EmptyState, PageHeader, Segmented } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ItemSheet } from '@/components/os/calendar/item-sheet';
import { AddDateDialog } from '@/components/os/calendar/add-date';
import { CalendarSurface } from '@/components/os/calendar/event-calendar-view';
import { clashIds, fmtDay, rangeFor, recordId, useCalendar } from '@/components/os/calendar/shared';
import { terms } from '@/lib/os/country';

const pad = (n: number) => String(n).padStart(2, '0');

export default function CalendarPage() {
  const wf = useWorkflow();
  const user = useUser();
  const { matters } = useShellData();
  // Phones start on the agenda list; decided once in the browser, before the calendar mounts.
  const [initialView, setInitialView] = React.useState<'week' | 'agenda' | null>(null);
  React.useEffect(() => { setInitialView(window.matchMedia('(max-width: 767px)').matches ? 'agenda' : 'week'); }, []);
  const [range, setRange] = React.useState(() => rangeFor('week', new Date()));
  const [scope, setScope] = React.useState<'mine' | 'firm'>('mine');
  const [hearingsOnly, setHearingsOnly] = React.useState(false);
  const [matter, setMatter] = React.useState('all');
  const [open, setOpen] = React.useState<CalItem | null>(null);
  // undefined: closed; null: open on today; a date: open on that slot.
  const [adding, setAdding] = React.useState<Date | null | undefined>(undefined);

  const canFirm = user?.role === 'partner' || user?.role === 'admin';
  const { data, error, loading, reload } = useCalendar(range, { view: canFirm ? scope : 'mine', matter: matter === 'all' ? undefined : matter, enabled: wf.calendar });
  const items = React.useMemo(() => (data?.items || []).filter((i) => !hearingsOnly || i.kind === 'hearing'), [data, hearingsOnly]);
  const clashes = React.useMemo(() => data?.clashes || [], [data]);
  const clash = React.useMemo(() => clashIds(clashes), [clashes]);
  const byId = React.useMemo(() => new Map((data?.items || []).map((i) => [i.id, i])), [data]);
  const onRange = React.useCallback((r: { from: Date; to: Date }) => {
    setRange((cur) => (cur.from.getTime() === r.from.getTime() && cur.to.getTime() === r.to.getTime() ? cur : r));
  }, []);
  const onMove = React.useCallback(async (i: CalItem, u: { start: Date; allDay: boolean }) => {
    const due = u.allDay ? `${u.start.getFullYear()}-${pad(u.start.getMonth() + 1)}-${pad(u.start.getDate())}` : u.start.toISOString();
    try {
      await osApi(`/deadlines/${recordId(i)}`, { method: 'PATCH', json: { action: 'edit', due } });
      toast.success('Date moved', { description: `${i.title}: ${fmtDay(u.start, { weekday: 'short', month: 'short', day: 'numeric' })}` });
    } catch (e: any) {
      toast.error('Not moved', { description: e?.message });
    }
    void reload();
  }, [reload]);

  if (!wf.loading && !wf.calendar) {
    return (
      <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
        <PageHeader title="Calendar" />
        <EmptyState icon={<CalendarDays />} title="The calendar is off for your firm" body="An admin can turn it on in Admin, Model governance." />
      </div>
    );
  }

  // A clash with itself is a weekend date; say it once.
  const clashLines = clashes.map((c) => ({ c, a: byId.get(c.a) })).filter((x) => x.a);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-16 md:px-10 md:pt-12">
      <PageHeader title="Calendar"
        actions={<Button size="sm" onClick={() => setAdding(null)} disabled={!matters.length}><Plus />Add hearing</Button>}>
        <div className="flex flex-wrap items-center gap-2">
          {canFirm && <Segmented label="Whose calendar" value={scope} onChange={setScope} options={[['mine', 'Mine'], ['firm', 'Firm']]} />}
          <Select value={matter} onValueChange={setMatter}>
            <SelectTrigger size="sm" className="h-8 max-w-[220px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All my {terms().matters}</SelectItem>
              {matters.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <label className="inline-flex h-8 items-center gap-2 px-1 text-[13px] text-muted-foreground">
            <Switch checked={hearingsOnly} onCheckedChange={setHearingsOnly} aria-label="Hearings only" />Hearings only
          </label>
        </div>
      </PageHeader>

      {data && !data.connected.calendar && (
        <p className="mb-4 text-[13px] text-muted-foreground">
          <Link href="/settings#mail" className="font-medium text-primary hover:underline">Connect Google or Outlook</Link> to see your own events here.
        </p>
      )}
      {data?.connected.status === 'needs_reconnect' && (
        <p className="mb-4 text-[13px] text-blocked">Your calendar connection stopped working. <Link href="/settings#mail" className="font-medium underline">Connect again</Link>.</p>
      )}
      {clashLines.length > 0 && (
        <div className="mb-5 space-y-1 rounded-xl border border-blocked/30 bg-blocked/[0.05] px-4 py-3" role="status">
          {clashLines.slice(0, 5).map(({ c, a }, n) => (
            <button key={n} type="button" onClick={() => setOpen(a!)} className="flex w-full items-start gap-2 text-left text-[13px] text-blocked hover:underline">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{c.reason}: {a!.title}, {fmtDay(new Date(a!.start), { weekday: 'short', month: 'short', day: 'numeric' })}</span>
            </button>
          ))}
          {clashLines.length > 5 && <p className="pl-5 text-[12.5px] text-blocked/80">and {clashLines.length - 5} more</p>}
        </div>
      )}
      {error && <p className="mb-4 text-[13px] text-blocked">{error} <button type="button" className="underline" onClick={() => reload()}>Retry</button></p>}

      {!initialView || (loading && !data) ? (
        <div className="h-[60dvh] animate-pulse rounded-xl bg-muted/60" aria-busy="true" aria-label="Loading" />
      ) : (
        <CalendarSurface items={items} clash={clash} defaultView={initialView} onOpen={setOpen} onRange={onRange} onMove={onMove}
          onSlot={(start) => { if (matters.length) setAdding(start); }} />
      )}

      <ItemSheet item={open} clashes={clashes} canWrite={!!data?.connected.write} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); void reload(); }} />
      <AddDateDialog open={adding !== undefined} onOpenChange={(o) => { if (!o) setAdding(undefined); }} defaultMatter={matter === 'all' ? undefined : matter} defaultDay={adding || undefined} onAdded={() => void reload()} />
    </div>
  );
}
