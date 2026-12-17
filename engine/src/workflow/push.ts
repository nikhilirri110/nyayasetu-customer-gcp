// Push notices to the phone app (FCM HTTP v1). A notice says what kind of thing
// happened and carries opaque ids; it never carries matter, client, document or
// email text. The one exception is a firm that turns on `push_show_matter`: then
// the body may be the matter's short reference, nothing else.
// Off (returns 0) unless FCM_PROJECT_ID and FCM_SERVICE_ACCOUNT_JSON are set.
// No dependency: the OAuth token is an RS256 JWT signed with node:crypto.
// Never throws: a notice that cannot be sent must not fail the work it reports.
import { createSign } from 'node:crypto';
import { db } from '../pb.js';
import { terms } from '../country.js';

export type PushKind =
  | 'approval' | 'lisa_reply' | 'plan_step' | 'deadline' | 'lead' | 'browser'
  | 'conversation_ready' | 'causelist' | 'client_call'
  // India pilot round 2 (spec 11): the evening "how did it go?" and its morning
  // reminder, "Is this you?" on the cause list, an acknowledgement waiting, a
  // follow-up after closing.
  | 'hearing_update' | 'causelist_confirm' | 'ack_needed' | 'closing_followup';

export interface PushPayload { title: string; body: string; data: Record<string, string> }

const GENERIC_BODY = 'Open Nyaya Setu to see it';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TOKEN_TTL_MS = 50 * 60 * 1000;
const CHUNK = 50;            // PocketBase filters die past ~3.5k characters
const SEND_TIMEOUT_MS = 10_000;
const REF_MAX_CHARS = 100;   // push_log.ref is a text field with max 100 (characters)
const COLLAPSE_MAX_BYTES = 64; // apns-collapse-id may be at most 64 bytes

export type PushDetail = 't1' | 't3' | 'failed' | 'blocked' | 'listed' | 'changed' | 'unreached' | 'evening' | 'morning';

function title(kind: PushKind, detail?: PushDetail, day = 'tomorrow', count = 0, ref = ''): string {
  switch (kind) {
    case 'approval': return 'An approval needs you';
    case 'lisa_reply': return detail === 'failed' ? 'Nyaya Setu could not finish' : 'Nyaya Setu has answered';
    case 'plan_step': return detail === 'blocked' ? 'A step is blocked' : 'A step is waiting on your judgment';
    case 'deadline': return detail === 't3' ? 'A hearing or filing is due in 3 days' : 'A hearing or filing is due tomorrow';
    case 'lead': return 'A new lead arrived';
    case 'browser': return 'Nyaya Setu has a question about a web task';
    case 'conversation_ready': return 'Nyaya Setu has finished listening';
    case 'causelist': return detail === 'changed' ? 'The cause list changed' : `Your ${terms().matters} are listed ${day}`;
    case 'client_call': return detail === 'unreached' ? 'Nyaya Setu could not reach your client' : 'Nyaya Setu spoke to your client';
    case 'hearing_update': {
      const when = detail === 'morning' ? 'yesterday' : 'today';
      if (count > 1) return `${count} hearings ${when}: add what happened`;
      if (detail === 'morning') return ref ? `${ref} yesterday: add what happened` : "Yesterday's hearing: add what happened";
      return ref ? `How did ${ref} go today?` : 'How did your hearing go today?';
    }
    case 'causelist_confirm': return count > 1 ? `${count} cause-list entries may be yours` : 'A cause-list entry may be yours';
    case 'ack_needed': return 'Nyaya Setu needs your OK before it goes on';
    case 'closing_followup': return `A follow-up on a closed ${terms().matter} needs you`;
  }
}

/** The app path the notice opens (the mobile route table, behind `/m`; lib/os/mobile-links.ts maps it on the web). */
function link(kind: PushKind, ids: { matter?: string; record: string }, count = 0): string {
  const m = ids.matter ? encodeURIComponent(ids.matter) : '';
  switch (kind) {
    case 'approval': return `/m/approvals/${encodeURIComponent(ids.record)}`;
    case 'lisa_reply': return m ? `/m/matters/${m}?tab=lisa` : '/m/today';
    case 'plan_step': return m ? `/m/matters/${m}?tab=plan` : '/m/today';
    case 'deadline': return m ? `/m/matters/${m}?tab=court` : '/m/today';
    case 'lead': return '/m/inbox';
    case 'browser': return `/m/browser/${encodeURIComponent(ids.record)}`;
    case 'conversation_ready': return `/m/conversations/${encodeURIComponent(ids.record)}`;
    case 'causelist': return '/m/today';
    case 'client_call': return m ? `/m/matters/${m}?tab=overview` : '/m/today';
    // One hearing: its update screen. Several: Today lists them.
    case 'hearing_update': return m && count <= 1 ? `/m/matters/${m}/hearing-update?h=${encodeURIComponent(ids.record)}` : '/m/today?hearings=1';
    case 'causelist_confirm': return '/m/causelist/confirm';
    case 'ack_needed': return `/m/acks/${encodeURIComponent(ids.record)}`;
    case 'closing_followup': return m ? `/m/matters/${m}?tab=closing` : '/m/today';
  }
}

/** "3 of your matters are listed tomorrow" ("cases" in India): a count and a day, never a matter's text. */
function causelistBody(detail: PushDetail | undefined, count: number | undefined, day: string): string {
  if (detail === 'changed') return 'Open Today for the new court halls and item numbers';
  if (!count) return GENERIC_BODY;
  return `${count} of your ${terms().matters} ${count === 1 ? 'is' : 'are'} listed ${day}`;
}

export function buildPayload(
  kind: PushKind,
  ids: { matter?: string; record: string },
  opts: { matterRef?: string; showMatter: boolean; detail?: PushDetail; count?: number; day?: string },
): PushPayload {
  const ref = opts.showMatter ? opts.matterRef?.trim() : '';
  const data: Record<string, string> = { kind, record: ids.record };
  if (ids.matter) data.matter = ids.matter;
  data.link = link(kind, ids, opts.count);
  const day = opts.day || 'tomorrow';
  const body = kind === 'causelist' ? causelistBody(opts.detail, opts.count, day)
    : kind === 'hearing_update' ? ((opts.count || 0) > 1 ? 'Add the outcomes and next dates' : 'Add the next date')
    : kind === 'causelist_confirm' ? 'Tell Nyaya Setu if it is you'
    : kind === 'ack_needed' ? 'Open Nyaya Setu to check it and give your OK'
    : ref || GENERIC_BODY;
  // The matter's reference goes in a title only where the firm allows it, and never when the notice covers several.
  return { title: title(kind, opts.detail, day, opts.count || 0, kind === 'hearing_update' && (opts.count || 0) <= 1 ? ref || '' : ''), body, data };
}

// ---- OAuth token for FCM ----------------------------------------------------

interface ServiceAccount { client_email: string; private_key: string }
let cached: { token: string; until: number } | null = null;
let minting: Promise<string | null> | null = null;

function config(): { project: string; account: ServiceAccount } | null {
  const project = (process.env.FCM_PROJECT_ID || '').trim();
  const raw = (process.env.FCM_SERVICE_ACCOUNT_JSON || '').trim();
  if (!project || !raw) return null;
  try {
    const a = JSON.parse(raw);
    if (typeof a?.client_email !== 'string' || typeof a?.private_key !== 'string') return null;
    return { project, account: { client_email: a.client_email, private_key: a.private_key } };
  } catch {
    console.warn('[push] FCM_SERVICE_ACCOUNT_JSON is not valid JSON; push is off');
    return null;
  }
}

const b64u = (v: string | Buffer) => Buffer.from(v).toString('base64url');

function signedJwt(a: ServiceAccount, now = Math.floor(Date.now() / 1000)): string {
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64u(JSON.stringify({ iss: a.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(a.private_key);
  return `${head}.${claims}.${b64u(sig)}`;
}

async function mint(a: ServiceAccount): Promise<string | null> {
  try {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedJwt(a) }).toString(),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!res.ok) { console.warn('[push] token request failed:', res.status); return null; }
    const j: any = await res.json();
    if (!j?.access_token) { console.warn('[push] token request failed: no access_token in the reply'); return null; }
    cached = { token: j.access_token, until: Date.now() + TOKEN_TTL_MS };
    return cached.token;
  } catch (e: any) {
    console.warn('[push] token request failed:', String(e?.message || e).slice(0, 120));
    return null;
  }
}

async function accessToken(a: ServiceAccount): Promise<string | null> {
  if (cached && Date.now() < cached.until) return cached.token;
  if (minting) return minting;
  // Assign first, clear after: signedJwt() can throw before mint()'s first await, so a
  // finally inside mint() would run before this assignment and leave the latch set to a
  // settled null forever.
  const p = mint(a);
  minting = p;
  void p.finally(() => { if (minting === p) minting = null; });
  return p;
}

// ---- Sending ----------------------------------------------------------------

const FCM_ERROR = 'google.firebase.fcm.v1.FcmError';
const BREAKER = 5;           // more than this many identical failures in a row ends the run

/**
 * FCM says this phone token will never work again. Only an UNREGISTERED FcmError or an
 * INVALID_ARGUMENT that names the token counts: a bare NOT_FOUND is also what every send
 * gets when FCM_PROJECT_ID is mistyped, and treating it as dead would wipe every phone.
 */
function isDeadToken(body: any): boolean {
  const err = body?.error;
  if (!err) return false;
  const details: any[] = Array.isArray(err.details) ? err.details : [];
  if (details.some((d) => String(d?.['@type'] || '').endsWith(FCM_ERROR) && d?.errorCode === 'UNREGISTERED')) return true;
  if (err.status !== 'INVALID_ARGUMENT') return false;
  // INVALID_ARGUMENT is also what a bad payload gets; only a bad token drops the phone.
  const fields = details.flatMap((d) => (Array.isArray(d?.fieldViolations) ? d.fieldViolations : []));
  if (fields.some((v: any) => /(^|\.)token$/.test(String(v?.field || '')))) return true;
  return /registration token|message\.token/i.test(String(err.message || ''));
}

/** The first `max` characters (code points), never half a surrogate pair. */
function clipChars(s: string, max: number): string {
  const cps = Array.from(s);
  return cps.length <= max ? s : cps.slice(0, max).join('');
}

/** The longest prefix of whole characters that fits in `max` UTF-8 bytes. */
function clipUtf8(s: string, max: number): string {
  let out = '';
  let bytes = 0;
  for (const ch of s) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (bytes + n > max) break;
    out += ch;
    bytes += n;
  }
  return out;
}

function message(d: { token: string }, ref: string, p: PushPayload) {
  return {
    message: {
      token: d.token,
      notification: { title: p.title, body: p.body },
      data: Object.fromEntries(Object.entries(p.data).map(([k, v]) => [k, String(v)])),
      apns: { headers: { 'apns-collapse-id': clipUtf8(ref, COLLAPSE_MAX_BYTES), 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
      android: { collapse_key: ref, priority: 'HIGH' },
    },
  };
}

/** `failure` names a failed send's cause, so the run can tell a repeat from a one-off. */
type Outcome = { kind: 'sent' } | { kind: 'dead' } | { kind: 'failed'; failure: string };

async function sendOne(url: string, bearer: string, body: unknown): Promise<Outcome> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (res.ok) return { kind: 'sent' };
    if (res.status === 401) cached = null;   // the token went stale early; mint a new one next time
    const j = await res.json().catch(() => null);
    if (isDeadToken(j)) return { kind: 'dead' };
    const status = String(j?.error?.status || '');
    console.warn('[push] send failed:', res.status, status);
    return { kind: 'failed', failure: `${res.status} ${status}` };
  } catch (e: any) {
    console.warn('[push] send failed:', String(e?.message || e).slice(0, 120));
    return { kind: 'failed', failure: `error ${String(e?.name || 'Error')}` };
  }
}

const notOff = (prefs: any, kind: PushKind) => prefs?.[kind] !== false;
const muted = (prefs: any, matter?: string) => !!matter && Array.isArray(prefs?.muted_matters) && prefs.muted_matters.includes(matter);

/**
 * Sends one notice to every phone of each user who has not had it yet.
 * `ref` names the thing the notice is about (a user is told once per kind and ref).
 * Returns the number of users reached.
 */
export async function sendPush(userIds: string[], kind: PushKind, fullRef: string, payload: PushPayload): Promise<number> {
  try {
    const ref = clipChars(String(fullRef ?? ''), REF_MAX_CHARS);   // written to and looked up in push_log
    const cfg = config();
    if (!cfg) return 0;
    const users = [...new Set(userIds.filter(Boolean))];
    if (!users.length) return 0;
    const pb = await db();
    const url = `https://fcm.googleapis.com/v1/projects/${cfg.project}/messages:send`;
    const matter = payload.data?.matter;
    let notified = 0;
    let streak = { failure: '', count: 0 };   // consecutive sends that failed the same way

    for (let i = 0; i < users.length; i += CHUNK) {
      const chunk = users.slice(i, i + CHUNK);
      const mine = new Set(chunk);
      const anyOf = chunk.map((_, n) => `user = {:u${n}}`).join(' || ');
      const params: Record<string, unknown> = { kind, ref };
      chunk.forEach((u, n) => { params[`u${n}`] = u; });

      // A deactivated account is told nothing (its phone rows are also dropped when it is
      // deactivated; this covers a row that outlived that).
      const off = new Set((await pb.collection('users').getFullList({ filter: pb.filter(anyOf.replace(/\buser = /g, 'id = '), params), fields: 'id,disabled' }))
        .filter((u: any) => u.disabled === true).map((u: any) => u.id));
      const logged = await pb.collection('push_log').getFullList({ filter: pb.filter(`kind = {:kind} && ref = {:ref} && (${anyOf})`, params) });
      const done = new Set([...logged.map((r: any) => r.user), ...off]);
      const devices = (await pb.collection('devices').getFullList({ filter: pb.filter(`push_enabled = true && (${anyOf})`, params) }))
        .filter((d: any) => mine.has(d.user) && !done.has(d.user) && d.push_enabled !== false && notOff(d.prefs, kind) && !muted(d.prefs, matter));

      const byUser = new Map<string, any[]>();
      for (const d of devices) byUser.set(d.user, [...(byUser.get(d.user) || []), d]);

      for (const [user, list] of byUser) {
        let reached = false;
        for (const d of list) {
          const bearer = await accessToken(cfg.account);
          if (!bearer) return notified + (reached ? 1 : 0);   // no token: every other phone in this run would fail the same way
          const out = await sendOne(url, bearer, message(d, ref, payload));
          if (out.kind === 'sent') {
            streak = { failure: '', count: 0 };
            if (!reached) {
              reached = true;
              try { await pb.collection('push_log').create({ user, kind, ref, sent: new Date().toISOString() }); }
              catch { /* the unique (user, kind, ref) index: another worker logged it first */ }
            }
          } else if (out.kind === 'dead') {
            streak = { failure: '', count: 0 };
            try { await pb.collection('devices').delete(d.id); } catch { /* already gone */ }
          } else {
            streak = out.failure === streak.failure ? { failure: out.failure, count: streak.count + 1 } : { failure: out.failure, count: 1 };
            if (streak.count > BREAKER) {
              console.warn(`[push] ${streak.count} sends in a row failed with ${out.failure}; stopping this run`);
              return notified + (reached ? 1 : 0);
            }
          }
        }
        if (reached) notified++;
      }
    }
    return notified;
  } catch (e: any) {
    console.warn('[push] failed:', String(e?.message || e).slice(0, 160));
    return 0;
  }
}
