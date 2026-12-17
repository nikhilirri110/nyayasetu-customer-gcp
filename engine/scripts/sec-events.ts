import { db } from '../src/pb.js';
const pb = await db();
const e = await pb.collection('events').getFullList<any>({ filter: 'type = "security.untrusted_content" || type = "monitor.triggered"', sort: '-created' });
for (const x of e.slice(0, 5)) console.log(x.type, '|', x.summary, '|', JSON.stringify(x.detail?.flags || '').slice(0, 300));
process.exit(0);
