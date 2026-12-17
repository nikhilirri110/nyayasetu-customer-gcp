// Lisa's browser service. Two doors:
//  - internal HTTP (the engine, x-browser-key): drive and manage a browser. A
//    browser belongs to a matter (:id = matter id) or to one lawyer (:id = user id).
//      POST /s/:user/act      {action, ...}   goto|snapshot|describe|click|type|select|check|press|scroll|back|screenshot
//      GET  /s/:user/state                    {control, note, task, url, open}
//      POST /s/:user/control  {to, note?}      agent|human (who drives)
//      POST /s/:user/task     {task, note?}    the task Lisa is on ("" when done)
//      POST /s/:user/upload?name=&ref=  (raw bytes, up to 50 MB) set a file on a file input (upload.ts)
//      POST /s/:user/close | /s/:user/forget
//  - the live view (/browser/ws?t=ticket, routed by Traefik): frames out, the
//    lawyer's mouse and keyboard in while they hold control.
// Agent actions are refused while the lawyer holds control.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { WebSocketServer } from 'ws';
import { config, Sessions } from './session.js';
import { verifyTicket } from './ticket.js';
import { readLimited, uploadName } from './upload.js';

if (process.env.NODE_ENV === 'production' && config.key.length < 24) throw new Error('BROWSER_KEY (24+ characters) is required, failing closed.');

const sessions = new Sessions();

// A stray rejection is logged; anything thrown past every handler leaves the
// process in an unknown state, so close the browsers and exit (the container
// restarts). Messages only, never page content.
const firstLine = (e: any) => String(e?.message || e).split(/\r?\n/)[0].slice(0, 200);
process.on('unhandledRejection', (e: any) => console.log(`[browser] unhandled rejection: ${firstLine(e)}`));
process.on('uncaughtException', (e: any) => {
  console.log(`[browser] uncaught exception, exiting: ${firstLine(e)}`);
  void shutdown(1);
});
let stopping = false;
async function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  // Close every Chrome cleanly so profiles (saved sign-ins) are flushed to disk.
  const timer = setTimeout(() => process.exit(code), 20_000);
  timer.unref();
  await sessions.closeAll().catch(() => {});
  process.exit(code);
}
process.on('SIGTERM', () => { console.log('[browser] SIGTERM: closing browsers'); void shutdown(0); });
process.on('SIGINT', () => { void shutdown(0); });

// The engine names the firm a browser belongs to (optional, for its profile directory).
const firmOf = (req: IncomingMessage) => { const f = String(req.headers['x-browser-firm'] || ''); return /^[a-z0-9]{6,40}$/.test(f) ? f : undefined; };

function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > 256_000) throw new Error('Request too large'); chunks.push(c as Buffer); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

async function act(user: string, b: any, firm?: string) {
  const s = sessions.peek(user)?.open ? sessions.get(user, firm) : await sessions.admit(user, firm);
  if (s.control === 'human') return { status: 409, data: { paused: true, error: 'The lawyer is driving the browser right now.' } };
  const a = String(b.action || '');
  switch (a) {
    case 'goto': await s.goto(String(b.url || '')); break;
    case 'snapshot': return { status: 200, data: await s.snapshot() };
    case 'describe': return { status: 200, data: { element: await s.describe(String(b.ref || '')) } };
    case 'click': await s.click(String(b.ref || '')); break;
    case 'type': await s.type(String(b.ref || ''), String(b.text ?? ''), b.enter === true); break;
    case 'select': await s.select(String(b.ref || ''), String(b.option ?? '')); break;
    case 'check': await s.check(String(b.ref || ''), b.on !== false); break;
    case 'press': await s.press(String(b.key || 'Enter').slice(0, 30)); break;
    case 'scroll': await s.scroll(b.direction !== 'up'); break;
    case 'back': await s.back(); break;
    case 'screenshot': return { status: 200, data: { jpeg: await s.screenshot() } };
    default: return { status: 400, data: { error: `Unknown action ${a.slice(0, 30)}` } };
  }
  const p = s.page;
  return { status: 200, data: { ok: true, url: p?.url() || '', title: await p?.title().catch(() => '') } };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://browser');
  if (url.pathname === '/healthz') return send(res, 200, { ok: true, active: sessions.active, max: config.max });
  const m = /^\/s\/([a-z0-9]{6,40})\/(act|state|control|task|close|forget|upload)$/.exec(url.pathname);
  if (!m) return send(res, 404, { error: 'not found' });
  if (!config.key || req.headers['x-browser-key'] !== config.key) return send(res, 401, { error: 'unauthorized' });
  const [, user, op] = m;
  const at = Date.now();
  try {
    if (op === 'state') {
      const s = sessions.peek(user);
      return send(res, 200, s ? s.state() : { type: 'state', control: 'agent', note: '', task: '', url: '', open: false });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    if (op === 'upload') {
      // Raw bytes, not JSON: read with its own limit. Refused while the lawyer drives, like any agent action.
      const name = uploadName(url.searchParams.get('name'));
      if (!name) return send(res, 400, { error: 'Name the file.' });
      const s = sessions.peek(user);
      if (!s?.open) return send(res, 409, { error: 'The browser is not open.' });
      if (s.control === 'human') return send(res, 409, { paused: true, error: 'The lawyer is driving the browser right now.' });
      const bytes = await readLimited(req);
      const out = await s.upload(name, bytes, url.searchParams.get('ref'));
      console.log(`[browser] upload user=${user} bytes=${out.size} ${Date.now() - at}ms`);
      return send(res, 200, { ok: true, ...out });
    }
    const b = await body(req);
    if (op === 'act') {
      const r = await act(user, b, firmOf(req));
      console.log(`[browser] act ${String(b.action).slice(0, 20)} user=${user} ${r.status} ${Date.now() - at}ms`);
      return send(res, r.status, r.data);
    }
    const s = sessions.get(user, firmOf(req));
    if (op === 'control') { s.setControl(b.to === 'human' ? 'human' : 'agent', typeof b.note === 'string' ? b.note.slice(0, 300) : undefined); return send(res, 200, s.state()); }
    if (op === 'task') { s.task = String(b.task || '').slice(0, 40); s.note = String(b.note || '').slice(0, 300); if (!s.task) s.control = 'agent'; s.broadcastState(); return send(res, 200, s.state()); }
    if (op === 'close') { await s.close(); return send(res, 200, { ok: true }); }
    if (op === 'forget') { await s.forget(); return send(res, 200, { ok: true }); }
  } catch (err: any) {
    console.log(`[browser] ${op} failed user=${user} ${Date.now() - at}ms: ${String(err?.message || err).split('\n')[0].slice(0, 160)}`);
    return send(res, err?.status || 400, { error: String(err?.message || err).split('\n')[0].slice(0, 300) });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 64_000 });
wss.on('error', (e) => console.log(`[browser] websocket server error: ${String(e?.message || e).slice(0, 160)}`));

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', 'http://browser');
  const origin = String(req.headers.origin || '');
  const t = url.pathname === '/browser/ws' ? verifyTicket(url.searchParams.get('t') || '', config.key) : null;
  if (!t || (origin && config.allowedOrigins.length && !config.allowedOrigins.includes(origin))) {
    console.log(`[browser] refused live view: ${!t ? 'bad or expired ticket' : 'origin not allowed'}`);
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  // A socket error before the upgrade completes must not crash the process.
  socket.on('error', () => socket.destroy());
  wss.handleUpgrade(req, socket, head, async (ws) => {
    // An oversized or malformed frame emits 'error': end this view only.
    ws.on('error', (e) => { console.log(`[browser] live view error: ${String(e?.message || e).slice(0, 120)}`); ws.terminate(); });
    let s;
    const scope = t.s || t.u;
    try { s = await sessions.admit(scope, t.f); } catch (err: any) {
      ws.send(JSON.stringify({ type: 'error', message: String(err?.message || err).slice(0, 200) }));
      ws.close(1013, 'busy');
      return;
    }
    console.log(`[browser] live view opened browser=${scope} user=${t.u}`);
    s.addViewer(ws);
    ws.on('message', (data) => {
      let msg: any;
      try { msg = JSON.parse(String(data)); } catch { return; }
      if (msg?.type === 'take') s.setControl('human', 'You are driving. Hand back to Lisa when you are done.');
      else if (msg?.type === 'return') s.setControl('agent', s.task ? 'Lisa is driving again.' : '');
      else void s.human(msg).catch(() => {});
    });
    ws.on('close', () => console.log(`[browser] live view closed browser=${scope} user=${t.u}`));
  });
});

server.listen(config.port, () => console.log(`[browser] Lisa's browser on :${config.port}, up to ${config.max} at once`));
