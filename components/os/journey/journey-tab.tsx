'use client';
// Matter, Journey (spec section 5): the life of the case in order, past and
// future, the next date on top. Suggestions (from the cause list, a court site
// or Nyaya Setu) look different and wait for Confirm or Dismiss; the advocate can
// add and edit events. Reads matter_events through PocketBase; writes through
// /api/os/matters/:id/events. Before the journey exists on this site, a short
// journey from the matter's own dates stands in (read only).
import * as React from 'react';
import Link from 'next/link';
import { CalendarClock, Check, Loader2, NotebookPen, Pencil, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveList, useNow, useUser } from '@/lib/os/hooks';
import { localDate } from '@/lib/os/schedule-time';
import type { EventKind, MatterEventRecord, Round2Deadline } from '@/components/os/round2-types';
import { NATIVE_SELECT, Pill } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useMatter } from '@/components/os/matter/data';
import { useCockpitNav } from '@/components/os/matter/nav';
import { osCall, callError } from '@/components/os/round2-api';
import { outcomeLabel } from '@/components/os/hearing/outcomes';
import { EVENT_LABEL, MANUAL_KINDS, SOURCE_LABEL, buildJourney, dayOf, editEventBody, fallbackEvents, manualEventBody, nextDate, nextDateLine } from './journey';
import { terms } from '@/lib/os/country';

/** The matter's journey events (or the stand-in before the collection exists). */
export function useJourneyEvents(matterId: string | undefined) {
  const { matter, deadlines } = useMatter();
  const q = useLiveList<MatterEventRecord>('matter_events', { filter: matterId ? `matter = "${matterId}"` : '', sort: 'date', enabled: !!matterId });
  const missing = !!q.error && !q.items.length;
  const events = React.useMemo(() => (missing && matter ? fallbackEvents(matter, deadlines as Round2Deadline[]) : q.items), [missing, matter, deadlines, q.items]);
  return { events, loading: q.loading && !missing, missing };
}

function useToday() {
  const user = useUser();
  const now = useNow(60_000);
  return localDate(new Date(now), user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata');
}

/** Overview: "Next: 24 Oct, Court Hall 21, item 14" or "No next date. Add it". */
export function NextDateStrip({ className }: { className?: string }) {
  const { matter, deadlines } = useMatter();
  const nav = useCockpitNav();
  const today = useToday();
  const { events } = useJourneyEvents(matter?.id);
  if (!matter) return null;
  const n = nextDate(deadlines as Round2Deadline[], events, today);
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-3', className)}>
      <CalendarClock className="size-4 shrink-0 text-primary" />
      <p className={cn('min-w-0 flex-1 text-[14px]', n ? 'font-medium' : 'text-muted-foreground')}>
        {nextDateLine(n)}
        {n?.unconfirmed && <span className="ml-2 align-middle"><Pill tone="judgment">Not confirmed</Pill></span>}
      </p>
      <div className="flex shrink-0 flex-wrap gap-1.5">
        {!n && <Button size="sm" variant="outline" onClick={() => nav.setTab('journey', { add: 'next_date' })}><Plus />Add it</Button>}
        <Link href={`/matters/${matter.id}/hearing-update`}><Button size="sm" variant="ghost" tabIndex={-1}><NotebookPen />Hearing update</Button></Link>
        <Button size="sm" variant="ghost" onClick={() => nav.setTab('journey')}>Journey</Button>
      </div>
    </div>
  );
}

export function JourneyTab() {
  const { matter, userById, deadlines } = useMatter();
  const nav = useCockpitNav();
  const today = useToday();
  const { events, loading, missing } = useJourneyEvents(matter?.id);
  const [showDismissed, setShowDismissed] = React.useState(false);
  const addKind = nav.params.get('add') as EventKind | null;
  const [adding, setAdding] = React.useState<EventKind | null>(addKind && MANUAL_KINDS.includes(addKind) ? addKind : null);
  if (!matter) return null;
  const j = buildJourney(events, today, { showDismissed });
  const n = nextDate(deadlines as Round2Deadline[], events, today);
  const dismissed = events.filter((e) => e.status === 'dismissed').length;

  return (
    <div className="max-w-[860px]">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
        <CalendarClock className="size-4 text-primary" />
        <p className={cn('min-w-0 flex-1 text-[15px]', n ? 'font-medium' : 'text-muted-foreground')}>{nextDateLine(n)}{n?.unconfirmed && <span className="ml-2 align-middle"><Pill tone="judgment">Not confirmed</Pill></span>}</p>
        {!n && !missing && <Button size="sm" variant="outline" onClick={() => setAdding('next_date')}><Plus />Add it</Button>}
        <Link href={`/matters/${matter.id}/hearing-update`}><Button size="sm" variant="ghost" tabIndex={-1}><NotebookPen />Hearing update</Button></Link>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {!missing && <Button size="sm" variant="outline" onClick={() => setAdding(adding ? null : 'hearing_outcome')}><Plus />Add event</Button>}
        {j.suggested > 0 && <Pill tone="judgment">{j.suggested} to confirm</Pill>}
        {dismissed > 0 && <button type="button" onClick={() => setShowDismissed((s) => !s)} className="ml-auto text-[12.5px] text-muted-foreground hover:text-foreground">{showDismissed ? 'Hide' : 'Show'} dismissed ({dismissed})</button>}
      </div>
      {missing && <p className="mt-3 text-[12.5px] text-muted-foreground">The full journey arrives with the next update of this site. For now it shows the {terms().matter}&apos;s own dates.</p>}
      {adding && <EventForm matterId={matter.id} kind={adding} onDone={() => { setAdding(null); if (addKind) nav.go({ add: null }, false); }} />}

      {loading ? <div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" /> : (
        <ol className="relative mt-6 border-l border-line pl-6" aria-label="Case journey">
          {j.future.length > 0 && <Marker label="Coming up" />}
          {j.future.map((e) => <EventRow key={e.id} e={e} matterId={matter.id} who={userById(e.actor)?.name} readOnly={missing} future />)}
          <Marker label="Today" strong />
          {j.past.map((g) => (
            <React.Fragment key={g.month}>
              <Marker label={g.month} />
              {g.events.map((e) => <EventRow key={e.id} e={e} matterId={matter.id} who={userById(e.actor)?.name} readOnly={missing} />)}
            </React.Fragment>
          ))}
          {!j.past.length && !j.future.length && <li className="py-2 text-[13px] text-muted-foreground">Nothing on the journey yet. Hearings, outcomes, filings and notes you pin appear here.</li>}
        </ol>
      )}
    </div>
  );
}

function Marker({ label, strong }: { label: string; strong?: boolean }) {
  return (
    <li className="relative pt-5 pb-2 first:pt-0" aria-hidden={!strong}>
      <span className={cn('absolute top-[calc(1.25rem+5px)] -left-[29px] size-2.5 rounded-full border-2 border-background', strong ? 'bg-primary' : 'bg-line')} />
      <p className={cn('text-[11.5px] font-medium tracking-wide uppercase', strong ? 'text-primary' : 'text-muted-foreground')}>{label}</p>
    </li>
  );
}

function refLink(e: MatterEventRecord, matterId: string): { href: string; label: string } | null {
  const r = e.refs || {};
  if (r.note) return { href: `/matters/${matterId}?tab=notes&note=${r.note}`, label: 'Open the note' };
  if (r.hearing_note) return { href: `/matters/${matterId}?tab=notes&note=hn-${r.hearing_note}`, label: 'Open the hearing note' };
  if (r.source) return { href: `/matters/${matterId}?tab=documents&doc=${r.source}`, label: 'Open the document' };
  if (r.conversation) return { href: `/conversations/${r.conversation}`, label: 'Open the conversation' };
  if (r.browser_task) return { href: `/matters/${matterId}?tab=court&task=${r.browser_task}`, label: 'See what Nyaya Setu did' };
  if (r.deadline) return { href: `/matters/${matterId}?tab=court`, label: 'See the date' };
  return null;
}

function EventRow({ e, matterId, who, readOnly, future }: { e: MatterEventRecord; matterId: string; who?: string; readOnly?: boolean; future?: boolean }) {
  const [editing, setEditing] = React.useState(false);
  const [busy, setBusy] = React.useState('');
  const suggested = e.status === 'suggested';
  const act = async (action: 'confirm' | 'dismiss') => {
    setBusy(action);
    const r = await osCall(`/matters/${matterId}/events/${e.id}`, { json: { action } });
    setBusy('');
    if (!r.ok) toast.error(callError(r)); else toast.success(action === 'confirm' ? 'Confirmed' : 'Dismissed');
  };
  const link = refLink(e, matterId);
  const date = new Date(`${dayOf(e.date)}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const outcomes = (e.data?.outcomes || []) as string[];
  return (
    <li className="relative py-2">
      <span className={cn('absolute top-[1.15rem] -left-[29px] size-2.5 rounded-full border-2 border-background', suggested ? 'bg-judgment' : e.status === 'dismissed' ? 'bg-muted-foreground/30' : future ? 'bg-primary/60' : 'bg-foreground/50')} />
      <div className={cn('rounded-xl border bg-card px-4 py-3', suggested && 'border-dashed border-judgment/50 bg-judgment-soft/40', e.status === 'dismissed' && 'opacity-60')}>
        {editing ? <EventForm matterId={matterId} event={e} kind={e.kind} onDone={() => setEditing(false)} /> : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
              <span className="font-medium text-foreground nums">{date}</span>
              <Pill tone={e.kind === 'judgment' || e.kind === 'closed' ? 'ok' : e.kind.startsWith('hearing') || e.kind === 'next_date' ? 'primary' : 'muted'}>{EVENT_LABEL[e.kind] || 'Event'}</Pill>
              {suggested && <Pill tone="judgment">Suggested</Pill>}
              {e.status === 'dismissed' && <Pill>Dismissed</Pill>}
            </div>
            <p className="mt-1.5 text-[14px] font-medium">{e.title}</p>
            {outcomes.length > 0 && <p className="mt-0.5 text-[13px]">{outcomes.map(outcomeLabel).join(', ')}</p>}
            {e.data?.next_date && e.kind !== 'next_date' && <p className="mt-0.5 text-[13px] text-muted-foreground">Next date {new Date(`${dayOf(e.data.next_date)}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</p>}
            {e.detail && <p className="mt-0.5 text-[13px] text-muted-foreground">{e.detail}</p>}
            <p className="mt-1 text-[12px] text-muted-foreground">
              {[e.source ? SOURCE_LABEL[e.source] : '', who ? `by ${who}` : ''].filter(Boolean).join(' ')}
              {link && <> · <Link href={link.href} className="text-primary hover:underline">{link.label}</Link></>}
            </p>
            {!readOnly && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggested && <Button size="sm" onClick={() => act('confirm')} disabled={!!busy}>{busy === 'confirm' ? <Loader2 className="animate-spin" /> : <Check />}Confirm</Button>}
                {suggested && <Button size="sm" variant="outline" onClick={() => act('dismiss')} disabled={!!busy}>{busy === 'dismiss' ? <Loader2 className="animate-spin" /> : <X />}Dismiss</Button>}
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><Pencil />Edit</Button>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function EventForm({ matterId, kind: kind0, event, onDone }: { matterId: string; kind: EventKind; event?: MatterEventRecord; onDone: () => void }) {
  const [kind, setKind] = React.useState<EventKind>(kind0);
  const [date, setDate] = React.useState(event ? dayOf(event.date) : new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10));
  const [title, setTitle] = React.useState(event?.title || '');
  const [detail, setDetail] = React.useState(event?.detail || '');
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    setBusy(true);
    const body = manualEventBody({ date, kind, title, detail });
    const r = event
      ? await osCall(`/matters/${matterId}/events/${event.id}`, { json: editEventBody(body, detail) })
      : await osCall(`/matters/${matterId}/events`, { json: body });
    setBusy(false);
    if (!r.ok) { toast.error(callError(r)); return; }
    toast.success(event ? 'Saved. The earlier version is kept.' : 'Added to the journey');
    onDone();
  };
  return (
    <div className={cn('grid gap-2 sm:grid-cols-[auto_auto_1fr]', !event && 'mt-4 rounded-xl border bg-card p-4')}>
      <select aria-label="Kind of event" value={kind} onChange={(e) => setKind(e.target.value as EventKind)} className={NATIVE_SELECT} disabled={!!event}>
        {(event && !MANUAL_KINDS.includes(event.kind) ? [event.kind, ...MANUAL_KINDS] : MANUAL_KINDS).map((k) => <option key={k} value={k}>{EVENT_LABEL[k]}</option>)}
      </select>
      <Input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-44" />
      <Input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={EVENT_LABEL[kind]} className="h-9" />
      <Textarea aria-label="Detail" value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={2000} rows={2} placeholder="One line on what happened (optional)" className="text-[13.5px] sm:col-span-3" />
      <div className="flex gap-2 sm:col-span-3">
        <Button size="sm" onClick={save} disabled={busy || !date}>{busy && <Loader2 className="animate-spin" />}{event ? 'Save' : 'Add'}</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}
