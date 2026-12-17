// When Nyaya Setu may ring a client: 09:00 to 20:00 in the client's zone (India:
// Asia/Kolkata), unless the client chose the time themselves. Pure functions,
// no I/O, so the windows are unit tested.

export const CALLING_HOURS = { start: 9, end: 20 } as const;

/** India has one zone. A US client is called in the advocate's zone (no client zone is stored). */
export function clientCallZone(country: 'US' | 'IN', userZone?: string): string {
  if (country === 'IN') return 'Asia/Kolkata';
  return validZone(userZone) ? userZone! : 'America/New_York';
}

function validZone(tz?: string): boolean {
  if (!tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number };

function parts(d: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(d).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute };
}

/** Milliseconds the zone is ahead of UTC at this instant. */
function offsetMs(d: Date, tz: string): number {
  const p = parts(d, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(d.getTime() / 60_000) * 60_000;
}

/** A wall-clock time in the zone as an instant. */
export function zonedTime(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  return new Date(guess.getTime() - offsetMs(guess, tz));
}

export function inCallingHours(d: Date, tz: string): boolean {
  const h = parts(d, tz).hour;
  return h >= CALLING_HOURS.start && h < CALLING_HOURS.end;
}

/** `d` itself when inside the hours, else the next 09:00 in the zone. */
export function nextCallingTime(d: Date, tz: string): Date {
  if (inCallingHours(d, tz)) return d;
  const p = parts(d, tz);
  const start = zonedTime(p.year, p.month, p.day, CALLING_HOURS.start, 0, tz);
  return p.hour < CALLING_HOURS.start ? start : zonedTime(p.year, p.month, p.day + 1, CALLING_HOURS.start, 0, tz);
}

/**
 * The time a client asked for, as the voice model passes it: "2026-10-21 18:00"
 * or "2026-10-21T18:00" in the client's zone. Null when it is not a time.
 */
export function parseLocalTime(text: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/.exec(String(text || '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  return zonedTime(y, mo, d, h, mi, tz);
}

/** "6:00 pm on Wednesday 21 October", for Nyaya Setu to say back and for summaries. */
export function spokenTime(d: Date, tz: string): string {
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(/\s?(am|pm)$/i, (x) => ` ${x.trim().toLowerCase()}`);
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(d).replace(',', '');
  return `${time} on ${day}`;
}

/** "2026-10-21 18:00" in the zone: what Nyaya Setu is told the time is now. */
export function localStamp(d: Date, tz: string): string {
  const p = parts(d, tz);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${z(p.month)}-${z(p.day)} ${z(p.hour)}:${z(p.minute)}`;
}
