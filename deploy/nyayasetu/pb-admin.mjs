// Run inside a Nyaya Setu app container (it has OS_PB_* in its environment):
//   docker exec -i ns-<sub>-app node --input-type=module - <command> [name] < pb-admin.mjs
// Commands: create <name> | delete <name> | restore <name> | list
// PocketBase backups hold the database and, with files on local disk (Nyaya
// Setu), every uploaded file.
const [cmd, name] = process.argv.slice(2);
const base = process.env.OS_PB_URL || 'http://pocketbase:8090';
const auth = await fetch(`${base}/api/collections/_superusers/auth-with-password`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identity: process.env.OS_PB_ADMIN_EMAIL, password: process.env.OS_PB_ADMIN_PASSWORD }),
}).then((r) => r.json());
if (!auth.token) { console.error('pb-admin: superuser sign-in failed'); process.exit(2); }
const h = { Authorization: auth.token, 'Content-Type': 'application/json' };
const ok = async (r) => { if (!r.ok) { console.error(`pb-admin: ${cmd} failed (${r.status}) ${await r.text()}`); process.exit(1); } return r; };
if (cmd === 'create') await ok(await fetch(`${base}/api/backups`, { method: 'POST', headers: h, body: JSON.stringify({ name }), signal: AbortSignal.timeout(30 * 60_000) }));
else if (cmd === 'delete') await ok(await fetch(`${base}/api/backups/${encodeURIComponent(name)}`, { method: 'DELETE', headers: h }));
else if (cmd === 'restore') await ok(await fetch(`${base}/api/backups/${encodeURIComponent(name)}/restore`, { method: 'POST', headers: h }));
else if (cmd === 'list') console.log(JSON.stringify(await (await ok(await fetch(`${base}/api/backups`, { headers: h }))).json()));
else { console.error('pb-admin: create|delete|restore|list'); process.exit(64); }
