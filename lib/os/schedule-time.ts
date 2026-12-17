// (server and client) Wall-clock times in a lawyer's own time zone. The engine has
// the same functions in engine/src/workflow/time.ts; __tests__/schedule-time.test.ts
// checks the two agree.

export const defaultTz = () => ((process.env.COUNTRY_CODE || process.env.NEXT_PUBLIC_COUNTRY_CODE || 'US').toUpperCase() === 'IN' ? 'Asia/Kolkata' : 'America/New_York');

export function validTz(tz: string | undefined | null): string {
  if (!tz) return defaultTz();
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return defaultTz(); }
}

/** Local calendar parts of an instant in a zone. */
export function localParts(at: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(at)) p[x.type] = x.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hh: Number(p.hour), mm: Number(p.minute), ss: Number(p.second), weekday: wd };
}

/** Offset of the zone from UTC at an instant, in minutes (Kolkata = +330). */
export function tzOffsetMinutes(at: Date, tz: string): number {
  const p = localParts(at, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** The instant of a local wall time (y-m-d hh:mm) in a zone. DST gaps resolve forward. */
export function zonedInstant(y: number, m: number, d: number, hh: number, mm: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffsetMinutes(new Date(guess), tz) * 60000;
  // A second pass settles the offset across a DST change.
  t = guess - tzOffsetMinutes(new Date(t), tz) * 60000;
  return new Date(t);
}

/** "YYYY-MM-DD" of an instant in a zone. */
export function localDate(at: Date, tz: string): string {
  const p = localParts(at, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Start and end (exclusive) of the local day containing `at`, plus `addDays`. */
export function dayBounds(at: Date, tz: string, addDays = 0): { start: Date; end: Date } {
  const p = localParts(new Date(at.getTime() + addDays * 86400_000), tz);
  const start = zonedInstant(p.y, p.m, p.d, 0, 0, tz);
  const n = localParts(new Date(start.getTime() + 36 * 3600_000), tz);
  return { start, end: zonedInstant(n.y, n.m, n.d, 0, 0, tz) };
}

/**
 * Next run of a daily job at "HH:MM" local time strictly after `after`,
 * on the given weekdays (0 = Sunday; empty or null = every day).
 */
export function nextRunAt(at: string, tz: string, weekdays: number[] | null | undefined, after: Date): Date {
  const [hh, mm] = /^\d{1,2}:\d{2}$/.test(at) ? at.split(':').map(Number) : [7, 30];
  const days = weekdays && weekdays.length ? new Set(weekdays) : null;
  for (let i = 0; i < 9; i++) {
    const p = localParts(new Date(after.getTime() + i * 86400_000), tz);
    const cand = zonedInstant(p.y, p.m, p.d, Math.min(23, hh), Math.min(59, mm), tz);
    const wd = localParts(cand, tz).weekday;
    if (cand.getTime() > after.getTime() && (!days || days.has(wd))) return cand;
  }
  return new Date(after.getTime() + 86400_000);
}
