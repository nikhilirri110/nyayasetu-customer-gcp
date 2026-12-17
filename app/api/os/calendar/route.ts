// GET /api/os/calendar?from=ISO&to=ISO&view=mine|firm&matter=ID&tz=Zone
//   -> { items: CalItem[], clashes: Clash[], connected: { calendar, write } }
// One list for the Calendar page, the Today strip and the matter tab
// (lib/os/calendar-server.ts). At most 190 days at a time.
import { adminPb, handle, HttpError, requireUser, teamMatter } from '@/lib/os/server';
import { loadCalendar } from '@/lib/os/calendar-server';
import { findClashes } from '@/lib/os/calendar';
import type { ConnectorRecord } from '@/lib/os/types';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const q = new URL(req.url).searchParams;
  const from = new Date(q.get('from') || Date.now() - 86400_000);
  const to = new Date(q.get('to') || Date.now() + 14 * 86400_000);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from) throw new HttpError(400, 'Bad range');
  if (to.getTime() - from.getTime() > 190 * 86400_000) throw new HttpError(400, 'At most 190 days at a time');
  const matter = q.get('matter') || '';
  if (matter) await teamMatter(user, matter);
  const view = q.get('view') === 'firm' ? 'firm' : 'mine';
  let tz = q.get('tz') || 'UTC';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { tz = 'UTC'; }
  const items = await loadCalendar(user, { from, to, view, matter: matter || undefined, tz });
  const pb = await adminPb();
  const conns = await pb.collection('connectors').getFullList<ConnectorRecord>({ filter: pb.filter('user = {:u}', { u: user.id }), fields: 'id,features,status' });
  const cal = conns.find((c) => (c.features || []).some((f) => f === 'calendar' || f === 'calendar_write'));
  return Response.json({
    items, clashes: findClashes(items.filter((i) => view === 'mine' || !i.person || i.person === user.id), tz),
    connected: { calendar: !!cal, status: cal?.status || '', write: conns.some((c) => (c.features || []).includes('calendar_write') && c.status === 'active') },
  });
});
