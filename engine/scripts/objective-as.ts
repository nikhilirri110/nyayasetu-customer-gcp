// Give Nyaya Setu an objective through the real API, wait for the plan, approve it.
import PocketBase from 'pocketbase';
import { db } from '../src/pb.js';
const [email, number, objective] = process.argv.slice(2);
const admin = await db();
const m = await admin.collection('matters').getFirstListItem<any>(admin.filter('number = {:n}', { n: number }));
const pb = new PocketBase('http://127.0.0.1:8091');
await pb.collection('users').authWithPassword(email, 'councilgpt-demo');
const H = { Authorization: `Bearer ${pb.authStore.token}`, 'Content-Type': 'application/json' };
let r = await fetch(`http://localhost:3100/api/os/matters/${m.id}/objective`, { method: 'POST', headers: H, body: JSON.stringify({ objective }) });
const { plan } = await r.json();
console.log('objective', r.status, plan);
for (let i = 0; i < 100; i++) {
  await new Promise((res) => setTimeout(res, 4000));
  const p = await admin.collection('plans').getOne<any>(plan);
  if (p.status === 'proposed') {
    const steps = await admin.collection('plan_steps').getFullList<any>({ filter: admin.filter('plan = {:p}', { p: plan }), sort: 'seq' });
    console.log(p.summary); steps.forEach((s) => console.log(` - [${s.capability}] ${s.title}`));
    r = await fetch(`http://localhost:3100/api/os/plans/${plan}`, { method: 'POST', headers: H, body: JSON.stringify({ action: 'approve' }) });
    console.log('approve', r.status);
    break;
  }
  if (p.status === 'failed') { console.log('failed', p.error); break; }
}
process.exit(0);
