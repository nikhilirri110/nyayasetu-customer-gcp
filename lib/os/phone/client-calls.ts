// (server-only) Nyaya Setu calls a client for the advocate.
//
// The advocate taps "Call client" on a matter's open questions (that tap is the
// approval, kept in the audit trail). The row waits in client_calls until the
// phone sweep (server.ts, every 15 s) dials it inside calling hours, from this
// site's line. When the client answers, the call streams to the voice gateway
// like the lawyer's phone line, with its own narrow persona
// (lib/os/client-call-voice.ts): only the approved questions, honest about
// being an automated assistant, no legal advice, nothing about other matters.
//
// Scope: only a number saved on the matter's client or its client-side contacts,
// in this site's country, for a matter the advocate is on (checked when asked
// and again before every dial). Unanswered: two more tries two hours apart,
// then the advocate is told. Afterwards the answers go back to the matter (a
// "client call" source with the transcript, the audio kept with the call, the
// conversation's gaps marked answered with the client's words).
//
// Keep everything (pilot): transcript and audio are kept and never deleted.
//
// India only in this release: the India site's line and numbers. Nyaya Setu says who
// it is and whose office it calls from, and nothing about the matter until
// the person confirms they are the client. The call is recorded and kept; the
// advocate takes the client's consent (no spoken recording notice).
import type PocketBase from 'pocketbase';
import { adminPb, audit, HttpError, teamMatter } from '../server';
import { serverCountry, terms } from '../country';
import { voiceEnabled, voiceMatterBlock } from '../voice-server';
import type { ClientRecord, FirmRecord, MatterRecord, UserRecord } from '../types';
import type { ClientCallContext, ClientCallLanguage } from '../client-call-voice';
import { HANGUP_XML, normalizePhone, phoneForCountry, streamXml } from './plivo';
import { gapWrite, writeGapToRecords } from '../gap-fields';
import {
  CANCELLED_PREFIX, CLIENT_CALL_DEFER_MS, CLIENT_CALL_MAX_DEFERRALS, CLIENT_CALL_MAX_GAPS, CLIENT_CALL_MAX_MS, CLIENT_CALL_MAX_TRIES, CLIENT_CALL_MIN_MS, CLIENT_CALL_RETRY_MS, advocateTitle, callRecordMarkdown,
  callSummary, callTargets, clientCallback, clientCallIdOf, mergeAnswer, normalizeGaps, openGaps, pickTarget, toTranscript,
  type CallAnswer, type CallGap, type ClientCallRow,
} from './client-call-logic';
import { clientCallZone, inCallingHours, localStamp, nextCallingTime, parseLocalTime, spokenTime } from './calling-hours';
import { cancelRequest, dial, eligible, hangupCall, hangupHook, pbDate, phoneConfig, recordEnded, scheduleCallback, signStreamTicket, xml, type CallRow } from './server';

const OPEN_FILTER = '(status = "queued" || status = "calling" || status = "rescheduled")';
/** client_calls.plivo_call while ringing: "req:<Plivo request id>"; once answered, the call id itself. */
const REQUEST_PREFIX = 'req:';
const ringing = (row: Pick<ClientCallRow, 'plivo_call'>) => String(row.plivo_call || '').startsWith(REQUEST_PREFIX);
const answeredCall = (row: Pick<ClientCallRow, 'plivo_call'>) => !!row.plivo_call && !ringing(row);
/** A webhook about an earlier try (its request id is not this try's): not this call's business. */
const otherTry = (row: Pick<ClientCallRow, 'plivo_call'>, params: Record<string, string>) => ringing(row) && !!params.RequestUUID && row.plivo_call !== `${REQUEST_PREFIX}${params.RequestUUID}`;
const parseDate = (s: string) => Date.parse(String(s || '').replace(' ', 'T'));
const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

type User = UserRecord & { disabled?: boolean; timezone?: string };
type Firm = FirmRecord & { status?: string };
type Client = ClientRecord & { phone?: string; language?: string; email?: string };

// ── asking for a call ─────────────────────────────────────────────────────

export interface ClientCallRequest {
  matter: string;
  gaps: (string | { id: string; field?: string; question?: string; question_client?: string; why?: string })[];
  conversation?: string;
  client?: string;
  contact?: string;
  phone?: string;
  language?: ClientCallLanguage;
  notify?: 'push' | 'call';
}

/** The matter's client and its client-side contacts with numbers this site can ring. */
async function targetsFor(pb: PocketBase, matter: MatterRecord, country: 'US' | 'IN') {
  const client = matter.client ? await pb.collection('clients').getOne<Client>(matter.client).catch(() => null) : null;
  const contacts = await pb.collection('contacts').getFullList<any>({ filter: pb.filter('firm = {:f} && matters ~ {:m}', { f: matter.firm, m: matter.id }), fields: 'id,name,phone,role,matters' });
  return { client: client && client.firm === matter.firm ? client : null, targets: callTargets(country, client && client.firm === matter.firm ? client : null, contacts, matter.id) };
}

/**
 * The questions to ask: gap objects as sent, or gap ids from a conversation on
 * this matter (or the advocate's own unfiled one).
 */
async function resolveGaps(pb: PocketBase, user: UserRecord, matterId: string, raw: ClientCallRequest['gaps'], conversationId?: string): Promise<CallGap[]> {
  const ids = raw.filter((g): g is string => typeof g === 'string');
  const objects = raw.filter((g): g is Exclude<typeof g, string> => typeof g !== 'string');
  const out: CallGap[] = normalizeGaps(objects, conversationId || '');
  if (!ids.length) return out;
  const convs = conversationId
    ? [await pb.collection('conversations').getOne<any>(conversationId).catch(() => null)].filter(Boolean)
    : await pb.collection('conversations').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matterId }), fields: 'id,firm,matter,started_by,gaps' });
  for (const id of ids) {
    const conv = convs.find((c: any) => Array.isArray(c.gaps) && c.gaps.some((g: any) => g?.id === id));
    if (!conv || conv.firm !== user.firm || (conv.matter ? conv.matter !== matterId : conv.started_by !== user.id)) throw new HttpError(400, `One of the questions was not found on this ${terms().matter}.`);
    out.push(...normalizeGaps([conv.gaps.find((g: any) => g?.id === id)], conv.id).filter((g) => !out.some((o) => o.id === g.id)));
  }
  return out.slice(0, CLIENT_CALL_MAX_GAPS);
}

/** Calls to clients are for the India site only in this release. */
export const CLIENT_CALLS_INDIA_ONLY = 'Nyaya Setu calls clients on the India site only.';

export async function requestClientCall(user: User, input: ClientCallRequest) {
  const country = serverCountry().code;
  if (country !== 'IN') throw new HttpError(403, CLIENT_CALLS_INDIA_ONLY);
  const c = phoneConfig();
  if (!c.enabled) throw new HttpError(503, 'The phone line is not set up on this site yet.');
  const matter = await teamMatter(user, input.matter);
  if (['closed', 'archived', 'deleted'].includes(matter.status)) throw new HttpError(409, `This ${terms().matter} is closed. Reopen it to call the client.`);
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<Firm>(user.firm);
  if (firm.status === 'suspended' || firm.status === 'cancelled') throw new HttpError(403, 'Your firm account is suspended.');
  if (!voiceEnabled(firm)) throw new HttpError(409, 'Nyaya Setu voice is off for your firm. An admin can turn it on in Admin, Model governance.');
  const block = voiceMatterBlock(matter as any, firm);
  if (block) throw new HttpError(403, block.replace('Nyaya Setu voice', 'Nyaya Setu').replace('discuss it', 'call about it'));
  if (input.client && input.client !== matter.client) throw new HttpError(400, `That client is not on this ${terms().matter}.`);
  if (input.conversation) {
    // The questions' conversation must be this matter's (or the advocate's own, not yet filed), in this firm.
    const conv = await pb.collection('conversations').getOne<any>(input.conversation, { fields: 'id,firm,mode,matter,started_by' }).catch(() => null);
    if (!conv || conv.firm !== user.firm || !conv.mode || (conv.matter ? conv.matter !== matter.id : conv.started_by !== user.id)) throw new HttpError(400, `That conversation is not on this ${terms().matter}.`);
  }

  const { client, targets } = await targetsFor(pb, matter, country);
  const target = pickTarget(targets, { contact: input.contact, phone: input.phone }, country);
  if (typeof target === 'string') throw new HttpError(400, target);
  if (target.phone === c.line) throw new HttpError(400, 'That is the Nyaya Setu line itself.');

  const gaps = await resolveGaps(pb, user, matter.id, input.gaps, input.conversation);
  if (!gaps.length) throw new HttpError(400, 'Pick at least one question for Nyaya Setu to ask.');
  const open = await pb.collection('client_calls').getFirstListItem<any>(pb.filter(`matter = {:m} && ${OPEN_FILTER}`, { m: matter.id })).catch(() => null);
  if (open) throw new HttpError(409, `Nyaya Setu already has a call to this client waiting or in progress for this ${terms().matter}.`);
  const notify = input.notify === 'call' ? 'call' : 'push';
  if (notify === 'call') {
    const binding = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('user = {:u} && enabled = true && verified_at != ""', { u: user.id })).catch(() => null);
    if (!binding) throw new HttpError(409, 'Verify your own number in Settings, Phone line, to get the result by phone.');
  }

  const zone = clientCallZone(country, user.timezone);
  const now = new Date();
  const at = nextCallingTime(now, zone);
  const language = (input.language ?? (['te', 'hi', 'en'].includes(String(client?.language)) ? client!.language : '')) as ClientCallLanguage;
  const row = await pb.collection('client_calls').create<ClientCallRow>({
    firm: user.firm, matter: matter.id, client: target.client || matter.client || '', contact: target.contact, phone: target.phone, language,
    requested_by: user.id, gaps, status: 'queued', scheduled_for: pbDate(at), attempts: 0, transcript: [], answers: [], summary: '',
    plivo_call: '', cost_usd: 0, notify_advocate: notify,
  });
  // The "Call client" tap is the advocate's approval of this call and these questions.
  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: 'client_call.requested',
    summary: `${user.name} approved a call by Nyaya Setu to ${target.name} with ${gaps.length} question${gaps.length === 1 ? '' : 's'}`,
    resourceType: 'client_call', resourceId: row.id,
    detail: { approval: 'Call client', gaps: gaps.map((g) => g.id), number_ends: target.phone.slice(-4), scheduled_for: at.toISOString(), notify },
  });
  const later = at.getTime() > now.getTime();
  return { id: row.id, status: 'queued' as const, scheduled_for: at.toISOString(), message: later ? `Outside calling hours. Nyaya Setu will call at ${spokenTime(at, zone)}.` : 'Nyaya Setu is calling now.' };
}

async function ownCall(user: User, id: string) {
  if (!/^[a-z0-9]{15}$/.test(id)) throw new HttpError(404, 'Call not found');
  const pb = await adminPb();
  const row = await pb.collection('client_calls').getOne<ClientCallRow>(id).catch(() => null);
  if (!row || row.firm !== user.firm) throw new HttpError(404, 'Call not found');
  await teamMatter(user, row.matter);
  return { pb, row };
}

export async function cancelClientCall(user: User, id: string) {
  const { pb, row } = await ownCall(user, id);
  if (!['queued', 'calling', 'rescheduled'].includes(row.status)) throw new HttpError(409, 'This call has already finished.');
  if (row.status === 'calling' && row.plivo_call) await (ringing(row) ? cancelRequest(row.plivo_call.slice(REQUEST_PREFIX.length)) : hangupCall(row.plivo_call));
  const summary = `${CANCELLED_PREFIX} by ${user.name}.`;
  await pb.collection('client_calls').update(row.id, { status: 'cancelled', summary });
  await audit({ firm: user.firm, matter: row.matter, actor: user, type: 'client_call.cancelled', summary: `${user.name} cancelled Nyaya Setu's call to the client`, resourceType: 'client_call', resourceId: row.id });
  return { id: row.id, status: 'cancelled' as const, summary };
}

export async function retryClientCall(user: User, id: string) {
  const { pb, row } = await ownCall(user, id);
  if (!['no_answer', 'failed', 'cancelled'].includes(row.status)) throw new HttpError(409, 'Only a call that did not get through can be tried again.');
  if (!openGaps(row.gaps, row.answers).length) throw new HttpError(409, 'Every question on this call is already answered.');
  const other = await pb.collection('client_calls').getFirstListItem<any>(pb.filter(`matter = {:m} && id != {:id} && ${OPEN_FILTER}`, { m: row.matter, id: row.id })).catch(() => null);
  if (other) throw new HttpError(409, `Nyaya Setu already has a call to this client waiting or in progress for this ${terms().matter}.`);
  const zone = clientCallZone(serverCountry().code, user.timezone);
  const at = nextCallingTime(new Date(), zone);
  // A fresh round: one dial and two retries again.
  await pb.collection('client_calls').update(row.id, { status: 'queued', attempts: 0, scheduled_for: pbDate(at), plivo_call: '', summary: '' });
  await audit({ firm: user.firm, matter: row.matter, actor: user, type: 'client_call.retry', summary: `${user.name} asked Nyaya Setu to try the client again`, resourceType: 'client_call', resourceId: row.id, detail: { scheduled_for: at.toISOString() } });
  return { id: row.id, status: 'queued' as const, scheduled_for: at.toISOString() };
}

// ── the client's own details (matter overview) ───────────────────────────

export async function updateClientDetails(user: User, id: string, input: { phone?: string; language?: ClientCallLanguage; email?: string }) {
  if (!/^[a-z0-9]{15}$/.test(id)) throw new HttpError(404, 'Client not found');
  const pb = await adminPb();
  const client = await pb.collection('clients').getOne<Client>(id).catch(() => null);
  if (!client || client.firm !== user.firm) throw new HttpError(404, 'Client not found');
  if (user.role !== 'partner' && user.role !== 'admin') {
    const matters = await pb.collection('matters').getFullList<MatterRecord>({ filter: pb.filter('firm = {:f} && client = {:c}', { f: user.firm, c: id }), fields: 'id,team,walled_users,status' });
    if (!matters.some((m) => m.status !== 'deleted' && (m.team || []).includes(user.id) && !(m.walled_users || []).includes(user.id))) throw new HttpError(403, `You are not on a ${terms().matter} for this client.`);
  }
  const country = serverCountry().code;
  const patch: Record<string, string> = {};
  if (input.phone !== undefined) {
    const phone = input.phone.trim() ? phoneForCountry(input.phone, country) : '';
    if (input.phone.trim() && !phone) throw new HttpError(400, country === 'IN' ? 'Enter an Indian number, for example 98480 12345.' : 'Enter a US number, for example (206) 555-0100.');
    patch.phone = phone;
  }
  if (input.language !== undefined) patch.language = input.language;
  if (input.email !== undefined) patch.email = input.email.trim().toLowerCase();
  if (!Object.keys(patch).length) throw new HttpError(400, 'Nothing to change.');
  const saved = await pb.collection('clients').update<Client>(id, patch);
  // Which details changed, never their values.
  await audit({ firm: user.firm, actor: user, type: 'client.updated', summary: `${user.name} updated ${client.name}'s contact details`, resourceType: 'client', resourceId: id, detail: { fields: Object.keys(patch) } });
  return { id, phone: saved.phone || '', language: saved.language || '', email: saved.email || '' };
}

// ── the sweep: dial due calls, inside calling hours ────────────────────────

async function targetName(pb: PocketBase, row: ClientCallRow): Promise<string> {
  if (row.contact) {
    const c = await pb.collection('contacts').getOne<any>(row.contact).catch(() => null);
    if (c?.name) return c.name;
  }
  const cl = row.client ? await pb.collection('clients').getOne<Client>(row.client).catch(() => null) : null;
  return cl?.name || 'the client';
}

/** Why this call may not go out now (re-checked before every dial), or ''. */
async function scopeProblem(pb: PocketBase, row: ClientCallRow, advocate: User | null, country: 'US' | 'IN'): Promise<string> {
  if (!advocate || advocate.disabled || advocate.firm !== row.firm) return 'the advocate who asked for it is no longer active';
  const matter = await pb.collection('matters').getOne<MatterRecord>(row.matter).catch(() => null);
  if (!matter || matter.firm !== row.firm || ['closed', 'archived', 'deleted'].includes(matter.status)) return `the ${terms().matter} is closed`;
  if (!(matter.team || []).includes(advocate.id) || (matter.walled_users || []).includes(advocate.id)) return `the advocate is no longer on the ${terms().matter}`;
  const firm = await pb.collection('firms').getOne<Firm>(row.firm).catch(() => null);
  if (!firm || !voiceEnabled(firm)) return 'Nyaya Setu voice is off for the firm';
  if (voiceMatterBlock(matter as any, firm)) return "the client's AI policy does not allow it";
  const { targets } = await targetsFor(pb, matter, country);
  if (!targets.some((t) => t.phone === row.phone && (!row.contact || t.contact === row.contact))) return `the number is no longer saved on the client or a contact of the ${terms().matter}`;
  return '';
}

const REFUSAL_TEXT: Record<string, string> = {
  disabled: 'the advocate who asked for it is no longer active', no_firm: 'the firm was not found', firm_suspended: 'the firm account is suspended',
  voice_off: 'Nyaya Setu voice is off for the firm', budget: "the firm's AI budget for this month is used up",
};

/** One sweep pass over client calls (from server.ts sweep, every 15 seconds). */
export async function sweepClientCalls(pb: PocketBase, now: Date) {
  // A call that never reported back (the hang up or the gateway's report was lost) counts as not answered.
  const stale = await pb.collection('client_calls').getFullList<ClientCallRow>({ filter: pb.filter('status = "calling" && updated < {:s}', { s: pbDate(new Date(now.getTime() - CLIENT_CALL_MAX_MS - 20 * 60_000)) }) });
  for (const row of stale) {
    // Answered but the gateway's report never came: never ring the client again for it; keep what was recorded.
    if (answeredCall(row)) await reportLost(pb, row).catch((err) => console.error(`[phone] client call ${row.id} not closed:`, err?.message || err));
    else await unanswered(pb, row, 'no_report');
  }
  const due = await pb.collection('client_calls').getList<ClientCallRow>(1, 5, { filter: pb.filter('(status = "queued" || status = "rescheduled") && scheduled_for <= {:s}', { s: pbDate(now) }), sort: 'scheduled_for' });
  for (const row of due.items) await dialClientCall(pb, row, now).catch((err) => console.error(`[phone] client call ${row.id} not dialled:`, err?.message || err));
}

async function dialClientCall(pb: PocketBase, row: ClientCallRow, now: Date) {
  const country = serverCountry().code;
  const advocate = await pb.collection('users').getOne<User>(row.requested_by).catch(() => null);
  if (country !== 'IN') return close(pb, row, 'failed', 'The call was not placed: calls to clients are for the India site only.', advocate, 'client_call.failed');
  const zone = clientCallZone(country, advocate?.timezone);
  // A time the client chose ("rescheduled") is kept even outside the hours; anything else waits for 09:00.
  if (row.status === 'queued' && !inCallingHours(now, zone)) {
    await pb.collection('client_calls').update(row.id, { scheduled_for: pbDate(nextCallingTime(now, zone)) });
    return;
  }
  const problem = await scopeProblem(pb, row, advocate, country);
  if (problem) return close(pb, row, 'failed', `The call was not placed: ${problem}.`, advocate, 'client_call.failed');
  const e = await eligible(pb, advocate!, 'outbound', { forClient: true });
  if ('refusal' in e) {
    // The line is full or the advocate's hourly cap is reached: try again shortly, a few times, inside calling hours.
    if (e.refusal === 'capacity' || e.refusal === 'hourly_cap') {
      const deferrals = Number(row.deferrals || 0) + 1;
      const next = new Date(now.getTime() + CLIENT_CALL_DEFER_MS);
      if (deferrals > CLIENT_CALL_MAX_DEFERRALS || (row.status === 'queued' && !inCallingHours(next, zone))) {
        return close(pb, row, 'failed', `The call was not placed: the phone line stayed busy. Try again later.`, advocate, 'client_call.failed', { deferrals: deferrals - 1 });
      }
      await pb.collection('client_calls').update(row.id, { scheduled_for: pbDate(next), deferrals });
      return;
    }
    return close(pb, row, 'failed', `The call was not placed: ${REFUSAL_TEXT[e.refusal] || e.refusal}.`, advocate, 'client_call.failed');
  }
  // Not worth ringing a client for a call that would be cut off at once: the same check runs at pick up.
  if (e.maxMs < CLIENT_CALL_MIN_MS) return close(pb, row, 'failed', `The call was not placed: ${REFUSAL_TEXT.budget}.`, advocate, 'client_call.failed');
  const attempt = Number(row.attempts || 0) + 1;
  await pb.collection('client_calls').update(row.id, { status: 'calling', attempts: attempt, plivo_call: '', deferrals: 0 });
  // Voicemail is hung up on, never spoken to: someone else may hear it.
  const req = await dial(row.phone, `/api/phone/client/${row.id}`, `/api/phone/client/${row.id}/hangup`, { machineDetection: true, timeLimitS: Math.round(e.maxMs / 1000) });
  if (req === null) return close(pb, { ...row, attempts: attempt }, 'failed', 'The carrier did not place the call. Check the number, then try again.', advocate, 'client_call.failed');
  // Until the client picks up, the row holds this dial's request id: a late report from an earlier try is told apart from this one.
  if (req) await pb.collection('client_calls').update(row.id, { plivo_call: `${REQUEST_PREFIX}${req}` });
  await audit({ firm: row.firm, matter: row.matter, actorType: 'lisa', actorLabel: 'Nyaya Setu', type: 'client_call.dialed', summary: `Nyaya Setu called the client (try ${attempt} of ${CLIENT_CALL_MAX_TRIES})`, resourceType: 'client_call', resourceId: row.id });
}

/** Close a call for good and tell the advocate (push from the engine; a call if they chose one). */
async function close(pb: PocketBase, row: ClientCallRow, status: 'failed' | 'no_answer' | 'completed', summary: string, advocate: User | null, type: string, detail: Record<string, unknown> = {}) {
  await pb.collection('client_calls').update(row.id, { status, summary });
  await audit({ firm: row.firm, matter: row.matter, actorType: 'lisa', actorLabel: 'Nyaya Setu', type, summary, resourceType: 'client_call', resourceId: row.id, detail });
  if (row.notify_advocate === 'call' && advocate) {
    const name = await targetName(pb, row);
    const r = await scheduleCallback(advocate, 0, `the result of the call to ${name}`.slice(0, 300), summary);
    if (r.status === 'error') console.log(`[phone] client call ${row.id}: advocate call back not booked`);
  }
}

/** The client picked up but the end of the call was never reported: close it with the answers Nyaya Setu saved during the call. */
async function reportLost(pb: PocketBase, row: ClientCallRow) {
  const advocate = await pb.collection('users').getOne<User>(row.requested_by).catch(() => null);
  const name = await targetName(pb, row);
  const answers = row.answers || [];
  if (!answers.length) {
    return close(pb, row, 'failed', `Nyaya Setu reached ${name}, but the record of the call was lost and no answers were saved. Try again if you still need them.`, advocate, 'client_call.failed', { why: 'no_report' });
  }
  await markConversationGaps(pb, row, answers, name);
  const written = await writeKnownFields(pb, row, answers, name);
  const summary = callSummary({ client: name, gaps: row.gaps || [], answers, outcome: 'completed' });
  return close(pb, row, 'completed', summary, advocate, 'client_call.completed', { why: 'no_report', answered: answers.filter((a) => !a.unknown).length, asked: (row.gaps || []).length, ...(written.length ? { fields: written } : {}) });
}

/** Nobody (or only voicemail) answered: try again later in calling hours, or give up after the third try. */
async function unanswered(pb: PocketBase, row: ClientCallRow, why: string) {
  const advocate = await pb.collection('users').getOne<User>(row.requested_by).catch(() => null);
  const name = await targetName(pb, row);
  const tries = Number(row.attempts || 0);
  if (tries >= CLIENT_CALL_MAX_TRIES) {
    return close(pb, row, 'no_answer', callSummary({ client: name, gaps: row.gaps || [], answers: row.answers || [], outcome: 'no_answer', tries }), advocate, 'client_call.no_answer', { why });
  }
  const zone = clientCallZone(serverCountry().code, advocate?.timezone);
  const next = nextCallingTime(new Date(Date.now() + CLIENT_CALL_RETRY_MS), zone);
  const summary = `No answer on try ${tries} of ${CLIENT_CALL_MAX_TRIES}. Nyaya Setu will try again at ${spokenTime(next, zone)}.`;
  await pb.collection('client_calls').update(row.id, { status: 'queued', scheduled_for: pbDate(next), plivo_call: '', summary });
  await audit({ firm: row.firm, matter: row.matter, actorType: 'lisa', actorLabel: 'Nyaya Setu', type: 'client_call.retry_scheduled', summary, resourceType: 'client_call', resourceId: row.id, detail: { why } });
}

// ── Plivo webhooks ────────────────────────────────────────────────────────

/** POST /api/phone/client/:id: the client picked up. */
export async function answerClientCall(id: string, params: Record<string, string>): Promise<Response> {
  const c = phoneConfig();
  const pb = await adminPb();
  const callUuid = params.CallUUID || '';
  const to = normalizePhone(params.To || '');
  const row = /^[a-z0-9]{15}$/.test(id) ? await pb.collection('client_calls').getOne<ClientCallRow>(id).catch(() => null) : null;
  let refusal = '';
  let maxMs = 0;
  if (!row || row.status !== 'calling' || row.phone !== to || !callUuid || otherTry(row, params) || (answeredCall(row) && row.plivo_call !== callUuid)) refusal = 'unknown_client_call';
  else {
    const advocate = await pb.collection('users').getOne<User>(row.requested_by).catch(() => null);
    // The line slot was taken when Nyaya Setu dialled: capacity is not counted again at pick up.
    const e = advocate ? await eligible(pb, advocate, 'outbound', { forClient: true, dialled: true }) : { refusal: 'disabled' };
    if ('refusal' in e) refusal = e.refusal; else maxMs = e.maxMs;
  }
  await pb.collection('phone_calls').create({
    call_uuid: callUuid || `none-${Date.now()}`, user: row?.requested_by || '', firm: row?.firm || '', direction: 'outbound', caller: c.line, called: to || 'unknown',
    decision: refusal ? `rejected:${refusal}` : 'admitted', callback: row ? clientCallback(row.id) : '', max_ms: maxMs,
    ...(refusal ? { ended_at: pbDate(new Date()) } : {}),
  }).catch(() => {});
  if (refusal) {
    console.log(`[phone] client call ${id} refused: ${refusal}`);
    return xml(HANGUP_XML);
  }
  await pb.collection('client_calls').update(row!.id, { plivo_call: callUuid });
  console.log(`[phone] admitted ${callUuid} client call`);
  return xml(streamXml(`${c.streamUrl}?t=${signStreamTicket(callUuid)}`));
}

/** POST /api/phone/client/:id/hangup: the call ended, answered or not. */
export async function clientCallHangup(id: string, params: Record<string, string>) {
  const pb = await adminPb();
  const callUuid = params.CallUUID || '';
  const row = /^[a-z0-9]{15}$/.test(id) ? await pb.collection('client_calls').getOne<ClientCallRow>(id).catch(() => null) : null;
  if (row && row.status === 'calling' && !answeredCall(row) && !otherTry(row, params)) {
    // Never connected to Nyaya Setu: no answer, busy, or voicemail that machine detection hung up on (which may still cost a minute).
    if (callUuid) await pb.collection('phone_calls').create({ call_uuid: callUuid, user: row.requested_by, firm: row.firm, direction: 'outbound', caller: phoneConfig().line, called: row.phone, decision: 'unanswered', callback: clientCallback(row.id) }).catch(() => {});
    await hangupHook(params);
    await unanswered(pb, row, String(params.HangupCause || 'no_answer').slice(0, 60));
    return;
  }
  // Answered: the gateway's report (clientCallEnded) writes the result back.
  await hangupHook(params);
}

// ── the gateway (app/api/os/phone/gateway) ──────────────────────────────────

/** The client call behind a live phone call, or a 404. */
async function rowForCall(pb: PocketBase, call: CallRow): Promise<ClientCallRow> {
  const id = clientCallIdOf(call);
  const row = id ? await pb.collection('client_calls').getOne<ClientCallRow>(id).catch(() => null) : null;
  if (!row || row.plivo_call !== call.call_uuid) throw new HttpError(404, 'No such call.');
  return row;
}

function matterInWords(m: MatterRecord | null): string {
  if (!m) return `their ${terms().matter}`;
  const kind = [m.matter_type, m.practice].map((s) => String(s || '').replace(/_/g, ' ').trim()).find(Boolean);
  return `${m.name}${kind ? ` (a ${kind} ${terms().matter})` : ''}`;
}

/** What the gateway learns when the client picks up: only what this call needs. */
export async function clientCallStart(call: CallRow, advocate: User) {
  const pb = await adminPb();
  const row = await rowForCall(pb, call);
  const country = serverCountry().code;
  const zone = clientCallZone(country, advocate.timezone);
  const [firm, matter, name] = await Promise.all([
    pb.collection('firms').getOne<Firm>(row.firm),
    pb.collection('matters').getOne<MatterRecord>(row.matter).catch(() => null),
    targetName(pb, row),
  ]);
  const asked = new Set((row.answers || []).map((a) => a.gap_id));
  const client: ClientCallContext = {
    client: name, advocate: advocateTitle(advocate.name), firm: firm.name, matter: matterInWords(matter),
    language: (['te', 'hi', 'en'].includes(row.language) ? row.language : '') as ClientCallLanguage,
    gaps: (row.gaps || []).filter((g) => !asked.has(g.id)).map((g) => ({ id: g.id, question: g.question, why: g.why })),
    now: localStamp(new Date(), zone), zone, record: true,
  };
  return { kind: 'client' as const, country, trusted: true, maxMs: Math.min(call.max_ms || CLIENT_CALL_MAX_MS, CLIENT_CALL_MAX_MS), name: '', role: '', firm: firm.name, callback: null, memory: '', client };
}

const ok = (message: string) => ({ status: 'ok', message });
const err = (message: string) => ({ status: 'error', message });

/** One client-call tool, run against this call's row only. */
export async function runClientCallTool(call: CallRow, advocate: User, name: string, args: Record<string, unknown>) {
  const pb = await adminPb();
  const row = await rowForCall(pb, call);
  if (row.status !== 'calling') return err('This call is closed. Say a short goodbye and use end_call.');
  if (name === 'end_call') return ok('Ending the call.');
  if (name === 'record_answer') {
    const gap = (row.gaps || []).find((g) => g.id === String(args.gap_id || '').trim());
    if (!gap) return err(`No question has that id. The ids are: ${(row.gaps || []).map((g) => g.id).join(', ')}.`);
    const answer = clip(args.answer, 1000);
    if (!answer) return err('The answer is empty. Ask the client again.');
    const a: CallAnswer = { gap_id: gap.id, answer, quote: clip(args.quote, 1000), ...(args.unknown === true ? { unknown: true } : {}), at: new Date().toISOString() };
    const answers = mergeAnswer(row.answers, a);
    await pb.collection('client_calls').update(row.id, { answers });
    const asked = new Set(answers.map((x) => x.gap_id));
    const next = (row.gaps || []).find((g) => !asked.has(g.id));
    return ok(next ? `Saved. Next question [${next.id}]: ${next.question}` : 'Saved. That was the last question: thank them, say the advocate will be in touch, say a short goodbye and use end_call.');
  }
  if (name === 'reschedule_call') {
    const zone = clientCallZone(serverCountry().code, advocate.timezone);
    const minutes = Number(args.minutes);
    const at = typeof args.at === 'string' && args.at.trim() ? parseLocalTime(args.at, zone) : Number.isFinite(minutes) && minutes > 0 ? new Date(Date.now() + Math.round(minutes) * 60_000) : null;
    if (!at) return err('Ask the client for a day and time, then pass it as "YYYY-MM-DD HH:MM".');
    const ms = at.getTime() - Date.now();
    if (ms < 2 * 60_000) return err('That time has passed or is too soon. Ask for a later time.');
    if (ms > 7 * 86_400_000) return err('Nyaya Setu can call back within the next 7 days. Ask for a time within a week.');
    await pb.collection('client_calls').update(row.id, { scheduled_for: pbDate(at) });
    return ok(`Booked for ${spokenTime(at, zone)}. Say that time back to them, then a short goodbye, and use end_call.`);
  }
  return err(`Unknown tool ${name}.`);
}

/** The gateway's recording of the call, kept with the call (never deleted). */
export async function saveClientCallAudio(callUuid: string, wav: Uint8Array) {
  const pb = await adminPb();
  const call = await pb.collection('phone_calls').getFirstListItem<CallRow>(pb.filter('call_uuid = {:c} && decision = "admitted"', { c: callUuid })).catch(() => null);
  if (!call) throw new HttpError(404, 'No such call.');
  const row = await rowForCall(pb, call);
  const form = new FormData();
  const name = `client-call-${new Date().toISOString().slice(0, 10)}-try${row.attempts || 1}.wav`;
  // Appended, so an earlier call's audio (before a reschedule) is kept too.
  form.append('audio+', new Blob([wav as BlobPart], { type: 'audio/wav' }), name);
  await pb.collection('client_calls').update(row.id, form);
  return { file: name };
}

const lastFile = (v: string | string[] | undefined) => (Array.isArray(v) ? v[v.length - 1] || '' : v || '');

/** Where each answer goes (lib/os/gap-fields.ts, the same mapping as an advocate's typed answer); the quote is the client's own words. */
function answerWrites(row: ClientCallRow, answers: CallAnswer[], who: string) {
  const out: { gap: CallGap; answer: CallAnswer; w: Exclude<ReturnType<typeof gapWrite>, string> }[] = [];
  for (const a of answers) {
    if (a.unknown) continue;
    const gap = (row.gaps || []).find((g) => g.id === a.gap_id);
    if (!gap) continue;
    const w = gapWrite(gap.field || '', a.answer, { quote: a.quote || a.answer, source: 'client_call', sourceName: `${who} on a call with Nyaya Setu`, question: gap.question });
    if (typeof w !== 'string') out.push({ gap, answer: a, w });
  }
  return out;
}

/** The answers marked on the conversation the questions came from, and added to its extraction. */
async function markConversationGaps(pb: PocketBase, row: ClientCallRow, answers: CallAnswer[], who: string) {
  const writes = answerWrites(row, answers, who);
  const convIds = new Set((row.gaps || []).map((g) => g.conversation).filter(Boolean) as string[]);
  for (const id of convIds) {
    try {
      const conv = await pb.collection('conversations').getOne<any>(id);
      if (conv.firm !== row.firm || !Array.isArray(conv.gaps) || (conv.matter && conv.matter !== row.matter)) continue;
      let extraction = { ...(conv.extraction || {}) };
      const gaps = conv.gaps.map((g: any) => {
        const hit = writes.find((x) => x.gap.id === g?.id && x.gap.conversation === id);
        if (!hit || g.answered) return g;
        extraction = hit.w.extraction(extraction);
        return { ...g, answered: true, answer: hit.w.value, quote: hit.answer.quote || hit.answer.answer, source: `client_call:${row.id}` };
      });
      await pb.collection('conversations').update(id, { gaps, extraction });
    } catch (e: any) {
      console.error(`[phone] client call ${row.id}: conversation ${id} not updated:`, e?.message || e);
    }
  }
}

/** Answers that have a home on the matter or client record (case numbers, court, CNR, phone, email): filled only where empty. */
async function writeKnownFields(pb: PocketBase, row: ClientCallRow, answers: CallAnswer[], who: string): Promise<string[]> {
  const written: string[] = [];
  for (const { gap, w } of answerWrites(row, answers, who)) {
    try {
      written.push(...await writeGapToRecords(pb, w, { matter: row.matter, client: row.client || undefined }, true));
    } catch (e: any) {
      console.error(`[phone] client call ${row.id}: field ${gap.field} not written:`, e?.message || e);
    }
  }
  return written;
}

/** The stream closed: record the cost, then write the call back to the matter. */
export async function clientCallEnded(call: CallRow, advocate: User, b: { modelUsd: number; reason: string; turns?: unknown[] }) {
  // Settled already (the report came late): the charge is done; only the write-back is left.
  if (!call.settled_at) await recordEnded(call, b.modelUsd, b.reason);
  const pb = await adminPb();
  const row = await rowForCall(pb, call).catch(() => null);
  // Already written back (a repeated report), or cancelled meanwhile.
  if (!row || row.status !== 'calling') return;
  const transcript = toTranscript(b.turns);
  const answers = row.answers || [];
  if (!transcript.some((t) => t.speaker === 'client') && !answers.length) {
    // Picked up but nobody spoke (an answering machine detection missed): as good as no answer.
    await pb.collection('client_calls').update(row.id, { transcript });
    return unanswered(pb, row, 'silent');
  }
  const country = serverCountry().code;
  const zone = clientCallZone(country, advocate.timezone);
  const now = new Date();
  const later = parseDate(row.scheduled_for) - now.getTime() > 60_000;
  const name = await targetName(pb, row);
  const gaps = row.gaps || [];
  const audio = lastFile(row.audio);

  const md = callRecordMarkdown({
    client: name, phone: row.phone, advocate: advocate.name, when: `${spokenTime(now, zone)} (${zone})`, gaps, answers, transcript, audio,
    outcome: later ? `asked to be called again at ${spokenTime(new Date(parseDate(row.scheduled_for)), zone)}` : 'completed',
  });
  const date = now.toISOString().slice(0, 10);
  const filename = `client-call-${date}-${row.id}-${row.attempts || 1}.md`;
  const form = new FormData();
  const fields: Record<string, string> = {
    matter: row.matter, title: `Client call with ${name}, ${date}`, filename, folder: 'client calls', kind: 'correspondence', status: 'queued',
    origin: 'client_call', trust: 'untrusted', version: '1', version_no: '1', received_at: now.toISOString(), uploaded_by: row.requested_by,
    mime: 'text/markdown', meta: JSON.stringify({ client_call: row.id, phone_call: call.call_uuid, audio }),
  };
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([md], { type: 'text/markdown' }), filename);
  const source = await pb.collection('sources').create<any>(form).catch((e: any) => {
    console.error(`[phone] client call ${row.id}: source not saved:`, e?.message || e);
    return null;
  });
  await markConversationGaps(pb, row, answers, name);
  const written = await writeKnownFields(pb, row, answers, name);

  const rescheduledFor = later ? spokenTime(new Date(parseDate(row.scheduled_for)), zone) : undefined;
  const summary = callSummary({ client: name, gaps, answers, outcome: later ? 'rescheduled' : 'completed', rescheduledFor });
  const detail = { answered: answers.filter((a) => !a.unknown).length, asked: gaps.length, source: source?.id || '', audio: !!audio, ...(written.length ? { fields: written } : {}) };
  await pb.collection('client_calls').update(row.id, { transcript, ...(later ? { status: 'rescheduled', attempts: 0, summary } : {}) });
  if (later) {
    await audit({ firm: row.firm, matter: row.matter, actorType: 'lisa', actorLabel: 'Nyaya Setu', type: 'client_call.rescheduled', summary, resourceType: 'client_call', resourceId: row.id, detail });
    return;
  }
  await close(pb, row, 'completed', summary, advocate, 'client_call.completed', detail);
}

/** The settled cost of one leg of the call, added to the call's running total. */
export async function clientCallSettled(pb: PocketBase, id: string, costUsd: number) {
  const row = await pb.collection('client_calls').getOne<ClientCallRow>(id).catch(() => null);
  if (row) await pb.collection('client_calls').update(id, { cost_usd: Math.round((Number(row.cost_usd || 0) + costUsd) * 1e6) / 1e6 });
}
