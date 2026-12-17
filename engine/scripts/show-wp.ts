import { db } from '../src/pb.js';
const pb = await db();
const kind = process.argv[2] || 'diligence_memo';
const w = await pb.collection('work_products').getFirstListItem<any>(pb.filter('kind = {:k} && status != "superseded"', { k: kind }), { sort: '-created' });
console.log(w.title, '| v', w.version, '| citations', w.citations_verified, '/', w.citations_total, '| file', w.file, '| data', JSON.stringify(w.data).slice(0, 300));
console.log(w.content.slice(0, Number(process.argv[3] || 6000)));
process.exit(0);
