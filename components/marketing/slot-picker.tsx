'use client';

import { useEffect, useMemo, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SLOT_MINUTES, allSlots } from '@/lib/demo-slots';

const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } };

export const formatSlot = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

/** A calendar file for the booked slot, built in the browser. */
export function icsHref(iso: string) {
  const s = new Date(iso);
  const e = new Date(s.getTime() + SLOT_MINUTES * 60_000);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const body = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CouncilGPT//Demo//EN', 'BEGIN:VEVENT',
    `UID:${f(s)}-demo@councilgpt.com`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(s)}`, `DTEND:${f(e)}`,
    'SUMMARY:CouncilGPT demo', 'DESCRIPTION:A 30-minute walkthrough of Nyaya Setu on a matter from your practice. The meeting link follows by email.',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
}

/**
 * Live availability: open slots come from the shared schedule, booked ones
 * from PocketBase (times only). Only times inside the visitor's own working day
 * are offered, in their own time zone.
 */
export function SlotPicker({ value, onChange, refresh, error }: { value: string | null; onChange: (v: string | null) => void; refresh?: number; error?: string }) {
  const [taken, setTaken] = useState<Set<string> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('/api/os/demo-request', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j: { taken?: string[]; unavailable?: boolean }) => { if (live) { setTaken(new Set(j.taken || [])); setFailed(!!j.unavailable); } })
      .catch(() => { if (live) { setTaken(new Set()); setFailed(true); } });
    return () => { live = false; };
  }, [refresh]);

  const days = useMemo(() => {
    const byDay = new Map<string, string[]>();
    for (const iso of allSlots()) {
      const d = new Date(iso);
      const h = d.getHours() + d.getMinutes() / 60;
      if (h < 8 || h > 18.5) continue; // the visitor's working day
      const key = d.toLocaleDateString('en-CA');
      byDay.set(key, [...(byDay.get(key) || []), iso]);
    }
    return [...byDay.entries()].slice(0, 10);
  }, []);

  const [day, setDay] = useState<string | null>(null);
  const activeDay = day ?? days.find(([, s]) => s.some((x) => !taken?.has(x)))?.[0] ?? days[0]?.[0];
  const times = days.find(([k]) => k === activeDay)?.[1] || [];

  return (
    <fieldset className="min-w-0" aria-describedby={error ? 'slot_start-error' : 'slot-hint'}>
      <legend className="mb-1.5 flex w-full items-baseline justify-between text-[13.5px] font-medium">
        Pick a time
        <span className="text-[12px] font-normal text-muted-foreground">Optional</span>
      </legend>
      {!taken ? (
        <p className="flex h-24 items-center gap-2 text-[13.5px] text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden /> Checking availability</p>
      ) : days.length === 0 ? (
        <p className="text-[13.5px] text-muted-foreground">No times fall inside your working day this fortnight. Send the form and we will find one.</p>
      ) : (
        <>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Day">
            {days.map(([k, slots]) => {
              const d = new Date(slots[0]);
              const open = slots.filter((x) => !taken.has(x)).length;
              const on = k === activeDay;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!open}
                  onClick={() => { setDay(k); if (value && !slots.includes(value)) onChange(null); }}
                  className={cn(
                    'flex w-[68px] shrink-0 flex-col items-center rounded-xl border py-2.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    on ? 'border-foreground bg-foreground text-background' : 'border-foreground/12 hover:border-foreground/30',
                  )}
                >
                  <span className={cn('text-[11px] uppercase tracking-[0.08em]', on ? 'text-background/70' : 'text-muted-foreground')}>{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                  <span className="text-[18px] font-medium tabular-nums leading-tight">{d.getDate()}</span>
                  <span className={cn('text-[11px]', on ? 'text-background/70' : 'text-muted-foreground')}>{d.toLocaleDateString(undefined, { month: 'short' })}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-5" role="radiogroup" aria-label="Time">
            {times.map((iso) => {
              const busy = taken.has(iso);
              const on = value === iso;
              return (
                <button
                  key={iso}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={busy}
                  onClick={() => onChange(on ? null : iso)}
                  className={cn(
                    'h-10 rounded-lg border text-[13.5px] tabular-nums transition-colors disabled:cursor-not-allowed disabled:border-transparent disabled:bg-foreground/[0.03] disabled:text-muted-foreground/60 disabled:line-through',
                    on ? 'border-primary bg-primary/[0.07] font-medium text-primary' : 'border-foreground/12 hover:border-foreground/30',
                  )}
                >
                  {new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </button>
              );
            })}
          </div>
          <p id="slot-hint" className="mt-2 text-[12.5px] text-muted-foreground">
            30 minutes, times shown in {tz().replace(/_/g, ' ')}.{failed ? ' Live availability could not be loaded; we will confirm by email.' : ''}
          </p>
        </>
      )}
      {error ? <p id="slot_start-error" className="mt-1.5 text-[12.5px] text-blocked">{error}</p> : null}
    </fieldset>
  );
}
