// Pre-stage the Meridian judgment calls as the responsible partner (demo persona).
import PocketBase from 'pocketbase';
import { db } from '../src/pb.js';
const admin = await db();
const m = await admin.collection('matters').getFirstListItem('number = "24-1182"');
const issues = await admin.collection('issues').getFullList<any>({ filter: admin.filter('matter = {:m} && status = "needs_judgment"', { m: m.id }) });
const pb = new PocketBase('http://127.0.0.1:8091');
await pb.collection('users').authWithPassword('j.smith@ashfordkeane.com', 'councilgpt-demo');
const decide = (title: string) => {
  const t = title.toLowerCase();
  if (t.includes('termination') && t.includes('supply') || t.includes('no-notice') || t.includes('kestrel')) return 'Seek Kestrel consent under §11.2 before signing and make it a closing condition. Pursue a combined consent-and-release with Kestrel (settle the ~$2.4M invoice claim within the $2.6M special indemnity). Do not accept the 18-month termination fee: require Seller to bear any fee as a Transaction Expense.';
  if (t.includes('caspian') || t.includes('ip')) return 'Require a Caspian written waiver of the §13.2 buy-out right as a condition to signing. If not obtained by May 9, escalate to Meridian’s Deputy GC for a price discussion.';
  if (t.includes('exclusiv')) return 'Adopt Reading A (Affiliates includes Meridian post-closing). Seek an Orion amendment carving out Meridian and its pre-closing Affiliates; add a specific indemnity for pre-amendment breach.';
  if (t.includes('competitor') || t.includes('northwind')) return 'Meridian is not within the Competitor definition (not listed; different end markets). No Northwind consent needed at signing — monitor for any amendment. Confirm with the client’s commercial team.';
  if (t.includes('280g') || t.includes('gross-up')) return 'Do not accept the gross-up at Buyer cost. Seller to bear 280G gross-up and excess severance as Transaction Expenses; seek a 280G shareholder vote waiver pre-closing.';
  if (t.includes('retention')) return 'Seller funds the $3.1M single-trigger retention pool at closing (Transaction Expense). Meridian to offer new double-trigger retention to 6 named key employees post-closing.';
  return 'Accepted as reported; handle through standard SPA protections.';
};
for (const i of issues) {
  const res = await fetch(`http://localhost:3100/api/os/issues/${i.id}`, {
    method: 'POST', headers: { Authorization: `Bearer ${pb.authStore.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'resolve', resolution: decide(i.title), ...(i.readings?.length ? { reading: i.readings[0].label } : {}) }),
  });
  console.log(res.status, i.title);
}
process.exit(0);
