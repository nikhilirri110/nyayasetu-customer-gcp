import { db } from '../src/pb.js';
const pb = await db();
const a = await pb.collection('approvals').getFullList<any>({ filter: 'status = "pending"', expand: 'matter' });
for (const x of a) console.log(x.id, '|', x.action, '|', x.expand?.matter?.number, '|', x.title);
process.exit(0);
