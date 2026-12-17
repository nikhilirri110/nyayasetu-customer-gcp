// /api/os/devices: the phones signed in to the mobile app, for push notices.
//   POST {platform, token, app_version, locale} → {id}
//     Registers this phone for the signed-in lawyer. One row per push token:
//     the same phone registering again updates its row, and a token that moves
//     to another lawyer (a shared or handed-on phone) is reassigned to them
//     with their notices starting from the defaults.
//     Audited when the phone is new or changes hands, not on every launch.
//     A lawyer keeps at most MAX_PHONES rows: beyond that, the longest unseen go.
import { z } from 'zod';
import { adminPb, audit, handle, jsonBody, requireUser } from '@/lib/os/server';
import type { DeviceRecord } from '@/lib/os/types';

const Register = z.object({
  platform: z.enum(['ios', 'android']),
  token: z.string().trim().min(8).max(1024),
  app_version: z.string().trim().max(32).optional(),
  locale: z.string().trim().max(16).optional(),
});

const MAX_PHONES = 20;

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Register.parse(await jsonBody(req));
  const pb = await adminPb();
  const devices = pb.collection('devices');
  const find = async () => (await devices.getList<DeviceRecord>(1, 1, { filter: pb.filter('token = {:t}', { t: b.token }) })).items[0];

  const seen = { platform: b.platform, app_version: b.app_version || '', locale: b.locale || '', last_seen: new Date().toISOString() };
  const claim = (row: DeviceRecord) => devices.update<DeviceRecord>(row.id, row.user === user.id
    ? { firm: user.firm, ...seen }
    : { firm: user.firm, user: user.id, push_enabled: true, prefs: {}, ...seen });

  let row = await find();
  let fresh = !row || row.user !== user.id;   // a new phone, or one changing hands
  if (row) {
    row = await claim(row);
  } else {
    try {
      row = await devices.create<DeviceRecord>({ firm: user.firm, user: user.id, token: b.token, push_enabled: true, prefs: {}, ...seen });
    } catch (err) {
      // Two requests for one new token: the unique index let the other in first.
      const other = await find();
      if (!other) throw err;
      fresh = other.user !== user.id;
      row = await claim(other);
    }
  }
  if (fresh) {
    await audit({
      firm: user.firm, actor: user, type: 'device.registered', summary: `${user.name} turned on notifications on a ${b.platform === 'ios' ? 'iPhone' : 'Android phone'}`,
      detail: { platform: b.platform, app_version: b.app_version || '' }, resourceType: 'device', resourceId: row.id,
    });
    // Tokens that were never signed out (reinstalls, wiped phones) pile up; keep the newest.
    const mine = await devices.getFullList<DeviceRecord>({ filter: pb.filter('user = {:u}', { u: user.id }), sort: '-last_seen', fields: 'id,last_seen' });
    for (const old of mine.filter((d) => d.id !== row!.id).slice(MAX_PHONES - 1)) {
      try { await devices.delete(old.id); } catch { /* already gone */ }
    }
  }
  return Response.json({ id: row.id });
});
