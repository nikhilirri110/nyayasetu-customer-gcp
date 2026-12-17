import { db } from '../src/pb.js';
const pb = await db();
const m = await pb.collection('matters').getFirstListItem('number = "24-1182"');
const memo = await pb.collection('work_products').getFirstListItem(pb.filter('matter = {:m} && kind = "diligence_memo" && status != "superseded"', { m: m.id }));
const matrix = await pb.collection('work_products').getFirstListItem(pb.filter('matter = {:m} && kind = "consent_matrix" && status != "superseded"', { m: m.id }));
const is = await pb.collection('issues').getFirstListItem(pb.filter('matter = {:m} && title ~ "Kestrel"', { m: m.id }));
console.log(JSON.stringify({ matter: m.id, memo: memo.id, matrix: matrix.id, issue: is.id }));
process.exit(0);
