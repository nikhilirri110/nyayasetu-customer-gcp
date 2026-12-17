#!/usr/bin/env node
// Replay a recorded listening-mode conversation through a site, the way the
// phone sends it: create a conversation, upload the saved pieces in order
// (seq 0, 1, 2 ..., final on the last), Stop and process, then wait until Lisa
// is done and print the speakers, summary, match and missing items.
//
//   node scripts/replay-conversation.mjs <fixture dir> [options]
//
// The fixture dir holds conversation.json (the PocketBase record) and the
// piece files it lists in `audio` (piece_0000_*.m4a ...). Real recordings are
// kept outside the repo (for example ~/councilgpt-os-release/fixtures/).
//
// Options (or environment):
//   --site URL      app address (REPLAY_SITE, default http://localhost:3100)
//   --email EMAIL   sign in with this account (REPLAY_EMAIL) and REPLAY_PASSWORD
//   --token TOKEN   or use an existing session token (REPLAY_TOKEN)
//   --matter ID     start the conversation inside this matter
//   --pace N        seconds between pieces (default 0; 15 is real time)
//   --no-process    upload only, leave it recording
//
// Local stack (os-mobile/tool/dev-backend.sh): the demo partner signs in with
// REPLAY_EMAIL=j.smith@ashfordkeane.com and REPLAY_PASSWORD=$DEMO_PASSWORD.
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, env, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : process.env[env] ?? dflt;
};
const dir = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!dir) {
  console.error('usage: node scripts/replay-conversation.mjs <fixture dir> [--site URL] [--email EMAIL | --token TOKEN]');
  process.exit(2);
}
const site = opt('site', 'REPLAY_SITE', 'http://localhost:3100').replace(/\/$/, '');
// PocketBase is reached through the site's /pb door, as the phone does.
const pbUrl = `${site}/pb`;
const pace = Number(opt('pace', 'REPLAY_PACE', '0')) || 0;
const matter = opt('matter', 'REPLAY_MATTER', '');
const processIt = !args.includes('--no-process');

async function signIn() {
  const token = opt('token', 'REPLAY_TOKEN', '');
  if (token) return token;
  const email = opt('email', 'REPLAY_EMAIL', '');
  const password = process.env.REPLAY_PASSWORD || '';
  if (!email || !password) throw new Error('Give --token, or --email with REPLAY_PASSWORD in the environment');
  const r = await fetch(`${pbUrl}/api/collections/users/auth-with-password`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: email, password }),
  });
  if (!r.ok) throw new Error(`Sign in failed: ${r.status} ${await r.text()}`);
  return (await r.json()).token;
}

async function api(token, path, init = {}) {
  const r = await fetch(`${site}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  if (!r.ok) throw new Error(`${init.method || 'GET'} ${path}: ${r.status} ${typeof body === 'string' ? body : body.error || JSON.stringify(body)}`);
  return body;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = resolve(dir);
const rec = JSON.parse(await readFile(join(root, 'conversation.json'), 'utf8'));
const pieces = [...(rec.audio || [])].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
if (!pieces.length) throw new Error('conversation.json lists no audio pieces');

const token = await signIn();
const { id } = await api(token, '/api/os/conversations', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ mode: 'listening', ...(matter ? { matter } : {}) }),
});
console.log(`conversation ${id} on ${site} (${pieces.length} pieces)`);

for (const [n, p] of pieces.entries()) {
  const fd = new FormData();
  fd.append('audio', new Blob([await readFile(join(root, p.file))], { type: 'audio/mp4' }), p.file.replace(/_[a-z0-9]+(\.[a-z0-9]+)$/i, '$1'));
  fd.append('seq', String(n));
  if (p.seconds) fd.append('seconds', String(p.seconds));
  if (n === pieces.length - 1) fd.append('final', '1');
  const t0 = Date.now();
  const r = await api(token, `/api/os/conversations/${id}/audio`, { method: 'POST', body: fd });
  console.log(`  piece ${n}: +${r.segments_added} lines in ${((Date.now() - t0) / 1000).toFixed(1)} s${r.error ? `  ERROR ${r.error}` : ''}`);
  if (pace && n < pieces.length - 1) await sleep(pace * 1000);
}

if (!processIt) { console.log('left recording (--no-process)'); process.exit(0); }
await api(token, `/api/os/conversations/${id}/process`, { method: 'POST' });
const t0 = Date.now();
let c;
for (;;) {
  await sleep(3000);
  c = await api(token, `/pb/api/collections/conversations/records/${id}`);
  const p = c.progress ? ` ${c.progress.stage} ${c.progress.pct ?? ''}%` : '';
  process.stdout.write(`\r  ${c.status}${p} ${Math.round((Date.now() - t0) / 1000)} s   `);
  if (['ready', 'failed', 'filed'].includes(c.status)) break;
  if (Date.now() - t0 > 15 * 60_000) { console.log('\ngave up after 15 min'); process.exit(1); }
}
console.log(`\n${c.status} after ${Math.round((Date.now() - t0) / 1000)} s${c.error ? `: ${c.error}` : ''}`);
console.log('speakers:', (c.speakers || []).map((s) => `${s.label}=${s.name ? `${s.name} ` : ''}${s.role} ${s.confidence}`).join(', '));
console.log('lines:', (c.segments || []).length, 'languages:', (c.languages || []).join(','));
console.log('match:', c.match ? `${c.match.name || c.match.matter} ${c.match.score}` : 'none');
console.log('summary:', c.summary);
for (const g of c.gaps || []) console.log(`  missing: ${g.question}`);
