'use client';
// Calendar building blocks shared by the Calendar page, the matter tab and the
// Today strip: date maths in the browser's own time zone, how each kind of
// item looks, and the live fetch of /api/os/calendar.
import * as React from 'react';
import { osApi } from '@/lib/os/pb';
import type { CalItem, CalKind, Clash } from '@/lib/os/calendar';
import { cn } from '@/lib/utils';

export type CalView = 'day' | 'week' | 'month' | 'agenda';
export interface CalData { items: CalItem[]; clashes: Clash[]; connected: { calendar: boolean; status: string; write: boolean } }

export const browserTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Weeks start on Monday. */
export const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** All-day items hold their date at 12:00 UTC (midnight UTC on older rows): read that date, not the local instant. */
export function itemDay(i: CalItem): Date {
  if (i.allDay) {
    const [y, m, d] = i.start.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return startOfDay(new Date(i.start));
}

export function rangeFor(view: CalView, anchor: Date): { from: Date; to: Date } {
  if (view === 'day') return { from: startOfDay(anchor), to: addDays(startOfDay(anchor), 1) };
  if (view === 'week') { const s = startOfWeek(anchor); return { from: s, to: addDays(s, 7) }; }
  if (view === 'month') {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const s = startOfWeek(first);
    return { from: s, to: addDays(s, 42) };
  }
  return { from: startOfDay(anchor), to: addDays(startOfDay(anchor), 30) };
}

export function stepAnchor(view: CalView, anchor: Date, dir: -1 | 1): Date {
  if (view === 'day') return addDays(anchor, dir);
  if (view === 'week') return addDays(anchor, 7 * dir);
  if (view === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
  return addDays(anchor, 30 * dir);
}

export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const fmtDay = (d: Date, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) => d.toLocaleDateString(undefined, opts);
export const whenLabel = (i: CalItem) => (i.allDay ? 'All day' : `${fmtTime(i.start)}${i.end ? ` to ${fmtTime(i.end)}` : ''}`);

export const KIND_TEXT: Record<CalKind, string> = { hearing: 'Hearing', filing: 'Filing', deadline: 'Deadline', task: 'Task', event: 'Event', busy: 'Busy' };

/** Hearings carry the strongest colour; your own events stay quiet; busy is grey and hatched, never titled. */
export const KIND_STYLE: Record<CalKind, { chip: string; dot: string }> = {
  hearing: { chip: 'border-judgment/45 bg-judgment-soft text-foreground', dot: 'bg-judgment' },
  filing: { chip: 'border-blocked/35 bg-blocked/10 text-foreground', dot: 'bg-blocked' },
  deadline: { chip: 'border-primary/30 bg-accent-soft text-foreground', dot: 'bg-primary' },
  task: { chip: 'border-ok/35 bg-ok/10 text-foreground', dot: 'bg-ok' },
  event: { chip: 'border-line bg-card text-foreground/85', dot: 'bg-muted-foreground/60' },
  busy: { chip: 'border-line text-muted-foreground bg-[repeating-linear-gradient(135deg,transparent_0_5px,oklch(0.5_0_0/0.08)_5px_7px)]', dot: 'bg-muted-foreground/40' },
};

export function itemClass(i: CalItem, clashing: boolean) {
  return cn('border', KIND_STYLE[i.kind].chip, i.unconfirmed && 'border-dashed border-[1.5px]', clashing && 'ring-1 ring-blocked/60', i.status && i.status !== 'open' && i.kind !== 'event' && i.status !== 'confirmed' && 'opacity-55 line-through decoration-foreground/30');
}

/** /api/os/calendar for a range, refreshed on focus and every minute. */
export function useCalendar(range: { from: Date; to: Date }, opts: { view?: 'mine' | 'firm'; matter?: string; enabled?: boolean } = {}) {
  const [data, setData] = React.useState<CalData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const from = range.from.toISOString(), to = range.to.toISOString();
  const enabled = opts.enabled !== false;
  const load = React.useCallback(async () => {
    if (!enabled) return;
    try {
      const q = new URLSearchParams({ from, to, view: opts.view || 'mine', tz: browserTz(), ...(opts.matter ? { matter: opts.matter } : {}) });
      setData(await osApi<CalData>(`/calendar?${q}`));
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Could not load the calendar');
    } finally { setLoading(false); }
  }, [from, to, opts.view, opts.matter, enabled]);
  React.useEffect(() => {
    setLoading(true);
    void load();
    const t = window.setInterval(load, 60_000);
    const onFocus = () => { void load(); };
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [load]);
  return { data, error, loading, reload: load };
}

/** Ids of items that take part in a clash (a weekend clash names the item twice). */
export const clashIds = (clashes: Clash[]) => new Set(clashes.flatMap((c) => [c.a, c.b]));

/** The record id behind a calendar item id ("d:abc" -> "abc"). */
export const recordId = (i: CalItem) => i.id.slice(2);
