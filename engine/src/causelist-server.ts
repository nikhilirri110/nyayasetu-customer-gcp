// Nyaya Setu: the shared cause-list reader. One process on the server asks the
// Telangana and Andhra Pradesh High Courts for their lists (with the existing
// per-site gates: one request at a time, a second apart) and answers every
// firm engine from a 10 minute cache; identical requests in flight are joined.
// No database, no secrets. Run: npx tsx src/causelist-server.ts (port 8797).
import { createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { BlockedError } from './causelist/fetcher.js';
import { PROVIDERS } from './causelist/index.js';
import type { CourtCode, CourtProvider } from './causelist/types.js';

const TTL_MS = 10 * 60_000;

export async function startCauselistServer(port = 8797, providers: Record<CourtCode, CourtProvider> = PROVIDERS): Promise<{ url: string; server: Server; close: () => Promise<void> }> {
  const cache = new Map<string, { at: number; status: number; body: string }>();
  const inflight = new Map<string, Promise<{ status: number; body: string }>>();

  async function answer(key: string, work: () => Promise<unknown>) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit;
    let p = inflight.get(key);
    if (!p) {
      p = work().then(
        (v) => ({ status: 200, body: JSON.stringify(v) }),
        (e: any) => ({ status: e instanceof BlockedError ? 503 : Number(e?.status) >= 400 ? Number(e.status) : 502, body: JSON.stringify({ error: String(e?.message || e).slice(0, 300), blocked: e instanceof BlockedError }) }),
      ).then((r) => { if (r.status === 200) cache.set(key, { at: Date.now(), ...r }); return r; }).finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return p;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    const send = (status: number, body: string, site = '') => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...(site ? { 'X-Court-Site': site } : {}) });
      res.end(body);
    };
    if (url.pathname === '/healthz') return send(200, '{"ok":true}');
    const m = url.pathname.match(/^\/causelist\/(TSHC|APHC)\/(?:(dates)|(\d{4}-\d{2}-\d{2})\/(halls|hall))$/);
    if (!m) return send(404, '{"error":"Not found"}');
    const p = providers[m[1] as CourtCode];
    try {
      if (m[2] === 'dates') { const r = await answer(`${m[1]}/dates`, () => p.listDates()); return send(r.status, r.body, p.site); }
      const date = m[3];
      if (m[4] === 'halls') { const r = await answer(`${m[1]}/${date}/halls`, () => p.listHalls(date)); return send(r.status, r.body, p.site); }
      if (req.method !== 'POST') return send(405, '{"error":"POST a hall"}');
      let raw = '';
      for await (const c of req) { raw += c; if (raw.length > 10_000) return send(413, '{"error":"Too large"}'); }
      const hall = JSON.parse(raw || '{}');
      if (!hall?.code || !hall?.name) return send(400, '{"error":"A hall needs code and name"}');
      const r = await answer(`${m[1]}/${date}/hall/${hall.code}/${hall.name}`, () => p.fetchHall(date, { code: String(hall.code), name: String(hall.name) }));
      return send(r.status, r.body, p.site);
    } catch (e: any) {
      return send(500, JSON.stringify({ error: String(e?.message || e).slice(0, 300) }));
    }
  });
  await new Promise<void>((resolve) => server.listen(port, '0.0.0.0', resolve));
  const addr = server.address();
  const actual = typeof addr === 'object' && addr ? addr.port : port;
  return { url: `http://127.0.0.1:${actual}`, server, close: () => new Promise((r) => server.close(() => r())) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT || 8797);
  startCauselistServer(port).then(() => console.log(`[causelist] shared reader on :${port}`));
}
