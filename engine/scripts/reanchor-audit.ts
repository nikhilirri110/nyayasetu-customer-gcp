// One-time: re-anchor the LOCAL demo audit chain after switching to canonical
// JSON hashing (PocketBase stores JSON with sorted keys). Records that it did so.
import { db } from '../src/pb.js';
import { chainHash, audit } from '../src/audit.js';
const pb = await db();
const firms = await pb.collection('firms').getFullList();
for (const f of firms) {
  const events = await pb.collection('events').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: f.id }), sort: 'created,id' });
  let prev = '';
  for (const e of events) {
    const hash = chainHash(prev, e);
    if (e.prev_hash !== prev || e.hash !== hash) await pb.collection('events').update(e.id, { prev_hash: prev, hash });
    prev = hash;
  }
  await audit({ firm: f.id, type: 'audit.reanchored', actorType: 'system', actorLabel: 'System', summary: `Audit chain re-anchored with canonical JSON hashing (${events.length} events). Local development environment only (removed synthetic demo matters — real data only).` });
  console.log(f.slug, events.length);
}
process.exit(0);
