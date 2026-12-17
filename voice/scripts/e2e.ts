// End to end through the real stack: app ticket -> gateway -> Gemini Live ->
// tool calls executed against the app as a demo user. Text in (no microphone).
// Usage: npx tsx scripts/e2e.ts "What is waiting for my approval?" [email]
import WebSocket from 'ws';

const APP = process.env.APP_URL || 'http://localhost:3000';
const question = process.argv[2] || 'Which matters am I on?';
const email = process.argv[3] || 'j.smith@ashfordkeane.com';
const password = process.env.DEMO_PASSWORD || 'councilgpt-demo';

const auth = await (await fetch(`${APP}/pb/api/collections/users/auth-with-password`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identity: email, password }),
})).json() as any;
if (!auth.token) { console.log('login failed'); process.exit(1); }
const H = { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' };

const s = await (await fetch(`${APP}/api/os/voice/session`, { method: 'POST', headers: H, body: JSON.stringify({ language: 'en-US', page: 'Today' }) })).json() as any;
if (!s.ticket) { console.log('session refused:', s.error); process.exit(1); }

// The app may give a path (/voice/ws, proxied by the app itself), like the browser resolves it.
const wsUrl = /^wss?:/.test(s.url) ? s.url : new URL(s.url, APP).toString().replace(/^http/, 'ws');
const ws = new WebSocket(`${wsUrl}?t=${encodeURIComponent(s.ticket)}`, { headers: { Origin: APP } });
let audio = 0, said = '', calls = 0, open = 0, answered = false, textMode = false;
const t0 = Date.now();
const finish = (code: number) => { console.log(`\nLisa said: ${said.trim()}\naudio ${audio} bytes, ${calls} tool call(s), ${((Date.now() - t0) / 1000).toFixed(1)} s`); ws.close(); process.exit(code); };
setTimeout(() => finish(1), 120_000);

ws.on('message', async (data, isBinary) => {
  if (isBinary) { audio += (data as Buffer).length; return; }
  const m = JSON.parse(data.toString());
  if (m.type === 'ready') {
    // Optional recap of a previous conversation (what the pet sends after a restart).
    if (process.env.HISTORY) ws.send(JSON.stringify({ type: 'history', text: process.env.HISTORY }));
    ws.send(JSON.stringify({ type: 'text', text: question }));
  }
  if (m.type === 'transcript' && m.role === 'lisa') said += m.text;
  if (m.type === 'mode') textMode = m.mode === 'text'; // typed questions get text replies, no audio
  if (m.type === 'tool_call') {
    calls++; open++;
    let response: any = { status: 'ok', message: `(${m.name} is a page action; pretend it succeeded)` };
    if (['list_matters', 'get_matter', 'list_issues', 'ask_lisa'].includes(m.name)) {
      const r = await fetch(`${APP}/api/os/voice/tool`, { method: 'POST', headers: H, body: JSON.stringify({ name: m.name, args: m.args }) });
      response = await r.json();
    }
    console.log(`tool ${m.name}(${JSON.stringify(m.args)}) -> ${response.status}: ${String(response.message).slice(0, 160).replace(/\s+/g, ' ')}`);
    ws.send(JSON.stringify({ type: 'tool_result', id: m.id, name: m.name, response }));
    open--; answered = true; said += ' | ';
  }
  // Done when a spoken turn ends with no tool pending, after any tool results were delivered.
  if (m.type === 'turn_complete' && (audio > 0 || textMode) && !open && (answered || !calls) && said.replace(/[\s|]/g, '')) {
    if (!calls || /\|\s*\S/.test(said)) finish(0);
  }
  if (m.type === 'error') console.log('error', m.message);
  if (m.type === 'ended') finish(1);
});
ws.on('unexpected-response', (_q, r) => { console.log('gateway refused', r.statusCode); process.exit(1); });
