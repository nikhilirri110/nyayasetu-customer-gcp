// All-day calendar events and the daily brief across zones (H-2). Zones are passed
// explicitly, so these pass whatever the machine's TZ is.
import { describe, expect, it } from 'vitest';
import { toUtc } from '../src/workflow/calendar.js';
import { eventDayFilter, plainLines } from '../src/workflow/brief.js';
import { dayBounds } from '../src/workflow/time.js';

const ZONES = ['UTC', 'America/Los_Angeles', 'America/New_York', 'America/Chicago', 'Asia/Kolkata'];
// What the brief's PocketBase filter does with one row.
const matches = (f: ReturnType<typeof eventDayFilter>, row: { start: string; all_day: boolean }) =>
  row.all_day ? row.start >= f.ds && row.start < f.de : row.start >= f.s && row.start < f.e;
const pbTime = (iso: string) => iso.replace('T', ' ');

describe('all-day events in the brief', () => {
  for (const tz of ZONES) {
    it(`keeps today's all-day event and drops tomorrow's in ${tz}`, () => {
      // 07:30 local on Oct 15 in every zone.
      const now = new Date(dayBounds(new Date('2026-10-15T12:00:00Z'), tz).start.getTime() + 7.5 * 3600_000);
      const f = eventDayFilter(dayBounds(now, tz), tz);
      for (const stored of [toUtc({ date: '2026-10-15' }).iso, '2026-10-15T00:00:00.000Z']) {
        expect(matches(f, { start: pbTime(stored), all_day: true })).toBe(true);
      }
      for (const other of [toUtc({ date: '2026-10-16' }).iso, '2026-10-16T00:00:00.000Z', toUtc({ date: '2026-10-14' }).iso, '2026-10-14T00:00:00.000Z']) {
        expect(matches(f, { start: pbTime(other), all_day: true })).toBe(false);
      }
      // A timed event at 09:00 local today is in; 09:00 local tomorrow is not.
      const nine = new Date(dayBounds(now, tz).start.getTime() + 9 * 3600_000).toISOString();
      const nineTomorrow = new Date(dayBounds(now, tz, 1).start.getTime() + 9 * 3600_000).toISOString();
      expect(matches(f, { start: pbTime(nine), all_day: false })).toBe(true);
      expect(matches(f, { start: pbTime(nineTomorrow), all_day: false })).toBe(false);
    });
  }

  it('prints all-day items as a date, never a clock time', () => {
    for (const tz of ZONES) {
      const [line] = plainLines([{ kind: 'event', title: 'Office closed', when: '2026-10-15 12:00:00.000Z', allDay: true, href: '/calendar' }], tz);
      expect(line).toBe('Thu, Oct 15, all day: Office closed');
    }
    const [timed] = plainLines([{ kind: 'hearing', title: 'Hearing', when: '2026-10-15 16:00:00.000Z', href: '/x' }], 'America/Los_Angeles');
    expect(timed).toBe('Thu 9:00 AM: Hearing');
  });
});
