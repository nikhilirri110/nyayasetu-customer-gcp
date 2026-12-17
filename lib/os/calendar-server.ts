// (server-only) The calendar a lawyer may see, as CalItems (lib/os/calendar.ts):
//  - mine: hearings and deadlines on their matters (team, not walled, not
//    archived), their open tasks with a due date, and their own external events.
//  - firm (partners and admins): the same Nyaya Setu dates for the matters they
//    are on, plus colleagues' external events as "Busy" only, never titles.
import { adminPb } from '@/lib/os/server';
import { dateUnconfirmed, type CalItem } from '@/lib/os/calendar';
import type { MatterRecord, UserRecord } from '@/lib/os/types';
import { localDate, validTz } from '@/lib/os/schedule-time';

const pbTime = (d: Date) => d.toISOString().replace('T', ' ');
const iso = (s: string) => (s ? new Date(String(s).replace(' ', 'T')).toISOString() : '');
const safeId = (id: string) => id.replace(/[^a-z0-9]/g, '');

/**
 * Whether an item falls in [from, to) as the viewer sees it. Timed items by instant;
 * all-day items (deadlines, tasks, synced all-day events) by their stored date, which
 * sits at 12:00 UTC (00:00 UTC on rows from before the backfill). A US local day
 * measured in instants starts at 04:00 or 05:00 UTC and would drop or shift them.
 */
export function inWindow(start: string, allDay: boolean, from: Date, to: Date, tz: string): boolean {
  if (!start) return false;
  if (allDay) {
    const d = start.slice(0, 10);
    return d >= localDate(from, tz) && d <= localDate(new Date(to.getTime() - 1), tz);
  }
  const t = Date.parse(start);
  return t >= from.getTime() && t < to.getTime();
}

export async function visibleMatters(user: Pick<UserRecord, 'id' | 'firm'>): Promise<Map<string, MatterRecord>> {
  const pb = await adminPb();
  const rows = await pb.collection('matters').getFullList<MatterRecord>({ filter: pb.filter('firm = {:f} && team.id ?= {:u} && status != "archived" && status != "deleted"', { f: user.firm, u: user.id }), fields: 'id,name,number,walled_users,team,status', batch: 500 });
  return new Map(rows.filter((m) => !(m.walled_users || []).includes(user.id)).map((m) => [m.id, m]));
}

export async function loadCalendar(user: Pick<UserRecord, 'id' | 'firm' | 'role' | 'name'>, opts: { from: Date; to: Date; view?: 'mine' | 'firm'; matter?: string; tz?: string }): Promise<CalItem[]> {
  const pb = await adminPb();
  const matters = await visibleMatters(user);
  let mids = [...matters.keys()];
  if (opts.matter) mids = mids.filter((m) => m === opts.matter);
  const firmView = opts.view === 'firm' && ['partner', 'admin'].includes(user.role);
  // A day wider on each side so all-day rows are fetched whatever their stored hour; inWindow trims.
  const range = (f: string) => `${f} >= "${pbTime(new Date(opts.from.getTime() - 86400_000))}" && ${f} < "${pbTime(new Date(opts.to.getTime() + 86400_000))}"`;
  // A partner can be on hundreds of matters: one "matter = id" clause each is
  // too long a filter for PocketBase. Query the firm's window, keep visible matters here.
  const onMine = (r: any) => matters.has(r.matter) && (!opts.matter || r.matter === opts.matter);
  const mOnly = opts.matter ? ` && matter = "${safeId(opts.matter)}"` : '';
  const [deadlines, tasks, events, people] = await Promise.all([
    mids.length ? pb.collection('deadlines').getFullList<any>({ filter: `${range('due')} && matter.firm = "${safeId(user.firm)}"${mOnly}`, sort: 'due', batch: 1000 }).then((r) => r.filter(onMine)) : [],
    pb.collection('tasks').getFullList<any>({ filter: [
      'status = "open" && due != ""', range('due'), `firm = "${user.firm}"`,
      // Mine: what I own. Firm view: every task on the matters I am on.
      firmView ? '' : `assignee = "${user.id}"`,
      mOnly.slice(4),
    ].filter(Boolean).join(' && '), sort: 'due', batch: 1000 }).then((r) => (firmView ? r.filter(onMine) : r)),
    pb.collection('calendar_events').getFullList<any>({ filter: `${range('start')} && status != "cancelled" && ${firmView ? `firm = "${user.firm}"` : `user = "${user.id}"`}${mOnly}`, sort: 'start', batch: 2000 }),
    firmView ? pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name' }) : Promise.resolve([] as any[]),
  ]);
  const personName = new Map(people.map((p: any) => [p.id, p.name]));
  const items: CalItem[] = [];
  for (const d of deadlines) {
    if (d.status === 'waived') continue;
    const m = matters.get(d.matter);
    items.push({
      id: `d:${d.id}`, kind: d.kind === 'hearing' ? 'hearing' : d.kind === 'filing' ? 'filing' : 'deadline', title: d.title, start: iso(d.due), allDay: !!d.all_day,
      matter: d.matter, matterName: m?.name, court: d.court || '', unconfirmed: dateUnconfirmed(d),
      ...(d.court_hall || d.item_no ? { courtHall: d.court_hall || '', itemNo: d.item_no || '', bench: Array.isArray(d.bench) ? d.bench : [] } : {}),
      href: `/matters/${d.matter}`, status: d.status, ...(firmView && d.assignee ? { person: d.assignee, personName: personName.get(d.assignee) } : {}),
    });
  }
  for (const t of tasks) {
    items.push({ id: `t:${t.id}`, kind: 'task', title: t.title, start: iso(t.due), allDay: true, matter: t.matter || undefined, matterName: t.matter ? matters.get(t.matter)?.name : undefined, href: t.matter ? `/matters/${t.matter}` : '/today', status: t.status, ...(firmView ? { person: t.assignee, personName: personName.get(t.assignee) } : {}) });
  }
  for (const e of events) {
    const own = e.user === user.id;
    // Someone else's event, or a private one in the firm view: busy or free only.
    if (!own) {
      if (!e.busy) continue;
      items.push({ id: `b:${e.id}`, kind: 'busy', title: 'Busy', start: iso(e.start), end: iso(e.end), allDay: !!e.all_day, person: e.user, personName: personName.get(e.user) });
      continue;
    }
    items.push({
      id: `e:${e.id}`, kind: 'event', title: e.title, start: iso(e.start), end: iso(e.end), allDay: !!e.all_day, location: e.location, meetingUrl: e.meeting_url, webLink: e.web_link,
      matter: e.matter && matters.has(e.matter) ? e.matter : undefined, matterName: e.matter ? matters.get(e.matter)?.name : undefined,
      suggestedMatter: !e.matter && e.suggested_matter && matters.has(e.suggested_matter) ? e.suggested_matter : undefined, status: e.status,
      ...(firmView ? { person: user.id, personName: user.name } : {}),
    });
  }
  const tz = validTz(opts.tz);
  return items.filter((i) => inWindow(i.start, i.allDay, opts.from, opts.to, tz)).sort((a, b) => a.start.localeCompare(b.start));
}
