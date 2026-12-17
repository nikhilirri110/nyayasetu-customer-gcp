// Nyaya Setu provisioner: the console's only way to change containers.
//   POST /jobs   {cmd, args}  headers x-ns-ts, x-ns-sig (sign.mjs) -> {id}
//   GET  /jobs/:id            same headers over "" body          -> {id, status, output}
// Jobs run one at a time through the `ns` script; only the commands below,
// with arguments that are plain words, are accepted.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { verify } from './sign.mjs';
import { allowed } from './jobs.mjs';

const KEY = process.env.NS_PROVISIONER_KEY || '';
if (KEY.length < 32) { console.error('[provisioner] NS_PROVISIONER_KEY is missing or short'); process.exit(1); }
const jobs = new Map();
let queue = Promise.resolve();

function run(job) {
  return new Promise((resolve) => {
    job.status = 'running';
    job.started = new Date().toISOString();
    const p = spawn('ns', [job.cmd, ...job.args], { env: process.env });
    p.on('error', (e) => { job.log += `\n${e.message}`; });
    p.stdout.on('data', (d) => { job.output += d; });
    p.stderr.on('data', (d) => { job.log += d; });
    p.on('close', (code) => {
      job.status = code === 0 ? 'done' : 'failed';
      job.code = code;
      job.finished = new Date().toISOString();
      job.output = job.output.slice(-20_000); job.log = job.log.slice(-20_000);
      resolve();
    });
  });
}

const server = createServer(async (req, res) => {
  const send = (s, o) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  let body = '';
  for await (const c of req) { body += c; if (body.length > 20_000) return send(413, { error: 'too large' }); }
  if (req.url === '/healthz') return send(200, { ok: true });
  if (!verify(KEY, req.headers['x-ns-ts'], req.method === 'GET' ? req.url : body, req.headers['x-ns-sig'])) return send(401, { error: 'unsigned' });
  if (req.method === 'POST' && req.url === '/jobs') {
    let j; try { j = JSON.parse(body); } catch { return send(400, { error: 'bad json' }); }
    const args = Array.isArray(j.args) ? j.args.map(String) : [];
    if (!allowed(j.cmd, args)) return send(400, { error: 'not allowed' });
    const job = { id: randomUUID(), cmd: j.cmd, args, status: 'queued', output: '', log: '', created: new Date().toISOString() };
    jobs.set(job.id, job);
    queue = queue.then(() => run(job));
    for (const [id, old] of jobs) if (Date.now() - Date.parse(old.created) > 24 * 3600_000) jobs.delete(id);
    return send(202, { id: job.id });
  }
  const m = req.method === 'GET' && req.url.match(/^\/jobs\/([0-9a-f-]{36})$/);
  if (m) { const job = jobs.get(m[1]); return job ? send(200, job) : send(404, { error: 'no such job' }); }
  return send(404, { error: 'not found' });
});
server.listen(8799, '0.0.0.0', () => console.log('[provisioner] listening on :8799'));
