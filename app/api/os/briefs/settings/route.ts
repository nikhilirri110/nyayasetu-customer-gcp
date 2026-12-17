// GET /api/os/briefs/settings -> { timezone, morning, evening, reminders, firm_on }
// PUT /api/os/briefs/settings { timezone?, morning?, evening?, reminders? }
// The lawyer's own brief times (in their time zone), how it reaches them
// (Today always; email optional) and deadline reminders. All off by default.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { workflowOn } from '@/lib/os/workflow';
import { nextRunAt, defaultTz } from '@/lib/os/schedule-time';
import type { ScheduleRecord } from '@/lib/os/types';

const Slot = z.object({
  enabled: z.boolean(),
  at: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/).optional(),
  email: z.boolean().optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
});
const Body = z.object({ timezone: z.string().max(64).optional(), morning: Slot.optional(), evening: Slot.optional(), reminders: z.object({ enabled: z.boolean() }).optional() });

const DEFAULT_AT = { brief_morning: '07:30', brief_evening: '19:00', deadline_reminders: '' } as const;

async function load(userId: string) {
  const pb = await adminPb();
  const rows = await pb.collection('schedules').getFullList<ScheduleRecord>({ filter: pb.filter('user = {:u}', { u: userId }) });
  return new Map(rows.map((r) => [r.kind, r]));
}

function view(s: ScheduleRecord | undefined, kind: keyof typeof DEFAULT_AT) {
  return { enabled: !!s?.enabled, at: s?.at || DEFAULT_AT[kind], email: (s?.channels || []).includes('email'), weekdays: s?.weekdays || [], next_run: s?.enabled ? s.next_run : '' };
}

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const pb = await adminPb();
  const [rows, firm, me] = await Promise.all([load(user.id), pb.collection('firms').getOne(user.firm).catch(() => null), pb.collection('users').getOne<any>(user.id, { fields: 'timezone' })]);
  return Response.json({
    timezone: me.timezone || defaultTz(), firm_on: workflowOn(firm, 'daily_brief'),
    morning: view(rows.get('brief_morning'), 'brief_morning'), evening: view(rows.get('brief_evening'), 'brief_evening'),
    reminders: { enabled: !!rows.get('deadline_reminders')?.enabled },
  });
});

export const PUT = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  let tz = b.timezone;
  if (tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { throw new HttpError(400, 'Unknown time zone'); } await pb.collection('users').update(user.id, { timezone: tz }); }
  if (!tz) tz = (await pb.collection('users').getOne<any>(user.id, { fields: 'timezone' })).timezone || defaultTz();
  const rows = await load(user.id);
  const save = async (kind: ScheduleRecord['kind'], patch: Partial<ScheduleRecord>) => {
    const cur = rows.get(kind);
    const at = patch.at ?? cur?.at ?? DEFAULT_AT[kind];
    const enabled = patch.enabled ?? cur?.enabled ?? false;
    const weekdays = patch.weekdays ?? cur?.weekdays ?? [];
    const fields = { firm: user.firm, user: user.id, kind, enabled, at, tz, weekdays, channels: patch.channels ?? cur?.channels ?? ['app'], next_run: enabled && kind !== 'deadline_reminders' ? nextRunAt(at, tz!, weekdays, new Date()).toISOString() : '' };
    if (cur) await pb.collection('schedules').update(cur.id, fields); else await pb.collection('schedules').create(fields);
  };
  const slot = (s: z.infer<typeof Slot>) => ({ enabled: s.enabled, ...(s.at ? { at: s.at } : {}), ...(s.weekdays ? { weekdays: s.weekdays } : {}), ...(s.email !== undefined ? { channels: s.email ? ['app', 'email'] as ('app' | 'email')[] : ['app'] as ('app' | 'email')[] } : {}) });
  if (b.morning) await save('brief_morning', slot(b.morning));
  if (b.evening) await save('brief_evening', slot(b.evening));
  if (b.reminders) await save('deadline_reminders', { enabled: b.reminders.enabled });
  // A changed time zone moves the briefs that are already on.
  if (b.timezone && !b.morning && rows.get('brief_morning')?.enabled) await save('brief_morning', {});
  if (b.timezone && !b.evening && rows.get('brief_evening')?.enabled) await save('brief_evening', {});
  await audit({ firm: user.firm, actor: user, type: 'brief.settings', summary: `${user.name} changed their brief and reminder settings`, resourceType: 'user', resourceId: user.id });
  return Response.json({ ok: true });
});
