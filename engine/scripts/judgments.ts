import { db } from '../src/pb.js';
const pb = await db();
const m = await pb.collection('matters').getFirstListItem(pb.filter('number = {:n}', { n: process.argv[2] || '24-1182' }));
const is = await pb.collection('issues').getFullList<any>({ filter: pb.filter('matter = {:m} && status = "needs_judgment"', { m: m.id }), expand: 'source' });
for (const i of is) console.log(`- [${i.severity}] ${i.title} | ${i.expand?.source?.title} ${i.section} | consent ${i.consent_required} | council ${i.council?.verdict}${i.council?.agree === false ? ' DISAGREE' : ''} | readings ${i.readings?.length || 0}\n   ${(i.action_required.split('Why this needs you:')[1] || '').trim().slice(0, 220)}`);
process.exit(0);
