// LLM_PROVIDER=openrouter: Claude through OpenRouter with zero data retention
// enforced in code, not by an account setting. The Agent SDK talks to this
// loopback relay (ANTHROPIC_BASE_URL), which forwards each Messages request to
// OpenRouter's Anthropic-compatible endpoint with:
//   - the model id mapped (claude-opus-5-5 -> anthropic/claude-opus-5.5),
//   - provider: { zdr: true, data_collection: deny, allow_fallbacks: false,
//     only: the model's live ZDR endpoints (workflow/zdr.ts) },
// and refuses (fail closed) any model with no live ZDR endpoint. OpenRouter
// rejects a request whose allowed providers cannot serve it, so nothing falls
// back to a retaining provider. Streaming responses are piped through as is.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { zdrProviders } from './zdr.js';

export const RELAY_PORT = Number(process.env.OPENROUTER_RELAY_PORT || 8799);
const UPSTREAM = 'https://openrouter.ai/api';
// Longer than one model call's own 9-minute limit (llm.ts), so the caller times out first.
const RELAY_TIMEOUT_MS = 10 * 60_000;

/** claude-opus-5-5 -> anthropic/claude-opus-5.5; claude-sonnet-5 -> anthropic/claude-sonnet-5; ids with a slash pass through. */
export function openRouterModel(id: string): string {
  if (id.includes('/')) return id;
  const m = id.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?$/);
  return m ? `anthropic/claude-${m[1]}-${m[2]}${m[3] ? `.${m[3]}` : ''}` : id;
}

/** The body OpenRouter gets: mapped model and the ZDR pin. Null when the model has no ZDR endpoint. */
export function relayBody(body: any): any | null {
  const model = openRouterModel(String(body?.model || ''));
  const only = zdrProviders(model);
  if (!only.length) return null;
  return { ...body, model, provider: { zdr: true, data_collection: 'deny', allow_fallbacks: false, only } };
}

function fail(res: ServerResponse, status: number, message: string) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ type: 'error', error: { type: status === 400 ? 'invalid_request_error' : 'api_error', message } }));
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const path = (req.url || '').split('?')[0];
  if (req.method !== 'POST' || !/^\/v1\/messages(\/count_tokens)?$/.test(path)) return fail(res, 404, 'Only the Messages API is relayed.');
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  let body: any;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return fail(res, 400, 'Bad JSON'); }
  const out = relayBody(body);
  if (!out) return fail(res, 400, `${openRouterModel(String(body?.model || ''))} has no zero-data-retention endpoint on OpenRouter right now; refused (fail closed).`);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'X-Title': 'Nyaya Setu' };
  for (const h of ['anthropic-version', 'anthropic-beta', 'accept']) { const v = req.headers[h]; if (typeof v === 'string') headers[h] = v; }
  // The whole exchange, streaming included, is bounded; a client that hangs up stops the upstream call.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('OpenRouter relay timed out')), RELAY_TIMEOUT_MS);
  res.on('close', () => ctl.abort());
  let up: Response;
  try {
    up = await fetch(`${UPSTREAM}${path}`, { method: 'POST', headers, body: JSON.stringify(out), signal: ctl.signal });
  } catch (err: any) { clearTimeout(timer); return fail(res, 502, `OpenRouter unreachable: ${String(err?.message || err).slice(0, 200)}`); }
  try {
    res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json' });
    if (!up.body) { res.end(); return; }
    const reader = up.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } finally { clearTimeout(timer); }
}

let started = false;
export function startRelay(): Promise<void> {
  if (started) return Promise.resolve();
  started = true;
  return new Promise((resolve, reject) => {
    const srv = createServer((req, res) => { handle(req, res).catch((e) => { try { fail(res, 500, String(e?.message || e)); } catch { /* sent */ } }); });
    srv.on('error', reject);
    srv.listen(RELAY_PORT, '127.0.0.1', () => resolve());
  });
}
