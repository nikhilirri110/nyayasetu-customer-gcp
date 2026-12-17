// (server-only module — imported by route handlers only)
// Server-side helpers for /api/os/* routes: local-only superuser client,
// caller authentication, matter authorization, and the append-only,
// hash-chained audit trail.
import PocketBase from 'pocketbase';
import { createHash } from 'node:crypto';
import type { MatterRecord, UserRecord } from './types';
import { serverCountry, matterText, terms } from './country';

const PB_URL = process.env.OS_PB_URL || 'http://127.0.0.1:8091';

/** Hard guard: v5 must never touch hosted PocketBase data. */
export function assertLocalPocketBase(url: string = PB_URL) {
  const host = new URL(url).hostname;
  const allowed = ['localhost', '127.0.0.1', 'pocketbase', 'host.docker.internal'];
  if (!allowed.includes(host)) {
    throw new Error(`Refusing to use non-local PocketBase at ${host}. Nyaya Setu v5 runs against local containers only.`);
  }
}

let admin: PocketBase | null = null;
let adminExpiry = 0;
let adminChecked = 0;

export async function adminPb(): Promise<PocketBase> {
  assertLocalPocketBase();
  if (admin && Date.now() < adminExpiry) {
    // A PocketBase restart ends the session and reads then come back empty (see engine/src/pb.ts): check it once a minute.
    if (Date.now() - adminChecked < 60_000) return admin;
    adminChecked = Date.now();
    try { await admin.collection('_superusers').authRefresh(); return admin; } catch { admin = null; }
  }
  const c = new PocketBase(PB_URL);
  c.autoCancellation(false);
  await c.collection('_superusers').authWithPassword(
    process.env.OS_PB_ADMIN_EMAIL || 'admin@councilgpt.local',
    process.env.OS_PB_ADMIN_PASSWORD || 'councilgpt-local-admin',
  );
  admin = c;
  adminExpiry = Date.now() + 50 * 60 * 1000;
  adminChecked = Date.now();
  return c;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** The only /api/os paths an Office add-in token may call (the pane's API, and Save to matter). */
const ADDIN_PATHS = [/^\/api\/os\/addin\//, /^\/api\/os\/matters\/[a-z0-9]+\/sources$/];
const READ_SCOPE = 'matters:read';
const DEFAULT_SCOPES = ['matters:read', 'lisa:ask', 'lisa:objective'];

export interface TokenInfo { kind: string; scopes: string[] }

/**
 * Where an integration token may go outside /api/mcp. OAuth and personal tokens
 * belong to MCP clients only; add-in tokens reach the add-in paths only; a
 * read-only token never writes. Returns the refusal, or null when allowed.
 */
export function tokenRefusal(t: { kind?: string; name?: string; scopes?: string[] }, method: string, pathname: string): string | null {
  if (String(t.name || '').startsWith('refresh:')) return 'Refresh tokens cannot call the API';
  if (t.kind !== 'addin') return 'This token works only with the Nyaya Setu MCP server';
  if (!ADDIN_PATHS.some((re) => re.test(pathname))) return 'Sign in to Nyaya Setu to do this';
  const scopes = Array.isArray(t.scopes) && t.scopes.length ? t.scopes : DEFAULT_SCOPES;
  if (!['GET', 'HEAD'].includes(method.toUpperCase()) && !scopes.some((s) => s !== READ_SCOPE)) return 'This token is read-only';
  return null;
}

/** Verify the caller's PocketBase token (Bearer) and return the fresh user. */
export async function requireUser(req: Request): Promise<{ user: UserRecord; userPb: PocketBase; token: TokenInfo | null }> {
  assertLocalPocketBase();
  const auth = req.headers.get('authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Sign in required');
  if (token.startsWith('cgpt_')) {
    // Integration token: same user, same matter boundary, limited by kind and scope.
    const { userFromToken } = await import('./tokens');
    const hit = await userFromToken(token);
    if (!hit) throw new HttpError(401, 'Token revoked or expired');
    const refused = tokenRefusal(hit.token, req.method, new URL(req.url).pathname);
    if (refused) throw new HttpError(403, refused);
    const userPb = await adminPb();
    return { user: hit.user, userPb, token: { kind: hit.token.kind, scopes: hit.token.scopes?.length ? hit.token.scopes : DEFAULT_SCOPES } };
  }
  const userPb = new PocketBase(PB_URL);
  userPb.autoCancellation(false);
  userPb.authStore.save(token, null);
  let user: UserRecord;
  try {
    const res = await userPb.collection('users').authRefresh();
    user = res.record as unknown as UserRecord;
  } catch {
    throw new HttpError(401, 'Session expired. Sign in again');
  }
  touchLastSeen(user);
  return { user, userPb, token: null };
}

/** Usage analytics: when each person was last active (at most once every 10 minutes). */
function touchLastSeen(user: UserRecord & { last_seen?: string }) {
  const last = Date.parse(String(user.last_seen || '').replace(' ', 'T')) || 0;
  if (Date.now() - last < 10 * 60 * 1000) return;
  void adminPb().then((pb) => pb.collection('users').update(user.id, { last_seen: new Date().toISOString() })).catch(() => {});
}

/** The matter boundary: caller must be on the team and not behind a wall. */
export async function requireMatter(req: Request, matterId: string, opts: { roles?: UserRecord['role'][] } = {}) {
  const { user, userPb } = await requireUser(req);
  const pb = await adminPb();
  let matter: MatterRecord;
  try {
    matter = await pb.collection('matters').getOne<MatterRecord>(matterId);
  } catch {
    throw new HttpError(404, `${terms().Matter} not found`);
  }
  // A deleted matter (soft delete, lib/os/data-exit.ts) is gone for every route until a firm admin restores it.
  if (matter.firm !== user.firm || matter.status === 'deleted') throw new HttpError(404, `${terms().Matter} not found`);
  if ((matter.walled_users || []).includes(user.id)) {
    await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'access.denied', summary: `${user.name} blocked by ethical wall` });
    throw new HttpError(403, `You are screened from this ${terms().matter} by an ethical wall`);
  }
  if (!(matter.team || []).includes(user.id)) throw new HttpError(403, `You are not on this ${terms().matter} team`);
  if (opts.roles && !opts.roles.includes(user.role)) {
    throw new HttpError(403, `This action requires: ${opts.roles.join(' or ')}`);
  }
  return { user, userPb, pb, matter };
}

/** A matter this lawyer may act on (same firm, on the team, not walled), for routes that take a matter id in the body. */
export async function teamMatter(user: Pick<UserRecord, 'id' | 'firm'>, matterId: string): Promise<MatterRecord> {
  if (!/^[a-z0-9]{1,30}$/.test(matterId)) throw new HttpError(404, `${terms().Matter} not found`);
  const m = await (await adminPb()).collection('matters').getOne<MatterRecord>(matterId).catch(() => null);
  if (!m || m.firm !== user.firm || m.status === 'deleted' || !(m.team || []).includes(user.id) || (m.walled_users || []).includes(user.id)) throw new HttpError(404, `${terms().Matter} not found`);
  return m;
}

/**
 * Tenant wall for ids taken from a request: every id must be a record of the
 * caller's firm in `collection` (users, clients, playbooks...). adminPb()
 * bypasses PocketBase's rules, so a route that stores or reads an id from the
 * body checks it here first. Unknown and other-firm ids get the same answer.
 */
export async function assertFirmRecords(firm: string, collection: string, ids: (string | undefined | null)[], label = 'record') {
  const want = Array.from(new Set(ids.filter((x): x is string => !!x)));
  if (!want.length) return;
  if (want.some((id) => !/^[a-z0-9]{1,30}$/.test(id))) throw new HttpError(400, `Unknown ${label}`);
  const pb = await adminPb();
  const found = await listIn(pb, collection, 'id', want, { where: pb.filter('firm = {:f}', { f: firm }), fields: 'id' });
  if (found.length !== want.length) throw new HttpError(400, `Unknown ${label}`);
}

/**
 * Records whose `field` is one of `ids`, asked 50 at a time: one OR clause per
 * id outgrows PocketBase's filter limit (a partner on 100+ matters).
 */
export async function listIn<T = any>(pb: PocketBase, collection: string, field: string, ids: string[], opts: { where?: string; fields?: string; expand?: string; sort?: string } = {}): Promise<T[]> {
  const { where, ...rest } = opts;
  const want = Array.from(new Set(ids.filter(Boolean)));
  const out: T[] = [];
  for (let i = 0; i < want.length; i += 50) {
    const any = want.slice(i, i + 50).map((v) => pb.filter(`${field} = {:v}`, { v })).join(' || ');
    out.push(...await pb.collection(collection).getFullList<T>({ ...rest, filter: where ? `(${where}) && (${any})` : any }));
  }
  return out;
}

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Append an event to the tamper-evident audit chain (per firm). */
export async function audit(e: {
  firm: string;
  matter?: string;
  actor?: UserRecord | null;
  actorType?: 'user' | 'lisa' | 'system' | 'integration';
  actorLabel?: string;
  type: string;
  summary: string;
  detail?: Record<string, unknown>;
  resourceType?: string;
  resourceId?: string;
  policy?: Record<string, unknown>;
  region?: string;
  /** Metered model use (model.call events count against the firm's AI budget). */
  model?: string;
  costUsd?: number;
}) {
  const pb = await adminPb();
  let prev = '';
  try {
    const last = await pb.collection('events').getList(1, 1, { filter: pb.filter('firm = {:f}', { f: e.firm }), sort: '-created,-id', fields: 'hash' });
    prev = (last.items[0] as any)?.hash || '';
  } catch { /* first event */ }
  const body = {
    firm: e.firm,
    matter: e.matter || '',
    actor_type: e.actorType || (e.actor ? 'user' : 'system'),
    actor: e.actor?.id || '',
    actor_label: e.actorLabel || e.actor?.name || 'System',
    type: e.type,
    summary: e.summary,
    detail: { ...(e.detail || {}), at: new Date().toISOString() },
    resource_type: e.resourceType || '',
    resource_id: e.resourceId || '',
    policy: e.policy || null,
    region: e.region || serverCountry().code,
  };
  const hash = chainHash(prev, body);
  return pb.collection('events').create({ ...body, ...(e.model ? { model: e.model } : {}), ...(e.costUsd ? { cost_usd: e.costUsd } : {}), prev_hash: prev, hash });
}

/** Hash of an audit event over its stable fields — recomputable for verification. */
/** Canonical JSON (recursively sorted keys) — storage may reorder JSON keys. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonicalJson(o[k])).join(',') + '}';
}

export function chainHash(prev: string, b: { type: string; summary: string; actor_label: string; matter: string; resource_id: string; detail: any }) {
  return sha256([prev, b.type, b.summary, b.actor_label, b.matter, b.resource_id, canonicalJson(b.detail ?? null)].join('␟'));
}

/** Route wrapper: JSON errors, HttpError → status. */
/** The request body as JSON; a body that is not JSON is the caller's mistake (400, not 500). */
export async function jsonBody(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { throw new HttpError(400, 'The request body is not valid JSON'); }
}

// Field names as people know them, for validation errors.
const FIELD_WORDS: Record<string, string> = {
  name: 'matter name', number: 'matter number', client_name: 'client', client_id: 'client', matter_name: 'matter name', matter_number: 'matter number',
  client_phone: "client's phone", phone: 'phone number', client_language: "client's language", language: 'language', court_code: 'court', case_numbers: 'case numbers',
  cnr: 'CNR', practice: 'practice', matter_type: 'matter type', classification: 'classification', target_date: 'target date', email: 'email', gaps: 'questions',
  matter: 'matter', team: 'team', responsible_partner: 'responsible partner', answer: 'answer', text: 'text', date: 'date',
};

/** A validation error in plain words ("Add the matter name."), never the raw schema output. */
export function zodMessage(err: { issues?: { code?: string; path?: PropertyKey[]; input?: unknown; minimum?: unknown; origin?: string; message?: string }[] }): string {
  const issues = (err?.issues || []).slice(0, 2);
  if (!issues.length) return 'Some of the details are not valid. Check them and try again.';
  const parts = issues.map((i) => {
    const key = [...(i.path || [])].reverse().find((p) => typeof p === 'string') as string | undefined;
    const field = key ? (FIELD_WORDS[key] ? matterText(FIELD_WORDS[key]) : key.replace(/_/g, ' ')) : 'request';
    switch (i.code) {
      case 'too_small': {
        const min = Number(i.minimum);
        if (!(min > 2) || i.input === '' || (i.input === undefined && i.origin !== 'string')) return i.origin === 'array' ? `Add at least ${min > 1 ? min : 'one'} to the ${field}.` : `Add the ${field}.`;
        return `The ${field} needs at least ${min} characters.`;
      }
      case 'too_big': return `The ${field} is too long.`;
      case 'invalid_type': return /undefined|null/.test(String(i.message || '')) || i.input === undefined ? `Add the ${field}.` : `The ${field} is not valid.`;
      case 'invalid_value': case 'invalid_enum_value': return `Choose one of the options for the ${field}.`;
      case 'invalid_format': case 'invalid_string': return `The ${field} is not in the right format.`;
      default: return `Check the ${field}.`;
    }
  });
  return [...new Set(parts)].join(' ');
}

export function handle<T extends (...a: any[]) => Promise<Response>>(fn: T) {
  return (async (...args: any[]) => {
    try {
      return await fn(...args);
    } catch (err: any) {
      const status = err instanceof HttpError ? err.status : (typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : err?.name === 'ZodError' ? 400 : 500);
      if (status === 500) console.error('[os-api]', err);
      // Unexpected 5xx text can carry internal hosts or PocketBase detail: only HttpError messages are meant for people.
      if (status > 500 && !(err instanceof HttpError)) console.error('[os-api]', status, err?.message);
      const message = err?.name === 'ZodError' && !(err instanceof HttpError) ? zodMessage(err) : err instanceof HttpError || status < 500 ? err?.message : status === 500 ? '' : 'Nyaya Setu is unavailable right now. Try again shortly';
      return Response.json({ error: message || 'Server error' }, { status });
    }
  }) as unknown as T;
}
