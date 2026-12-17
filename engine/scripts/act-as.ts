// Act as a demo user through the REAL app API (auth, policy, audit) — used to
// pre-stage the demo. Usage: npx tsx scripts/act-as.ts <email> <METHOD> <path> [json]
import PocketBase from 'pocketbase';
const [email, method, path, body] = process.argv.slice(2);
const pb = new PocketBase(process.env.OS_PB_URL || 'http://127.0.0.1:8091');
await pb.collection('users').authWithPassword(email, process.env.DEMO_PASSWORD || 'councilgpt-demo');
const res = await fetch(`${process.env.APP_URL || 'http://localhost:3100'}/api/os${path}`, {
  method, headers: { Authorization: `Bearer ${pb.authStore.token}`, 'Content-Type': 'application/json' }, body: body || undefined,
});
console.log(res.status, (await res.text()).slice(0, 400));
process.exit(0);
