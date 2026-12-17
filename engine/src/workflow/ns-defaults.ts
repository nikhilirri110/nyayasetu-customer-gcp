// Nyaya Setu (NS_ROLE=instance): the lawyer's day works without setup.
// Every active lawyer gets the morning summary at 06:30 India time, in the
// app and by email (the cause list with court, hall and item comes first in
// it). A lawyer who already has a morning schedule keeps theirs.
import { db } from '../pb.js';
import { nextRun } from './time.js';

export const MORNING_AT = '06:30';
export const IST = 'Asia/Kolkata';

const pbTime = (d: Date) => d.toISOString().replace('T', ' ');

export async function ensureMorningBriefs(now = new Date()): Promise<number> {
  if (process.env.NS_ROLE !== 'instance') return 0;
  const pb = await db();
  const [people, schedules] = await Promise.all([
    pb.collection('users').getFullList<any>({ filter: 'disabled = false && firm != ""', fields: 'id,firm,disabled', batch: 500 }),
    pb.collection('schedules').getFullList<any>({ filter: 'kind = "brief_morning"', fields: 'user', batch: 1000 }),
  ]);
  const have = new Set(schedules.map((s) => s.user));
  let n = 0;
  for (const p of people) {
    if (p.disabled || !p.firm || have.has(p.id)) continue;
    await pb.collection('schedules').create({
      firm: p.firm, user: p.id, kind: 'brief_morning', enabled: true, at: MORNING_AT, tz: IST, weekdays: [],
      channels: ['app', 'email'], next_run: pbTime(nextRun(MORNING_AT, IST, [], now)),
    });
    n++;
  }
  return n;
}
