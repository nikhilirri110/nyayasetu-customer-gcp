// Upload files to a matter through the real app API as a demo user.
import PocketBase from 'pocketbase';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
const [email, matterId, ...files] = process.argv.slice(2);
const pb = new PocketBase('http://127.0.0.1:8091');
await pb.collection('users').authWithPassword(email, 'councilgpt-demo');
const form = new FormData();
for (const f of files) form.append('files', new Blob([readFileSync(f)]), basename(f));
form.append('folder', 'incoming');
const res = await fetch(`http://localhost:3100/api/os/matters/${matterId}/sources`, { method: 'POST', headers: { Authorization: `Bearer ${pb.authStore.token}` }, body: form });
console.log(res.status, await res.text());
process.exit(0);
