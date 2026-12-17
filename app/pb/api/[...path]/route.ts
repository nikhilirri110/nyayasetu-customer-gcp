// Same-origin door to PocketBase for the browser, so the app works behind one
// public hostname (e.g. a tunnel to this machine) without exposing PocketBase
// itself. Only PocketBase's /api is forwarded, never the admin UI, and nothing
// that touches superuser accounts. Streams both ways, so realtime (SSE) and
// file downloads pass through unbuffered.
import type { NextRequest } from 'next/server';
import { terms } from '@/lib/os/country';

export const dynamic = 'force-dynamic';

const UPSTREAM = (process.env.OS_PB_URL || 'http://127.0.0.1:8091').replace(/\/$/, '');
const DROP_REQ = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port']);
const DROP_RES = new Set(['connection', 'content-length', 'content-encoding', 'transfer-encoding', 'keep-alive']);

// Allow-list, not a block-list: superusers are reachable by collection id
// (pbc_...) and by other spellings, so only the app's own surface passes.
// Collections by lowercase name only, never system ones (_x) or raw ids.
function allowed(path: string[]): boolean {
  const [head, coll] = path;
  if (head === 'health' || head === 'realtime' || head === 'files') return true;
  if (head !== 'collections' || !coll || path.length < 3) return false;
  return /^[a-z][a-z0-9_]*$/.test(coll) && !coll.startsWith('pbc_');
}

async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const sub = path.map(encodeURIComponent).join('/');
  if (!allowed(path)) return Response.json({ message: 'Not available.' }, { status: 404 });

  const headers = new Headers();
  req.headers.forEach((v, k) => { if (!DROP_REQ.has(k.toLowerCase())) headers.set(k, v); });
  const hasBody = !['GET', 'HEAD'].includes(req.method);

  let upstream: Response;
  try {
    upstream = await fetch(`${UPSTREAM}/api/${sub}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: hasBody ? req.body : undefined,
      // @ts-expect-error: required by Node's fetch when streaming a request body
      duplex: hasBody ? 'half' : undefined,
      redirect: 'manual',
      signal: req.signal,
      cache: 'no-store',
    });
  } catch {
    return Response.json({ message: `The ${terms().matter} database is not reachable.` }, { status: 502 });
  }

  const out = new Headers();
  upstream.headers.forEach((v, k) => { if (!DROP_RES.has(k.toLowerCase())) out.set(k, v); });
  if ((upstream.headers.get('content-type') || '').includes('text/event-stream')) {
    out.set('Cache-Control', 'no-cache, no-transform');
    out.set('X-Accel-Buffering', 'no');
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { forward as GET, forward as POST, forward as PATCH, forward as PUT, forward as DELETE, forward as HEAD };
