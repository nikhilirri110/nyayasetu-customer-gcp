// Demo booking slots, shared by the booking form and the API so both agree on
// what can be booked. Times are generated in UTC; the form shows them in the
// visitor's own time zone and only offers ones inside their working day.

export const SLOT_MINUTES = 30;
const HORIZON_DAYS = 14;
const MIN_NOTICE_H = 12;

// When the team takes demos, in UTC: New York 9:00 to 17:00 (EDT) and
// Mumbai 10:00 to 17:00. Half-hour steps.
const WINDOWS_UTC: [number, number][] = [[4.5, 11.5], [13, 21]];

/** Every bookable slot start (ISO, UTC) from now to the horizon, weekdays only. */
export function allSlots(now = new Date()): string[] {
  const out: string[] = [];
  const earliest = now.getTime() + MIN_NOTICE_H * 3600_000;
  const day0 = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let d = 0; d <= HORIZON_DAYS; d++) {
    const base = day0 + d * 86400_000;
    const dow = new Date(base).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (const [from, to] of WINDOWS_UTC) {
      for (let h = from; h < to; h += SLOT_MINUTES / 60) {
        const t = base + h * 3600_000;
        if (t >= earliest) out.push(new Date(t).toISOString());
      }
    }
  }
  return out;
}

/** PocketBase stores dates as "YYYY-MM-DD HH:MM:SS.sssZ"; compare on the instant. */
export const slotKey = (iso: string) => new Date(iso.replace(' ', 'T')).toISOString();

export const PRACTICES = ['Corporate and M&A', 'Commercial contracts', 'Litigation', 'Employment', 'Personal injury', 'Immigration', 'Other'] as const;
export const TEAM_SIZES = ['1 to 10 lawyers', '11 to 50 lawyers', '51 to 200 lawyers', '201 to 1,000 lawyers', 'More than 1,000'] as const;
export const REGIONS = ['United States', 'India', 'Other'] as const;
