// GET /api/os/audit-verify: verify the firm-wide audit chain (admins, partners).
import { adminPb, requireUser, handle, chainHash, HttpError } from '@/lib/os/server';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (!['admin', 'partner'].includes(user.role)) throw new HttpError(403, 'Admins and partners only');
  const pb = await adminPb();
  const events = await pb.collection('events').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), sort: 'created,id' });
  const hashes = new Set(events.map((e) => e.hash));
  // A purged matter's events are gone; its tombstone keeps their hashes so the chain around them still verifies.
  const stones = await pb.collection('deletion_tombstones').getFullList<any>({ filter: pb.filter('firm = {:f} && kind = "matter"', { f: user.firm }), fields: 'removed_hashes' }).catch(() => []);
  for (const t of stones) for (const h of Array.isArray(t.removed_hashes) ? t.removed_hashes : []) hashes.add(String(h));
  let tampered = 0, orphaned = 0;
  for (const e of events) {
    if (chainHash(e.prev_hash || '', { type: e.type, summary: e.summary, actor_label: e.actor_label, matter: e.matter, resource_id: e.resource_id, detail: e.detail }) !== e.hash) tampered++;
    if (e.prev_hash && !hashes.has(e.prev_hash)) orphaned++;
  }
  return Response.json({ events: events.length, tampered, orphaned, ok: tampered === 0 && orphaned === 0, checked_at: new Date().toISOString() });
});
