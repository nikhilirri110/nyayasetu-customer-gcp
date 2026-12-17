import { db } from '../src/pb.js';
const pb = await db();
const g = await pb.collection('work_products').getFullList<any>({ filter: 'kind = "tabular_review" && status = "superseded"' });
for (const w of g) await pb.collection('work_products').update(w.id, { status: 'draft' });
console.log('restored', g.length);
process.exit(0);
