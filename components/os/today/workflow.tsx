'use client';
// Today, lawyer workflow additions: the day at a glance (calendar), the daily
// brief, and tasks. Each appears only when its firm switch is on and it has
// something to say (the brief card always offers "Brief me now").
import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { CalendarDays, Gavel, ListTodo, Loader2, Plus, Sparkles, TriangleAlert, Video } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useDirectory, useLiveList, useUser } from '@/lib/os/hooks';
import { relTime } from '@/lib/os/format';
import type { BriefRecord, TaskRecord } from '@/lib/os/types';
import type { CalItem } from '@/lib/os/calendar';
import { useWorkflow } from '@/components/os/features';
import { useShellData } from '@/components/os/shell/shell-data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { addDays, clashIds, fmtTime, itemDay, KIND_STYLE, KIND_TEXT, sameDay, startOfDay, useCalendar } from '@/components/os/calendar/shared';
import { Section, Quiet, SkeletonRows } from './sections';
import { cn } from '@/lib/utils';
import { FIELD_WIDTH } from '@/components/os/ui';

// ── At a glance ───────────────────────────────────────────────────────────

/** Today and tomorrow in one row, the next hearing and any clashes this week. */
export function AtAGlance({ now }: { now: number }) {
  const wf = useWorkflow();
  const [range] = React.useState(() => ({ from: startOfDay(new Date()), to: addDays(startOfDay(new Date()), 31) }));
  const { data } = useCalendar(range, { enabled: wf.calendar });
  if (!wf.calendar || !data) return null;
  const today = new Date(now);
  const tomorrow = addDays(today, 1);
  const live = data.items.filter((i) => i.kind !== 'busy' && !['met', 'missed', 'waived', 'done', 'cancelled'].includes(i.status || ''));
  const day = (d: Date) => live.filter((i) => sameDay(itemDay(i), d)).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
  const t0 = day(today), t1 = day(tomorrow);
  const next = live.filter((i) => i.kind === 'hearing' && Date.parse(i.start) > now).sort((a, b) => a.start.localeCompare(b.start))[0];
  const weekEnd = addDays(startOfDay(today), 7).getTime();
  const ids = clashIds(data.clashes);
  const weekClashes = data.clashes.filter((c) => { const a = data.items.find((i) => i.id === c.a); return a && Date.parse(a.start) < weekEnd; }).length;
  if (!t0.length && !t1.length && !next) return null;
  const days = next ? Math.max(0, Math.round((startOfDay(itemDay(next)).getTime() - startOfDay(today).getTime()) / 86400000)) : 0;
  return (
    <section aria-label="Your day at a glance" className="mt-8 animate-fade">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-3">
        <h2 className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground"><CalendarDays className="size-3.5" />At a glance</h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          {next && <span className="text-muted-foreground">Next hearing {days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}: <Link href={next.href || '/calendar'} className="font-medium text-foreground hover:underline">{next.matterName || next.title}</Link></span>}
          {weekClashes > 0 && <Link href="/calendar" className="inline-flex items-center gap-1 font-medium text-blocked hover:underline"><TriangleAlert className="size-3.5" />{weekClashes} clash{weekClashes === 1 ? '' : 'es'} this week</Link>}
          <Link href="/calendar" className="font-medium text-primary hover:underline">Calendar</Link>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <DayColumn label="Today" items={t0} clash={ids} />
        <DayColumn label="Tomorrow" items={t1} clash={ids} />
      </div>
    </section>
  );
}

function DayColumn({ label, items, clash }: { label: string; items: CalItem[]; clash: Set<string> }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card px-4 py-3">
      <div className="pb-1.5 text-[12.5px] font-medium text-muted-foreground">{label}</div>
      {!items.length ? <Quiet>Nothing scheduled.</Quiet> : (
        <ul className="space-y-1.5">
          {items.slice(0, 5).map((i) => (
            <li key={i.id} className="flex min-w-0 items-center gap-2.5 text-[13px]">
              <span className={cn('size-1.5 shrink-0 rounded-full', KIND_STYLE[i.kind].dot)} />
              <span className="w-[4.25rem] shrink-0 whitespace-nowrap text-muted-foreground nums">{i.allDay ? KIND_TEXT[i.kind] : fmtTime(i.start)}</span>
              <Link href={i.href || '/calendar'} className="min-w-0 flex-1 truncate hover:underline">
                {clash.has(i.id) && <TriangleAlert className="mr-1 inline size-3 -translate-y-px text-blocked" aria-label="Clash" />}
                <span className={cn(i.kind === 'hearing' && 'font-medium')}>{i.title}</span>
                {(i.matterName || i.court) && <span className="text-muted-foreground"> · {[i.matterName, i.court].filter(Boolean).join(', ')}</span>}
                {i.itemNo && <span className="font-medium nums"> · item {i.itemNo}</span>}
                {i.unconfirmed && <span className="text-judgment"> · unconfirmed</span>}
              </Link>
              {i.meetingUrl && <a href={i.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-primary hover:underline"><Video className="size-3.5" />Join</a>}
              {!i.meetingUrl && i.kind === 'hearing' && i.court && <Gavel className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
            </li>
          ))}
          {items.length > 5 && <li><Link href="/calendar" className="text-[12.5px] text-muted-foreground hover:text-foreground">{items.length - 5} more</Link></li>}
        </ul>
      )}
    </div>
  );
}

// ── Daily brief ───────────────────────────────────────────────────────────

export function BriefCard({ now }: { now: number }) {
  const wf = useWorkflow();
  const me = useUser();
  const briefs = useLiveList<BriefRecord>('briefs', { filter: me ? `user = "${me.id}"` : '', sort: '-created', limit: 1, enabled: wf.daily_brief && !!me });
  const [busy, setBusy] = React.useState(false);
  if (!wf.daily_brief) return null;
  const b = briefs.items[0];
  const run = async () => {
    setBusy(true);
    try { await osApi('/briefs', { method: 'POST', json: { kind: 'on_demand' } }); briefs.reload(); }
    catch (e: any) { toast.error('No brief this time', { description: e?.message }); }
    finally { setBusy(false); }
  };
  return (
    <Section id="today-brief" title="Your brief" icon={<Sparkles className="size-3.5 text-primary" />}
      action={<Link href="/settings#brief" className="text-[12.5px] text-muted-foreground hover:text-foreground">Brief settings</Link>}>
      {briefs.loading ? <SkeletonRows n={1} h="h-20" /> : (
        <div className="rounded-xl border bg-card px-5 py-4">
          {b ? (
            <>
              <p className="text-[14px] leading-6 text-pretty">{b.text}</p>
              {!!b.items?.length && (
                <ul className="mt-3 space-y-1 border-t border-line pt-3">
                  {b.items.slice(0, 8).map((i, n) => (
                    <li key={n} className="truncate text-[13px]">
                      <Link href={i.href} className="hover:underline">{i.when ? <span className="text-muted-foreground nums">{new Date(i.when.replace(' ', 'T')).toLocaleString(undefined, i.allDay || i.kind === 'task' ? { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · </span> : null}{i.title}</Link>
                      {i.note && <span className="text-muted-foreground"> · {i.note}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex items-center justify-between gap-3 text-[12px] text-muted-foreground">
                <span>{b.kind === 'evening' ? 'End-of-day brief' : b.kind === 'morning' ? 'Morning brief' : 'Brief'}, {relTime(b.created, Math.max(now, Date.parse(String(b.created).replace(' ', 'T')) || 0))}</span>
                <Button size="sm" variant="ghost" className="h-7" onClick={run} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{busy ? 'Writing' : 'Refresh'}</Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Quiet>Nyaya Setu can sum up what is due, what waits for you and what came in.</Quiet>
              <Button size="sm" onClick={run} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}{busy ? 'Writing your brief' : 'Brief me now'}</Button>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

// ── Tasks ─────────────────────────────────────────────────────────────────

const dueRank = (t: TaskRecord) => (t.due ? Date.parse(t.due.replace(' ', 'T')) : Number.MAX_SAFE_INTEGER);

export function TasksSection({ now }: { now: number }) {
  const me = useUser();
  const { matterById } = useShellData();
  const { byId } = useDirectory();
  const tasks = useLiveList<TaskRecord>('tasks', { filter: me ? `status = "open" && (assignee = "${me.id}" || created_by = "${me.id}")` : '', sort: 'due', enabled: !!me });
  const [adding, setAdding] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [due, setDue] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<Set<string>>(new Set());
  if (!me || tasks.loading) return null;
  const mine = tasks.items.filter((t) => t.assignee === me.id && !done.has(t.id)).sort((a, b) => dueRank(a) - dueRank(b));
  const delegated = tasks.items.filter((t) => t.created_by === me.id && t.assignee && t.assignee !== me.id).sort((a, b) => dueRank(a) - dueRank(b));
  if (!mine.length && !delegated.length && !adding) return null;

  const complete = async (t: TaskRecord) => {
    setDone((s) => new Set(s).add(t.id));
    try { await osApi(`/tasks/${t.id}`, { method: 'PATCH', json: { status: 'done' } }); toast.success('Task done', { description: t.title }); }
    catch (e: any) { setDone((s) => { const n = new Set(s); n.delete(t.id); return n; }); toast.error('Not changed', { description: e?.message }); }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) return;
    setBusy(true);
    try { await osApi('/tasks', { method: 'POST', json: { title: title.trim(), due } }); setTitle(''); setDue(''); setAdding(false); }
    catch (err: any) { toast.error('Not added', { description: err?.message }); }
    finally { setBusy(false); }
  };
  const row = (t: TaskRecord, own: boolean) => {
    const d = t.due ? new Date(t.due.replace(' ', 'T')) : null;
    const overdue = !!d && d.getTime() < now;
    const m = t.matter ? matterById(t.matter) : undefined;
    return (
      <li key={t.id} className="flex items-start gap-3 px-5 py-3">
        {own ? <Checkbox className="mt-0.5" aria-label={`Mark "${t.title}" done`} onCheckedChange={() => complete(t)} /> : <ListTodo className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] leading-5">{t.title}</div>
          <div className="truncate text-[12px] text-muted-foreground">
            {[!own && byId(t.assignee)?.name, m && <Link key="m" href={`/matters/${m.id}`} className="hover:underline">{m.name}</Link>].filter(Boolean).reduce<React.ReactNode[]>((acc, x, n) => (n ? [...acc, ' · ', x] : [x]), [])}
          </div>
        </div>
        {d && <span className={cn('shrink-0 text-[12px] nums', overdue ? 'font-medium text-blocked' : 'text-muted-foreground')}>{overdue ? 'Overdue' : sameDay(d, new Date(now)) ? 'Today' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
      </li>
    );
  };
  return (
    <Section id="today-tasks" title="Tasks" count={mine.length} icon={<ListTodo className="size-3.5" />}
      action={!adding && <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-foreground"><Plus className="size-3.5" />Add task</button>}>
      <div className="space-y-4">
        {adding && (
          <form onSubmit={add} className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing" className="h-8 min-w-0 flex-1 basis-48" />
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={cn('h-8 shrink-0', FIELD_WIDTH.date)} aria-label="Due date" />
            <Button size="sm" type="submit" disabled={busy || title.trim().length < 2}>{busy && <Loader2 className="animate-spin" />}Add</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          </form>
        )}
        {mine.length > 0 && <ul className="divide-y divide-line rounded-xl border bg-card">{mine.slice(0, 8).map((t) => row(t, true))}</ul>}
        {delegated.length > 0 && (
          <div>
            <div className="pb-2 text-[12.5px] font-medium text-muted-foreground">Delegated by you</div>
            <ul className="divide-y divide-line rounded-xl border bg-card">{delegated.slice(0, 6).map((t) => row(t, false))}</ul>
          </div>
        )}
      </div>
    </Section>
  );
}
