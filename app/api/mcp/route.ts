// /api/mcp — Nyaya Setu remote MCP server (Streamable HTTP, stateless, JSON responses).
// Clients: Claude Code (`claude mcp add --transport http …`), Claude.ai and
// ChatGPT connectors (OAuth 2.1 via /.well-known/oauth-protected-resource).
// Auth: `Authorization: Bearer cgpt_…` (personal token or OAuth access token).
// The token resolves to a real lawyer; every tool enforces that lawyer's
// matter boundary and writes to the audit trail.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { userFromToken } from '@/lib/os/tokens';
import { resourceMetadataUrl } from '@/app/api/oauth/_lib/oauth';
import { buildServer } from './_lib/tools';
import type { Caller } from './_lib/access';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version',
};

function withCors(res: Response) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function unauthorized(req: Request, error?: string, description?: string) {
  const parts = [`resource_metadata="${resourceMetadataUrl(req)}"`];
  if (error) parts.unshift(`error="${error}"`, `error_description="${String(description).replace(/[^ -~]/g, '').replace(/"/g, "'")}"`);
  return Response.json(
    { jsonrpc: '2.0', error: { code: -32001, message: description || 'Authorization required. Connect Nyaya Setu with OAuth or a personal token.' }, id: null },
    { status: 401, headers: { ...CORS, 'WWW-Authenticate': `Bearer ${parts.join(', ')}` } },
  );
}

async function authenticate(req: Request): Promise<Caller | Response> {
  const raw = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!raw) return unauthorized(req);
  // Only integration tokens are accepted here — never a browser session.
  if (!raw.startsWith('cgpt_')) return unauthorized(req, 'invalid_token', 'Use a Nyaya Setu integration token (cgpt_...)');
  const hit = await userFromToken(raw);
  if (!hit) return unauthorized(req, 'invalid_token', 'Token revoked or expired');
  const t = hit.token;
  if (String(t.name || '').startsWith('refresh:')) return unauthorized(req, 'invalid_token', 'Refresh tokens cannot call tools');
  if (t.kind === 'addin') return unauthorized(req, 'invalid_token', 'Office add-in tokens work only in the add-in');
  const scopes: string[] = Array.isArray(t.scopes) && t.scopes.length ? t.scopes : ['matters:read', 'lisa:ask', 'lisa:objective'];
  const client = t.kind === 'oauth' ? (t.client || t.name || 'OAuth app') : (t.name || (t.kind === 'addin' ? 'Office add-in' : 'Personal token'));
  return { user: hit.user, scopes, client, tokenId: t.id };
}

export async function POST(req: Request) {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;

  let body: unknown;
  try { body = await req.json(); } catch {
    return withCors(Response.json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }, { status: 400 }));
  }
  // Be lenient about Accept: some connectors send only application/json.
  const headers = new Headers(req.headers);
  headers.set('accept', 'application/json, text/event-stream');
  headers.set('content-type', 'application/json');
  const normalized = new Request(req.url, { method: 'POST', headers });

  const origin = new URL(resourceMetadataUrl(req)).origin;
  const server = buildServer(caller, origin);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const res = await transport.handleRequest(normalized, {
      parsedBody: body,
      authInfo: { token: 'redacted', clientId: caller.client, scopes: caller.scopes, extra: { user: caller.user.id } },
    });
    return withCors(res);
  } finally {
    // Stateless: one server per request.
    void transport.close().catch(() => {});
    void server.close().catch(() => {});
  }
}

// Stateless server: no server-initiated SSE stream and no sessions to delete.
async function notAllowed(req: Request) {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. POST JSON-RPC to this endpoint.' }, id: null }), {
    status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS', 'Content-Type': 'application/json' },
  });
}

export const GET = notAllowed;
export const DELETE = notAllowed;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Max-Age': '86400' } });
}
