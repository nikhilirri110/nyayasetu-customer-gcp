'use client';
// The calendar surface: our CalItems on the ReUI event calendar (vendored in
// components/reui). Month, week, day and agenda views, the lawyer's own time
// zone, hearings strongest, unconfirmed dates dashed, clashes marked, and
// colleagues' time as grey "Busy" without a title. Only Nyaya Setu hearings
// and deadlines can be dragged to a new date; everything else is read only.
import * as React from 'react';
import { TriangleAlert } from 'lucide-react';
import { EventCalendar, type EventCalendarRenderEventProps } from '@/components/reui/event-calendar/event-calendar';
import { EventCalendarContent } from '@/components/reui/event-calendar/event-calendar-content';
import { EventCalendarNav } from '@/components/reui/event-calendar/event-calendar-nav';
import type { CalendarEvent, CalendarView, EventCalendarProposedUpdate, EventCalendarRangeInfo, EventCalendarSlotDraft } from '@/components/reui/event-calendar/event-calendar-types';
import { hallAndItem, type CalItem, type CalKind } from '@/lib/os/calendar';
import { cn } from '@/lib/utils';
import { addDays, browserTz, fmtTime, itemDay, KIND_TEXT } from './shared';

/** Theme tokens per kind: hearings carry the strongest colour, your own events stay quiet. */
const KIND_COLOR: Record<CalKind, string> = {
  hearing: 'var(--color-judgment)',
  filing: 'var(--color-blocked)',
  deadline: 'var(--color-primary)',
  task: 'var(--color-ok)',
  event: 'var(--color-muted-foreground)',
  busy: 'var(--color-muted-foreground)',
};

const HATCH = 'bg-[repeating-linear-gradient(135deg,transparent_0_5px,oklch(0.5_0_0/0.12)_5px_7px)]';

/** Court hall and item number of a hearing read from a cause list ("Court 3, item 12"). */
const listingText = (i: CalItem) => hallAndItem({ court_hall: i.courtHall, item_no: i.itemNo });

export function toCalendarEvents(items: CalItem[]): CalendarEvent<CalItem>[] {
  return items.map((i) => {
    const allDay = i.allDay;
    const start = allDay ? itemDay(i) : new Date(i.start);
    const end = allDay ? addDays(start, 1) : i.end && Date.parse(i.end) > start.getTime() ? new Date(i.end) : new Date(start.getTime() + 3600_000);
    // Only an open Nyaya Setu hearing or deadline can be moved, by dragging.
    const movable = i.id.startsWith('d:') && (!i.status || i.status === 'open');
    return {
      id: i.id, title: i.kind === 'busy' ? 'Busy' : i.title, start, end, allDay, color: KIND_COLOR[i.kind],
      readOnly: !movable, draggable: movable, resizable: false, priority: i.kind === 'hearing' ? 3 : i.kind === 'filing' ? 2 : 1, data: i,
    };
  });
}

function Marks({ item, clash }: { item: CalItem; clash: boolean }) {
  return (
    <>
      {item.unconfirmed && <span className="shrink-0 rounded px-1 text-[10px] font-medium text-judgment ring-1 ring-judgment/40 ring-inset">unconfirmed</span>}
      {clash && <TriangleAlert className="size-3 shrink-0 text-blocked" aria-label="Clash" />}
    </>
  );
}

export function CalendarSurface({ items, clash, defaultView, onOpen, onRange, onMove, onSlot, onView }: {
  items: CalItem[];
  clash: Set<string>;
  defaultView: CalendarView;
  onOpen: (i: CalItem) => void;
  onRange: (r: { from: Date; to: Date }) => void;
  onMove: (i: CalItem, update: { start: Date; allDay: boolean }) => void;
  onSlot: (start: Date) => void;
  onView?: (v: CalendarView) => void;
}) {
  const derived = React.useMemo(() => toCalendarEvents(items), [items]);
  // Moves show at once; the next fetch replaces them with what was saved.
  const [local, setLocal] = React.useState<CalendarEvent<CalItem>[] | null>(null);
  React.useEffect(() => setLocal(null), [derived]);
  const events = local ?? derived;

  // The whole day is always there (nothing can be hidden); it opens at 7 AM, or earlier for an earlier item.
  const scrollToHour = Math.max(0, Math.min(7, ...items.filter((i) => !i.allDay).map((i) => new Date(i.start).getHours())));

  // Special chips (busy, unconfirmed, clashing) are drawn here; the rest keep the built-in chip.
  const renderEvent = React.useCallback(({ occurrence, view }: EventCalendarRenderEventProps<CalItem>) => {
    const item = occurrence.event.data;
    if (!item) return undefined;
    const isClash = clash.has(item.id);
    // Firm view: every chip says whose it is.
    if (item.kind !== 'busy' && !item.unconfirmed && !isClash && !item.personName) return undefined;
    const stacked = view !== 'month' && !occurrence.allDay;
    return (
      <>
        {item.kind === 'busy' && <span aria-hidden className={cn('pointer-events-none absolute inset-0 rounded-sm', HATCH)} />}
        {item.unconfirmed && <span aria-hidden className="pointer-events-none absolute inset-0 rounded-sm border-[1.5px] border-dashed border-(--ec-event-color)" />}
        <span className={cn('relative flex min-w-0 gap-1.5', stacked ? 'flex-col items-start' : 'items-center')}>
          <span className="flex min-w-0 items-center gap-1.5">
            {!stacked && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--ec-event-color)" />}
            <span className={cn('truncate font-medium', item.kind === 'busy' && 'text-muted-foreground')}>{item.kind === 'busy' ? `Busy${item.personName ? `, ${item.personName}` : ''}` : item.title}</span>
            {item.itemNo && <span className="shrink-0 text-muted-foreground nums">{listingText(item)}</span>}
            {item.kind !== 'busy' && item.personName && <span className="shrink-0 text-muted-foreground">{item.personName.split(' ')[0]}</span>}
          </span>
          <span className="flex items-center gap-1"><Marks item={item} clash={isClash} />{stacked && !item.allDay && <span className="truncate text-muted-foreground">{fmtTime(item.start)}</span>}</span>
        </span>
      </>
    );
  }, [clash]);

  // Agenda rows: time, kind, title, matter and the marks, for every item.
  const renderAgendaEvent = React.useCallback(({ occurrence }: EventCalendarRenderEventProps<CalItem>) => {
    const item = occurrence.event.data;
    if (!item) return undefined;
    return (
      <>
        <span className="w-[4.5rem] shrink-0 text-muted-foreground tabular-nums sm:w-28 sm:truncate">{item.allDay ? 'All day' : `${fmtTime(item.start)}${item.end ? ` to ${fmtTime(item.end)}` : ''}`}</span>
        <span aria-hidden className={cn('size-2 shrink-0 rounded-full bg-(--ec-event-color)', item.kind === 'busy' && HATCH)} />
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className={cn('line-clamp-2 text-sm sm:truncate', item.unconfirmed && 'underline decoration-dashed underline-offset-4')}>{item.kind === 'busy' ? `Busy${item.personName ? `, ${item.personName}` : ''}` : item.title}</span>
          {item.itemNo && <span className="shrink-0 text-[11.5px] font-medium nums">{listingText(item)}</span>}
          {item.kind !== 'event' && item.kind !== 'busy' && <span className="hidden shrink-0 text-[11.5px] text-muted-foreground sm:inline">{KIND_TEXT[item.kind]}</span>}
          {item.matterName && <span className="hidden truncate text-[11.5px] text-muted-foreground md:inline">{item.matterName}{item.court ? `, ${item.court}` : ''}</span>}
          {item.personName && item.kind !== 'busy' && <span className="hidden shrink-0 text-[11.5px] text-muted-foreground md:inline">{item.personName}</span>}
          <Marks item={item} clash={clash.has(item.id)} />
        </span>
      </>
    );
  }, [clash]);

  const onEventUpdate = React.useCallback((u: EventCalendarProposedUpdate<CalItem>) => {
    const item = u.event.data;
    if (!item || !item.id.startsWith('d:') || u.source === 'api') return false;
    onMove(item, { start: u.start, allDay: u.allDay });
    return undefined;
  }, [onMove]);

  return (
    <EventCalendar<CalItem>
      events={events}
      onEventsChange={setLocal}
      defaultView={defaultView}
      onViewChange={onView}
      views={['month', 'week', 'day', 'agenda']}
      timeZone={browserTz()}
      weekStartsOn={1}
      dayStartHour={0}
      dayEndHour={24}
      scrollToHour={scrollToHour}
      agendaDayCount={30}
      interactions={{ drag: true, resize: false, selectSlot: true }}
      onEventClick={(occ, e) => { e.preventDefault(); if (occ.event.data) onOpen(occ.event.data); }}
      onEventUpdate={onEventUpdate}
      onSelectSlot={(slot: EventCalendarSlotDraft) => onSlot(slot.start)}
      onRangeChange={(info: EventCalendarRangeInfo) => onRange({ from: info.range.start, to: info.range.end })}
      renderEvent={renderEvent}
      renderAgendaEvent={renderAgendaEvent}
      offDays
      className="h-[calc(100dvh-15rem)] min-h-[520px] w-full overflow-hidden rounded-xl border border-line bg-card"
      classNames={{ nav: 'border-b border-line px-3 py-2' }}
    >
      <EventCalendarNav />
      <EventCalendarContent />
    </EventCalendar>
  );
}
