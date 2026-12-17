import { db } from '../src/pb.js';
const pb = await db();
const u = await pb.collection('users').getFirstListItem<any>('email = "j.smith@ashfordkeane.com"');
const m = await pb.collection('matters').getFirstListItem<any>('number = "23-0412"');
const call = async (op: string, body: any) => {
  const t = Date.now();
  const r = await fetch(`http://127.0.0.1:8787/quick/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-engine-key': 'local-dev-engine-key' }, body: JSON.stringify({ ...body, firm: u.firm, user: { id: u.id, name: u.name }, surface: 'smoke' }) });
  const j = await r.json();
  console.log(`\n== ${op} ${r.status} ${((Date.now() - t) / 1000).toFixed(1)}s`, JSON.stringify(j).slice(0, 700));
};
await call('ask', { matter: m.id, question: 'Which contracts let the counterparty terminate on a change of control?' });
process.exit(0);
