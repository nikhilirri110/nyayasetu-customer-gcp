import { db } from '../src/pb.js';
const pb = await db();
const number = process.argv[2] || '24-1182';
const m = await pb.collection('matters').getFirstListItem(pb.filter('number = {:n}', { n: number }));
const p = await pb.collection('plans').getFirstListItem(pb.filter('matter = {:m} && status = "proposed"', { m: m.id }), { sort: '-created' });
const u = await pb.collection('users').getFirstListItem('role = "associate"');
await pb.collection('plans').update(p.id, { status: 'approved', approved_by: u.id, approved_at: new Date().toISOString() });
console.log('approved', p.id);
process.exit(0);
