// (server-only) The Nyaya Setu phone line.
//
// Plivo calls our webhooks (app/api/phone/*) before a call is answered. We admit
// only verified numbers of active lawyers whose firm has Nyaya Setu voice on and AI
// budget left; everything else is refused unanswered, which Plivo does not bill.
// An admitted call streams its audio to the voice gateway (/voice/phone), which
// relays it to Gemini Live and runs tools back here (app/api/os/phone/gateway).
//
// Cost: after a call ends, the sweep charges model + carrier cost once, as a
// model.call event, so it counts against the firm's monthly AI budget.
//
// Privacy: on the lawyer's line no audio, transcript or tool content is stored
// or logged. Calls Nyaya Setu places to clients for an advocate (client-calls.ts) keep
// their transcript and audio on the matter, by design (India pilot). Logs carry
// call ids, decisions, durations and costs only.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type PocketBase from 'pocketbase';
import { adminPb, audit, HttpError } from '../server';
import { voiceEnabled } from '../voice-server';
import { serverCountry } from '../country';
import { meterUsage } from '../platform-usage';
import type { FirmRecord, UserRecord } from '../types';
import { DIAL_PREFIX, HANGUP_XML, REJECT_XML, codeXml, normalizePhone, phoneForCountry, streamXml, validPlivoSignature } from './plivo';
import { CLIENT_CALL_MAX_MS, clientCallIdOf } from './client-call-logic';
import { clientCallSettled, sweepClientCalls } from './client-calls';
import { hashPin, pinProblem, spokenPinDigits, verifyPin } from './pin';

// ── configuration ─────────────────────────────────────────────────────────

const num = (key: string, fallback: number) => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

export function phoneConfig() {
  const authId = (process.env.PLIVO_AUTH_ID || '').trim();
  const authToken = (process.env.PLIVO_AUTH_TOKEN || '').trim();
  const line = normalizePhone(process.env.PLIVO_NUMBER || '');
  // Plivo signs the public URL it called, never the container's own address.
  const publicUrl = (process.env.PHONE_PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  return {
    authId, authToken, line, publicUrl,
    apiBase: (process.env.PLIVO_API_BASE || 'https://api.plivo.com').replace(/\/+$/, ''),
    /** Where Plivo opens the audio stream: the voice gateway behind the same domain. */
    streamUrl: (process.env.PHONE_STREAM_URL || publicUrl.replace(/^http/, 'ws') + '/voice/phone').trim(),
    enabled: Boolean(authId && authToken && line && publicUrl),
    maxCalls: num('PHONE_MAX_CALLS', 4),
    maxCallMs: num('PHONE_MAX_CALL_MIN', 30) * 60_000,
    admissionMs: num('PHONE_ADMISSION_MS', 2_000),
    hourlyUsd: num('PHONE_HOURLY_USD', 2),
    inboundUsdPerMin: num('PHONE_INBOUND_USD_PER_MIN', 0.0055),
    outboundUsdPerMin: num('PHONE_OUTBOUND_USD_PER_MIN', 0.0115),
    /** Floor for the model's cost per minute when estimating how long a budget lasts. */
    modelUsdPerMin: num('PHONE_MODEL_USD_PER_MIN', 0.04),
  };
}

/** What a lawyer agrees to when they verify a number (stored with the binding). */
export const CONSENT_TEXT = 'By verifying, I agree that Nyaya Setu may call this number with an automated AI voice when I ask it to call me back, and to read me a verification code.';

const secret = () => process.env.VOICE_SECRET || 'local-dev-voice-secret';
export const pbDate = (d: Date) => d.toISOString().replace('T', ' ');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// ── Plivo REST ────────────────────────────────────────────────────────────

function plivoAuth() {
  const c = phoneConfig();
  return `Basic ${Buffer.from(`${c.authId}:${c.authToken}`).toString('base64')}`;
}

async function plivo(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}) {
  const c = phoneConfig();
  return fetch(`${c.apiBase}/v1/Account/${c.authId}${path}`, {
    method: init.method || 'GET',
    headers: { authorization: plivoAuth(), ...(init.body ? { 'content-type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(init.timeoutMs || 10_000),
  }).catch(() => null);
}

/** End a call at the carrier. Closing our audio socket alone leaves a silent call. */
export async function hangupCall(callUuid: string) {
  if (!callUuid) return;
  await plivo(`/Call/${encodeURIComponent(callUuid)}/`, { method: 'DELETE', timeoutMs: 5_000 });
}

/** Stop a dial that has not been answered yet (Plivo's request id). */
export async function cancelRequest(requestUuid: string) {
  if (!requestUuid) return;
  await plivo(`/Request/${encodeURIComponent(requestUuid)}/`, { method: 'DELETE', timeoutMs: 5_000 });
}

/** Plivo's own charge for a finished call, or undefined while its record lags. */
async function carrierCost(callUuid: string): Promise<number | undefined> {
  const r = await plivo(`/Call/${encodeURIComponent(callUuid)}/`, { timeoutMs: 5_000 });
  if (!r?.ok) return undefined;
  const body = (await r.json().catch(() => ({}))) as { total_amount?: string | number };
  const amount = Number(body.total_amount);
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
}

export async function dial(to: string, answerPath: string, hangupPath: string, opts: { machineDetection: boolean; timeLimitS: number }) {
  const c = phoneConfig();
  const r = await plivo('/Call/', {
    method: 'POST',
    body: {
      from: c.line.slice(1),
      to: to.slice(1),
      answer_url: `${c.publicUrl}${answerPath}`,
      answer_method: 'POST',
      hangup_url: `${c.publicUrl}${hangupPath}`,
      hangup_method: 'POST',
      ring_timeout: 30,
      time_limit: opts.timeLimitS,
      // Voicemail is hung up on, never spoken to: a voicemail box may be shared.
      ...(opts.machineDetection ? { machine_detection: 'hangup' } : {}),
    },
  });
  if (!r?.ok) return null;
  const body = (await r.json().catch(() => ({}))) as { request_uuid?: string };
  return body.request_uuid || '';
}

// ── webhooks ──────────────────────────────────────────────────────────────

export function xml(body: string, status = 200) {
  return new Response(body, { status, headers: { 'content-type': 'application/xml' } });
}

/** Parse a Plivo form POST and check its V3 signature against the public URL. */
export async function plivoRequest(req: Request): Promise<Record<string, string> | null> {
  const c = phoneConfig();
  const params = Object.fromEntries(new URLSearchParams(await req.text())) as Record<string, string>;
  const ok = validPlivoSignature(
    req.headers.get('x-plivo-signature-v3') || '',
    c.publicUrl + new URL(req.url).pathname,
    params,
    req.headers.get('x-plivo-signature-v3-nonce') || '',
    c.authToken,
  );
  return ok ? params : null;
}

// ── stream tickets ────────────────────────────────────────────────────────

/** Single-use (the gateway remembers nonces) and short-lived: the call id and nothing else. */
export function signStreamTicket(callUuid: string): string {
  const body = Buffer.from(JSON.stringify({ k: 'phone', call: callUuid, nonce: randomBytes(12).toString('base64url'), exp: Date.now() + 30_000 })).toString('base64url');
  return `${body}.${createHmac('sha256', secret()).update(body).digest('base64url')}`;
}

/** The gateway signs its calls to /api/os/phone/gateway with the shared secret. */
export function verifyGateway(req: Request, raw: string): boolean {
  const ts = Number(req.headers.get('x-gateway-ts') || 0);
  const sig = Buffer.from(req.headers.get('x-gateway-sig') || '', 'base64url');
  if (!ts || Math.abs(Date.now() - ts) > 60_000) return false;
  const want = createHmac('sha256', secret()).update(`${ts}.${raw}`).digest();
  return sig.length === want.length && timingSafeEqual(sig, want);
}

/** The gateway's recording upload: signed over the call id and the raw bytes. */
export function verifyGatewayBytes(req: Request, call: string, body: Uint8Array): boolean {
  const ts = Number(req.headers.get('x-gateway-ts') || 0);
  const sig = Buffer.from(req.headers.get('x-gateway-sig') || '', 'base64url');
  if (!ts || !call || Math.abs(Date.now() - ts) > 60_000) return false;
  const want = createHmac('sha256', secret()).update(`${ts}.${call}.`).update(body).digest();
  return sig.length === want.length && timingSafeEqual(sig, want);
}

// ── admission ─────────────────────────────────────────────────────────────

type CallRow = {
  id: string; call_uuid: string; user: string; firm: string; direction: 'inbound' | 'outbound'; decision: string;
  callback: string; max_ms: number; unlocked: boolean; pin_failures: number; caller: string; called: string;
  answered_at: string; ended_at: string; billed_seconds: number; model_usd: number; model_final: boolean; settled_at: string; end_reason: string; created: string;
};

type Refusal = string;

async function liveCalls(pb: PocketBase) {
  const c = phoneConfig();
  const since = new Date(Date.now() - c.maxCallMs - 5 * 60_000);
  return pb.collection('phone_calls').getFullList<CallRow>({
    filter: pb.filter('decision = "admitted" && ended_at = "" && created >= {:s}', { s: pbDate(since) }),
    fields: 'id,user',
  });
}

async function firmMonth(pb: PocketBase, firm: FirmRecord & { ai_budget_usd?: number }) {
  const cap = Number(firm.ai_budget_usd || 0);
  if (cap <= 0) return { cap: 0, left: Infinity };
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await pb.collection('events').getFullList<any>({
    filter: pb.filter('firm = {:f} && type = "model.call" && created >= {:s}', { f: firm.id, s: pbDate(start) }),
    fields: 'cost_usd', batch: 1000,
  });
  const spent = rows.reduce((n, r) => n + Number(r.cost_usd || 0), 0);
  return { cap, left: cap - spent };
}

async function hourlySpend(pb: PocketBase, user: string) {
  const rows = await pb.collection('phone_calls').getFullList<CallRow>({
    filter: pb.filter('user = {:u} && created >= {:s}', { u: user, s: pbDate(new Date(Date.now() - 3_600_000)) }),
    fields: 'model_usd',
  });
  return rows.reduce((n, r) => n + Number(r.model_usd || 0), 0);
}

/**
 * The checks every call must pass, in either direction. Returns a refusal or the call's time limit.
 * A call to a client runs for the advocate who asked for it, who may be on another call meanwhile.
 */
export async function eligible(pb: PocketBase, user: UserRecord & { disabled?: boolean }, direction: 'inbound' | 'outbound', opts: { forClient?: boolean; dialled?: boolean } = {}): Promise<{ refusal: Refusal } | { maxMs: number }> {
  const c = phoneConfig();
  if (user.disabled) return { refusal: 'disabled' };
  const firm = await pb.collection('firms').getOne<FirmRecord & { status?: string; ai_budget_usd?: number }>(user.firm).catch(() => null);
  if (!firm) return { refusal: 'no_firm' };
  if (firm.status === 'suspended' || firm.status === 'cancelled') return { refusal: 'firm_suspended' };
  if (!voiceEnabled(firm)) return { refusal: 'voice_off' };
  const live = await liveCalls(pb);
  if (!opts.forClient && live.some((r) => r.user === user.id)) return { refusal: 'busy' };
  // A call Nyaya Setu already dialled holds its slot: it is not refused for capacity when it is picked up.
  if (!opts.dialled && live.length >= c.maxCalls) return { refusal: 'capacity' };
  if ((await hourlySpend(pb, user.id)) >= c.hourlyUsd) return { refusal: 'hourly_cap' };
  const { left } = await firmMonth(pb, firm);
  const perMin = (direction === 'outbound' ? c.outboundUsdPerMin : c.inboundUsdPerMin) + c.modelUsdPerMin;
  // Refused before answer, which costs nothing, rather than answered and cut off.
  if (left < perMin * 2) return { refusal: 'budget' };
  const cap = opts.forClient ? Math.min(c.maxCallMs, CLIENT_CALL_MAX_MS) : c.maxCallMs;
  const maxMs = Number.isFinite(left) ? Math.min(cap, Math.floor((left / perMin) * 60_000)) : cap;
  return { maxMs };
}

// Plivo may retry the answer URL: the same call gets the same answer for a minute.
const answered = new Map<string, string>();

/** POST /api/phone/answer: decide before the call is answered. */
export async function answerInbound(params: Record<string, string>): Promise<Response> {
  const c = phoneConfig();
  const callUuid = params.CallUUID || '';
  const previous = answered.get(callUuid);
  if (previous) return xml(previous);
  const caller = normalizePhone(params.From || '');
  const called = normalizePhone(params.To || '');
  const pb = await adminPb();

  const decide = async (): Promise<{ refusal: Refusal; user?: UserRecord; maxMs?: number }> => {
    if (!callUuid) return { refusal: 'no_call_id' };
    if (called !== c.line) return { refusal: 'wrong_line' };
    if (!caller) return { refusal: 'anonymous' };
    const binding = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('phone = {:p} && enabled = true && verified_at != ""', { p: caller }), { expand: 'user' }).catch(() => null);
    const user = binding?.expand?.user as (UserRecord & { disabled?: boolean }) | undefined;
    if (!user) return { refusal: 'unregistered' };
    const e = await eligible(pb, user, 'inbound');
    return 'refusal' in e ? { refusal: e.refusal, user } : { refusal: '', user, maxMs: e.maxMs };
  };

  type Decision = { refusal: Refusal; user?: UserRecord; maxMs?: number };
  const d: Decision = await Promise.race<Decision>([
    decide(),
    new Promise<Decision>((resolve) => setTimeout(() => resolve({ refusal: 'timeout' }), c.admissionMs)),
  ]).catch(() => ({ refusal: 'error' }));

  const ok = !d.refusal;
  await pb.collection('phone_calls').create({
    call_uuid: callUuid || `none-${randomBytes(6).toString('hex')}`,
    user: d.user?.id || '', firm: d.user?.firm || '', direction: 'inbound',
    caller: caller || 'unknown', called: called || 'unknown',
    decision: ok ? 'admitted' : `rejected:${d.refusal}`,
    max_ms: ok ? d.maxMs || 0 : 0,
    ...(ok ? {} : { ended_at: pbDate(new Date()), settled_at: pbDate(new Date()) }),
  }).catch(() => { /* a retried webhook: the row exists */ });

  if (!ok) {
    console.log(`[phone] rejected ${callUuid}: ${d.refusal}`);
    return xml(REJECT_XML);
  }
  console.log(`[phone] admitted ${callUuid} inbound`);
  const body = streamXml(`${c.streamUrl}?t=${signStreamTicket(callUuid)}`);
  answered.set(callUuid, body);
  setTimeout(() => answered.delete(callUuid), 60_000).unref?.();
  return xml(body);
}

/** POST /api/phone/outbound/:id: a call back we placed was answered. */
export async function answerCallback(id: string, params: Record<string, string>): Promise<Response> {
  const c = phoneConfig();
  const pb = await adminPb();
  const callUuid = params.CallUUID || '';
  const to = normalizePhone(params.To || '');
  const cb = await pb.collection('phone_callbacks').getOne<any>(id, { expand: 'user' }).catch(() => null);
  const binding = cb ? await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('user = {:u} && phone = {:p} && enabled = true', { u: cb.user, p: cb.phone })).catch(() => null) : null;
  let refusal: Refusal = '';
  let maxMs = 0;
  if (!cb || cb.status !== 'dialing' || cb.phone !== to || !binding) refusal = 'unknown_callback';
  else {
    const e = await eligible(pb, cb.expand.user, 'outbound');
    if ('refusal' in e) refusal = e.refusal; else maxMs = e.maxMs;
  }
  if (cb && !refusal) await pb.collection('phone_callbacks').update(cb.id, { status: 'answered', call_uuid: callUuid });
  await pb.collection('phone_calls').create({
    call_uuid: callUuid, user: cb?.user || '', firm: cb?.firm || '', direction: 'outbound', caller: c.line, called: to || 'unknown',
    decision: refusal ? `rejected:${refusal}` : 'admitted', callback: cb?.id || '', max_ms: maxMs,
    ...(refusal ? { ended_at: pbDate(new Date()) } : {}),
  }).catch(() => {});
  if (refusal) {
    console.log(`[phone] call back ${id} refused: ${refusal}`);
    return xml(HANGUP_XML);
  }
  console.log(`[phone] admitted ${callUuid} outbound`);
  return xml(streamXml(`${c.streamUrl}?t=${signStreamTicket(callUuid)}`));
}

/** POST /api/phone/hangup[/:id]: the call ended. */
export async function hangupHook(params: Record<string, string>, callbackId?: string) {
  const pb = await adminPb();
  const callUuid = params.CallUUID || '';
  if (callbackId) {
    const cb = await pb.collection('phone_callbacks').getOne<any>(callbackId).catch(() => null);
    if (cb?.status === 'dialing') {
      await pb.collection('phone_callbacks').update(cb.id, { status: 'missed', call_uuid: callUuid });
      // Voicemail that machine detection hung up on may still have cost a minute: settle it.
      if (callUuid) await pb.collection('phone_calls').create({ call_uuid: callUuid, user: cb.user, firm: cb.firm, direction: 'outbound', caller: phoneConfig().line, called: cb.phone, decision: 'unanswered', callback: cb.id }).catch(() => {});
    }
  }
  if (!callUuid) return;
  const row = await pb.collection('phone_calls').getFirstListItem<CallRow>(pb.filter('call_uuid = {:c}', { c: callUuid })).catch(() => null);
  if (!row) return;
  const seconds = Number(params.Duration);
  await pb.collection('phone_calls').update(row.id, {
    ended_at: row.ended_at || pbDate(new Date()),
    billed_seconds: Number.isFinite(seconds) ? seconds : 0,
    end_reason: row.end_reason || String(params.HangupCause || '').slice(0, 80),
  });
}

// ── number verification: the line calls and reads a code ───────────────────

const pendingCodes = new Map<string, string>();

export async function startVerification(user: UserRecord, rawPhone: string) {
  const c = phoneConfig();
  if (!c.enabled) throw new HttpError(503, 'The phone line is not set up on this site yet.');
  // Each site's line calls its own country: +1 on the US site, +91 on the India site.
  const country = serverCountry().code;
  const phone = phoneForCountry(rawPhone, country);
  if (!phone) throw new HttpError(400, country === 'IN' ? 'Enter an Indian mobile number, for example 98480 12345.' : 'Enter a US mobile number, for example (206) 555-0100.');
  if (phone === c.line) throw new HttpError(400, 'That is the Nyaya Setu line itself. Enter your own mobile number.');
  const pb = await adminPb();
  const taken = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('phone = {:p}', { p: phone })).catch(() => null);
  if (taken && taken.user !== user.id) throw new HttpError(409, 'That number is already linked to another Nyaya Setu account.');
  const recent = await pb.collection('phone_verifications').getFullList<any>({ filter: pb.filter('user = {:u} && created >= {:s}', { u: user.id, s: pbDate(new Date(Date.now() - 3_600_000)) }), fields: 'id,created' });
  if (recent.length >= 5) throw new HttpError(429, 'Too many verification calls in the last hour. Try again later.');
  if (recent.some((r) => Date.now() - Date.parse(String(r.created).replace(' ', 'T')) < 45_000)) throw new HttpError(429, 'A call is already on its way. Wait a moment before asking again.');

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const row = await pb.collection('phone_verifications').create<any>({
    user: user.id, phone, code_hash: sha(`${user.id}:${phone}:${code}`), expires: pbDate(new Date(Date.now() + 10 * 60_000)), attempts: 0, status: 'calling',
  });
  pendingCodes.set(row.id, code);
  setTimeout(() => pendingCodes.delete(row.id), 10 * 60_000).unref?.();
  // No machine detection: a code read to voicemail is still only heard by the number's owner.
  const req = await dial(phone, `/api/phone/verify/${row.id}`, `/api/phone/hangup/v-${row.id}`, { machineDetection: false, timeLimitS: 90 });
  if (req === null) {
    await pb.collection('phone_verifications').update(row.id, { status: 'failed' });
    throw new HttpError(502, 'The verification call could not be placed. Try again in a minute.');
  }
  await audit({ firm: user.firm, actor: user, type: 'phone.verify_started', summary: `${user.name} asked for a phone verification call` });
  return { id: row.id, phone };
}

/** POST /api/phone/verify/:id: the verification call was answered. */
export async function verificationAnswer(id: string) {
  const code = pendingCodes.get(id);
  return xml(code ? codeXml(code) : HANGUP_XML);
}

export async function confirmVerification(user: UserRecord, id: string, rawCode: string) {
  const pb = await adminPb();
  const v = await pb.collection('phone_verifications').getOne<any>(id).catch(() => null);
  if (!v || v.user !== user.id) throw new HttpError(404, 'Start again: that verification was not found.');
  if (v.status !== 'calling' || Date.parse(String(v.expires).replace(' ', 'T')) < Date.now()) throw new HttpError(410, 'That code has expired. Ask for a new call.');
  if (v.attempts >= 5) throw new HttpError(429, 'Too many wrong codes. Ask for a new call.');
  const code = String(rawCode || '').replace(/\D/g, '');
  const want = Buffer.from(v.code_hash);
  const got = Buffer.from(sha(`${user.id}:${v.phone}:${code}`));
  if (code.length !== 6 || !timingSafeEqual(got, want)) {
    await pb.collection('phone_verifications').update(v.id, { 'attempts+': 1 });
    throw new HttpError(400, 'That code is not right. Check it and try again.');
  }
  await pb.collection('phone_verifications').update(v.id, { status: 'verified' });
  pendingCodes.delete(v.id);
  await bindPhone(pb, user, v.phone);
  await audit({ firm: user.firm, actor: user, type: 'phone.verified', summary: `${user.name} verified a phone number for the Nyaya Setu line` });
  return { phone: v.phone };
}

/** One number per account, one account per number. Changing it cancels call backs to the old one. */
async function bindPhone(pb: PocketBase, user: UserRecord, phone: string) {
  const owner = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('phone = {:p}', { p: phone })).catch(() => null);
  if (owner && owner.user !== user.id) throw new HttpError(409, 'That number is already linked to another Nyaya Setu account.');
  const mine = await pb.collection('phone_bindings').getFullList<any>({ filter: pb.filter('user = {:u}', { u: user.id }) });
  for (const b of mine) if (b.phone !== phone) await pb.collection('phone_bindings').delete(b.id);
  await cancelCallbacks(pb, user.id, phone);
  const now = pbDate(new Date());
  const data = { phone, user: user.id, firm: user.firm, verified_at: now, enabled: true, consent_text: CONSENT_TEXT, consent_at: now };
  const same = mine.find((b) => b.phone === phone);
  if (same) await pb.collection('phone_bindings').update(same.id, data); else await pb.collection('phone_bindings').create(data);
}

async function cancelCallbacks(pb: PocketBase, userId: string, keepPhone?: string) {
  const open = await pb.collection('phone_callbacks').getFullList<any>({ filter: pb.filter('user = {:u} && status = "scheduled"', { u: userId }) });
  for (const cb of open) if (!keepPhone || cb.phone !== keepPhone) await pb.collection('phone_callbacks').update(cb.id, { status: 'cancelled' });
}

export async function removePhone(user: UserRecord) {
  const pb = await adminPb();
  const mine = await pb.collection('phone_bindings').getFullList<any>({ filter: pb.filter('user = {:u}', { u: user.id }) });
  for (const b of mine) await pb.collection('phone_bindings').delete(b.id);
  await cancelCallbacks(pb, user.id);
  await audit({ firm: user.firm, actor: user, type: 'phone.removed', summary: `${user.name} removed their phone number from the Nyaya Setu line` });
}

export async function phoneStatus(user: UserRecord) {
  const c = phoneConfig();
  const pb = await adminPb();
  const binding = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('user = {:u} && verified_at != ""', { u: user.id })).catch(() => null);
  const pin = await pb.collection('phone_pins').getFirstListItem<any>(pb.filter('user = {:u}', { u: user.id }), { fields: 'id' }).catch(() => null);
  const firm = await pb.collection('firms').getOne<FirmRecord>(user.firm).catch(() => null);
  const country = serverCountry().code;
  return { enabled: c.enabled, line: c.enabled ? c.line : null, phone: binding?.phone || null, pin: !!pin, voiceOn: voiceEnabled(firm), consent: CONSENT_TEXT, country, dial: DIAL_PREFIX[country] };
}

// ── PIN ───────────────────────────────────────────────────────────────────

export async function setPin(user: UserRecord, pin: string) {
  const pb = await adminPb();
  const binding = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('user = {:u} && verified_at != ""', { u: user.id })).catch(() => null);
  if (!binding) throw new HttpError(409, 'Add and verify your phone number first.');
  const p = pinProblem(String(pin || ''));
  if (p === 'invalid') throw new HttpError(400, 'Use 4 to 6 digits.');
  if (p === 'weak') throw new HttpError(400, 'Pick digits that are harder to guess than a run or a repeat.');
  const existing = await pb.collection('phone_pins').getFirstListItem<any>(pb.filter('user = {:u}', { u: user.id })).catch(() => null);
  const data = { user: user.id, pin_hash: hashPin(pin), fail_count: 0, fail_started: '' };
  if (existing) await pb.collection('phone_pins').update(existing.id, data); else await pb.collection('phone_pins').create(data);
  await audit({ firm: user.firm, actor: user, type: 'phone.pin_set', summary: `${user.name} set their phone PIN` });
}

/** Five wrong PINs per account per rolling hour blocks unlocking across calls. */
export async function unlockCall(call: CallRow, pin: string): Promise<{ status: string; message: string }> {
  const pb = await adminPb();
  if (call.direction === 'outbound' || call.unlocked) return { status: 'unlocked', message: 'This call is already unlocked.' };
  const row = await pb.collection('phone_pins').getFirstListItem<any>(pb.filter('user = {:u}', { u: call.user })).catch(() => null);
  if (!row) return { status: 'no_pin', message: 'No phone PIN is set. It is set in the Nyaya Setu app under Settings, Phone line. For now, offer a call back: calls Nyaya Setu places to their verified number are trusted.' };
  const windowStart = Date.parse(String(row.fail_started || '').replace(' ', 'T')) || 0;
  const fresh = Date.now() - windowStart > 3_600_000;
  const fails = fresh ? 0 : Number(row.fail_count || 0);
  if (fails >= 5) return { status: 'blocked', message: 'Too many wrong PINs in the last hour, so the phone line is locked for now. Offer a call back instead: calls Nyaya Setu places are trusted.' };
  // Speech can garble the PIN: an answer without 4 to 6 digits is asked again, not counted as wrong.
  const digits = spokenPinDigits(pin);
  if (!/^\d{4,6}$/.test(digits)) return { status: 'unclear', message: 'I did not catch 4 to 6 digits. Ask the caller to say the PIN again slowly, one digit at a time. This did not count as a wrong try.' };
  if (verifyPin(digits, row.pin_hash)) {
    await pb.collection('phone_calls').update(call.id, { unlocked: true });
    if (fails) await pb.collection('phone_pins').update(row.id, { fail_count: 0, fail_started: '' });
    return { status: 'unlocked', message: 'PIN accepted. The call is unlocked.' };
  }
  await pb.collection('phone_pins').update(row.id, { fail_count: fails + 1, fail_started: fresh ? pbDate(new Date()) : row.fail_started });
  await pb.collection('phone_calls').update(call.id, { 'pin_failures+': 1 });
  return { status: 'wrong_pin', message: `That PIN is not right. ${Math.max(0, 4 - fails)} tries left this hour.` };
}

// ── calls from the gateway ────────────────────────────────────────────────

/** The live, admitted call with this id, or a 404. */
export async function liveCall(callUuid: string, opts: { settledClientCall?: boolean } = {}) {
  const pb = await adminPb();
  const call = await pb.collection('phone_calls').getFirstListItem<CallRow>(pb.filter('call_uuid = {:c}', { c: callUuid })).catch(() => null);
  if (!call || call.decision !== 'admitted') throw new HttpError(404, 'No such call.');
  // A settled call is over, except that a client call's late end report still writes the answers back (once).
  if (call.settled_at && !(opts.settledClientCall && clientCallIdOf(call))) throw new HttpError(404, 'No such call.');
  const user = await pb.collection('users').getOne<UserRecord & { disabled?: boolean }>(call.user).catch(() => null);
  if (!user || user.disabled) throw new HttpError(403, 'Account unavailable.');
  return { call, user, pb };
}

/** One pending call back per lawyer; asking again moves it. */
export async function scheduleCallback(user: UserRecord, minutes: number, reason: string, payload = '') {
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 0 || m > 240) return { status: 'error', message: 'Call backs can be 1 to 240 minutes from now.' };
  const pb = await adminPb();
  const binding = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('user = {:u} && enabled = true && verified_at != ""', { u: user.id })).catch(() => null);
  if (!binding) return { status: 'error', message: 'There is no verified number to call back.' };
  const due = pbDate(new Date(Date.now() + m * 60_000));
  const data = { user: user.id, firm: user.firm, phone: binding.phone, reason: String(reason || '').slice(0, 300), payload: payload.slice(0, 8000), due_at: due, status: 'scheduled' };
  const existing = await pb.collection('phone_callbacks').getFirstListItem<any>(pb.filter('user = {:u} && status = "scheduled"', { u: user.id })).catch(() => null);
  // A ready answer never replaces a call back the lawyer asked for, and the other way round: keep both.
  if (existing && !existing.payload && !payload) await pb.collection('phone_callbacks').update(existing.id, data);
  else await pb.collection('phone_callbacks').create({ ...data, attempts: 0 });
  return { status: 'ok', message: m ? `Call back scheduled in ${m} minute${m === 1 ? '' : 's'}.` : 'Calling back now.' };
}

/**
 * A call Nyaya Setu places later at a set time (voice panel schedule_call), up to 7
 * days ahead. Same row as a call back: the sweep dials it when due, and the
 * call opens with `reason` (plus whatever Nyaya Setu remembers they have not heard).
 */
export async function scheduleCallAt(user: UserRecord, at: Date, reason: string) {
  const ms = at.getTime() - Date.now();
  if (!Number.isFinite(ms) || ms < -60_000) return { status: 'error', message: 'That time has already passed. Ask for a time in the future.' };
  if (ms > 7 * 86_400_000) return { status: 'error', message: 'Calls can be booked up to 7 days ahead.' };
  const pb = await adminPb();
  const binding = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('user = {:u} && enabled = true && verified_at != ""', { u: user.id })).catch(() => null);
  if (!binding) return { status: 'error', message: 'There is no verified phone number on this account. It is added in Settings, Phone line.' };
  await pb.collection('phone_callbacks').create({
    user: user.id, firm: user.firm, phone: binding.phone, reason: String(reason || '').slice(0, 300), payload: '',
    due_at: pbDate(new Date(Math.max(Date.now(), at.getTime()))), status: 'scheduled', attempts: 0,
  });
  return { status: 'ok', message: 'Booked.' };
}

/** Stream closed: what the model cost. Settlement waits for this. */
export async function recordEnded(call: CallRow, modelUsd: number, reason: string) {
  const pb = await adminPb();
  await pb.collection('phone_calls').update(call.id, {
    answered_at: call.answered_at || call.created,
    ended_at: call.ended_at || pbDate(new Date()),
    model_usd: Math.max(0, Number(modelUsd) || 0),
    model_final: true,
    end_reason: call.end_reason || String(reason || '').slice(0, 80),
  });
}

// ── the sweep: dial due call backs, settle ended calls ─────────────────────

let sweeping = false;

export async function sweep() {
  const c = phoneConfig();
  if (!c.enabled || sweeping) return;
  sweeping = true;
  try {
    const pb = await adminPb();
    const now = new Date();
    for (const cb of await pb.collection('phone_callbacks').getFullList<any>({ filter: pb.filter('status = "dialing" && due_at < {:s}', { s: pbDate(new Date(now.getTime() - 10 * 60_000)) }) })) {
      await pb.collection('phone_callbacks').update(cb.id, { status: 'missed' });
    }
    const due = await pb.collection('phone_callbacks').getList<any>(1, 5, { filter: pb.filter('status = "scheduled" && due_at <= {:s}', { s: pbDate(now) }), sort: 'due_at', expand: 'user' });
    for (const cb of due.items) {
      await pb.collection('phone_callbacks').update(cb.id, { status: 'dialing', 'attempts+': 1 });
      const e = cb.expand?.user ? await eligible(pb, cb.expand.user, 'outbound') : { refusal: 'unregistered' };
      if ('refusal' in e) {
        // Busy: the lawyer is on the line right now; try again in two minutes, at most three times.
        if (e.refusal === 'busy' && cb.attempts < 3) await pb.collection('phone_callbacks').update(cb.id, { status: 'scheduled', due_at: pbDate(new Date(Date.now() + 120_000)) });
        else await pb.collection('phone_callbacks').update(cb.id, { status: 'failed' });
        continue;
      }
      const req = await dial(cb.phone, `/api/phone/outbound/${cb.id}`, `/api/phone/hangup/${cb.id}`, { machineDetection: true, timeLimitS: Math.round(e.maxMs / 1000) });
      await pb.collection('phone_callbacks').update(cb.id, req === null ? { status: 'failed' } : { request_uuid: req });
    }
    // Calls to clients the advocates asked for (lib/os/phone/client-calls.ts).
    await sweepClientCalls(pb, now).catch((err) => console.error('[phone] client calls failed:', err?.message || err));
    const ended = await pb.collection('phone_calls').getList<CallRow>(1, 10, { filter: pb.filter('settled_at = "" && ended_at != "" && ended_at < {:s}', { s: pbDate(new Date(now.getTime() - 10_000)) }), sort: 'ended_at' });
    for (const call of ended.items) await settle(pb, call).catch((err) => console.error(`[phone] settle ${call.call_uuid} failed:`, err?.message || err));
  } catch (err: any) {
    console.error('[phone] sweep failed:', err?.message || err);
  } finally {
    sweeping = false;
  }
}

/** Charge a finished call exactly once: model cost plus the carrier's own figure. */
async function settle(pb: PocketBase, call: CallRow) {
  const age = Date.now() - Date.parse(String(call.ended_at).replace(' ', 'T'));
  if (!call.user || call.decision.startsWith('rejected')) {
    await pb.collection('phone_calls').update(call.id, { settled_at: pbDate(new Date()), cost_usd: 0 });
    return;
  }
  // The gateway writes the model cost as the stream closes. Wait for it unless it never will.
  // A client call's report carries the answers: give it longer before settling without it.
  if (call.decision === 'admitted' && !call.model_final && age < (clientCallIdOf(call) ? 15 * 60_000 : 120_000)) return;
  const c = phoneConfig();
  const seconds = call.billed_seconds || 0;
  const rate = call.direction === 'outbound' ? c.outboundUsdPerMin : c.inboundUsdPerMin;
  // Plivo's record can lag the hangup. Wait for it, then fall back to the rate.
  const carrier = (await carrierCost(call.call_uuid)) ?? (age > 600_000 ? Math.ceil(seconds / 60) * rate : undefined);
  if (carrier === undefined) return;
  const cost = Math.round((Number(call.model_usd || 0) + carrier) * 1e6) / 1e6;
  // Idempotent on the call id: a second settle finds the event and only marks the row.
  const already = await pb.collection('events').getList(1, 1, { filter: pb.filter('type = "model.call" && resource_type = "phone_call" && resource_id = {:r}', { r: call.id }), fields: 'id' });
  const clientCall = clientCallIdOf(call);
  if (!already.items.length && cost > 0) {
    const user = await pb.collection('users').getOne<UserRecord>(call.user).catch(() => null);
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    // A call to a client is charged to the matter it was for.
    const matter = clientCall ? (await pb.collection('client_calls').getOne<any>(clientCall).catch(() => null))?.matter || '' : '';
    await audit({
      firm: call.firm, matter, actor: user, actorType: 'integration', actorLabel: `${user?.name || 'Lawyer'} via the Nyaya Setu phone line`,
      type: 'model.call',
      summary: clientCall ? `Nyaya Setu called a client for ${user?.name || 'the advocate'}, ${minutes} min` : `Phone call with Nyaya Setu, ${call.direction === 'outbound' ? 'Nyaya Setu called back' : 'lawyer called in'}, ${minutes} min`,
      resourceType: 'phone_call', resourceId: call.id, detail: { seconds, model_usd: call.model_usd, carrier_usd: carrier, ...(clientCall ? { client_call: clientCall } : {}) },
      model: 'phone line (Gemini Live + Plivo)', costUsd: cost,
    });
    await meterUsage(call.firm, 'phone_seconds', seconds, cost);
    if (clientCall) await clientCallSettled(pb, clientCall, cost);
  }
  await pb.collection('phone_calls').update(call.id, { carrier_usd: carrier, cost_usd: cost, settled_at: pbDate(new Date()) });
}

let started = false;
/** Called once at server start (instrumentation.ts). */
export function startPhoneSweep() {
  if (started || !phoneConfig().enabled) return;
  started = true;
  setInterval(() => void sweep(), 15_000).unref?.();
  console.log(`[phone] line ${phoneConfig().line} on; stream ${phoneConfig().streamUrl}`);
}

export { REJECT_XML, HANGUP_XML };
export type { CallRow };
