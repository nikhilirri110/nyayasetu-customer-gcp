// Run inside ns-console-app (it reaches the firm over the firm's edge network
// and the console database with its own superuser):
//   docker exec -i ns-console-app node --input-type=module - <json> < register-firm.mjs
// json: {sub, name, admin:{name,email}, license, version, console_key, by}
// Sets up the firm and its first admin on the instance, applies the license,
// and records the firm in the console (ns_firms, ns_events). The same steps
// the console's onboarding runs after `ns provision`.
const a = JSON.parse(process.argv[2] || '{}');
const inst = async (path, method, body) => {
  const r = await fetch(`http://ns-${a.sub}-app:3000/api/ns${path}`, { method, headers: { Authorization: `Bearer ${a.console_key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${r.status} ${j.error || ''}`);
  return j;
};
const base = process.env.OS_PB_URL;
const tok = (await (await fetch(`${base}/api/collections/_superusers/auth-with-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identity: process.env.OS_PB_ADMIN_EMAIL, password: process.env.OS_PB_ADMIN_PASSWORD }) })).json()).token;
const pb = async (path, method = 'GET', body) => {
  const r = await fetch(`${base}${path}`, { method, headers: { Authorization: tok, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const made = await inst('/firm', 'POST', { name: a.name, admin: a.admin, license: a.license });
await inst('/license', 'PUT', a.license);
const found = await pb(`/api/collections/ns_firms/records?filter=${encodeURIComponent(`sub = "${a.sub}"`)}`);
const rec = found.items[0] || await pb('/api/collections/ns_firms/records', 'POST', { sub: a.sub, name: a.name, server: 'india-1', status: 'active', auto_upgrade: false, license: a.license, admin_name: a.admin.name, admin_email: a.admin.email, version: a.version, console_key: a.console_key });
if (found.items[0]) await pb(`/api/collections/ns_firms/records/${rec.id}`, 'PATCH', { status: 'active', version: a.version, console_key: a.console_key, license: a.license });
const ev = (kind, summary, detail = {}) => pb('/api/collections/ns_events/records', 'POST', { firm: rec.id, kind, summary, detail, by: a.by || 'ns onboard' });
await ev('onboarded', `${a.by || 'ns onboard'} onboarded ${a.name}`);
await ev('provision.containers', `Containers up on ${a.version}`);
const invite = made.links?.[0];
await ev('provision.firm', invite ? `Firm set up; invitation ${invite.emailed ? 'emailed' : 'NOT emailed'} to ${invite.email}` : 'Firm already set up', { invite_link: invite?.link || '' });
await ev('provision.done', `${a.sub}.nyayasetu.councilgpt.com is live`);
console.log(JSON.stringify({ sub: a.sub, firm: made.firm, created: made.created, emailed: invite?.emailed ?? null }));
