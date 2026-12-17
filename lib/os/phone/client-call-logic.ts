// Nyaya Setu calls a client: the rules that need no database. Who may be called, which
// questions are still open, what the call wrote down, and how the advocate is told.
import { phoneForCountry } from './numbers';
import type { ClientCallAnswer, ClientCallGap, ClientCallStatus } from '../types';
import { terms } from '@/lib/os/country';

export type { ClientCallStatus };

/** One dial and two retries when no one answers, then the advocate is told. */
export const CLIENT_CALL_MAX_TRIES = 3;
export const CLIENT_CALL_RETRY_MS = 2 * 3_600_000;
/** A call to a client is short: a few questions. */
export const CLIENT_CALL_MAX_MS = 10 * 60_000;
export const CLIENT_CALL_MAX_GAPS = 8;
/** Waiting to be dialled, or on the line. */
export const CLIENT_CALL_OPEN = ['queued', 'calling', 'rescheduled'] as const;
/**
 * A call the advocate cancelled has status `cancelled` and a summary that starts
 * with this word (rows cancelled before that status existed are `failed`; the
 * push pass in the engine skips both).
 */
export const CANCELLED_PREFIX = 'Cancelled';
/** The line was busy: put the dial back five minutes, at most this many times. */
export const CLIENT_CALL_DEFER_MS = 5 * 60_000;
export const CLIENT_CALL_MAX_DEFERRALS = 6;
/** A dial needs room for a useful call: refuse one with less time than this left in the budget. */
export const CLIENT_CALL_MIN_MS = 2 * 60_000;
/** Contact roles Nyaya Setu may ring: the client's own people, never opposing counsel, the court, colleagues or an unknown role. */
export const CALLABLE_CONTACT_ROLES = ['client'];
/** phone_calls.callback for a call to a client: "client:<client_calls id>". */
export const CLIENT_CALLBACK_PREFIX = 'client:';


/** A question the advocate approved for the call (from conversations.gaps or the request). */
export type CallGap = ClientCallGap;
export type CallAnswer = ClientCallAnswer;
export interface TranscriptTurn { speaker: 'lisa' | 'client'; text: string }

export interface ClientCallRow {
  id: string; firm: string; matter: string; client: string; contact: string; phone: string; language: string;
  requested_by: string; gaps: CallGap[] | null; status: ClientCallStatus; scheduled_for: string; attempts: number;
  transcript: TranscriptTurn[] | null; answers: CallAnswer[] | null; summary: string; audio: string | string[];
  plivo_call: string; cost_usd: number; notify_advocate: 'push' | 'call' | ''; deferrals?: number; updated?: string;
}

export const clientCallback = (id: string) => `${CLIENT_CALLBACK_PREFIX}${id}`;
export const clientCallIdOf = (call: { callback?: string }) => (String(call.callback || '').startsWith(CLIENT_CALLBACK_PREFIX) ? String(call.callback).slice(CLIENT_CALLBACK_PREFIX.length) : '');

/** "Adv. Ravi Kumar Reddy" -> "Advocate Reddy". */
export function advocateTitle(name: string): string {
  const words = String(name || '').replace(/^(adv(ocate)?\.?|dr\.?|mr\.?|ms\.?|mrs\.?|sri|smt\.?)\s+/i, '').trim().split(/\s+/).filter(Boolean);
  return words.length ? `Advocate ${words[words.length - 1]}` : 'the advocate';
}

export interface CallTarget { phone: string; name: string; client: string; contact: string }

/**
 * The only numbers Nyaya Setu may ring for a matter: the matter's client and the
 * matter's own contacts marked as the client's (not opposing counsel, the
 * court, colleagues, "other" or a contact with no role), each in this site's
 * country.
 */
export function callTargets(
  country: 'US' | 'IN',
  client: { id: string; name: string; phone?: string } | null,
  contacts: { id: string; name: string; phone?: string; role?: string; matters?: string[] }[],
  matterId: string,
): CallTarget[] {
  const out: CallTarget[] = [];
  const clientPhone = client ? phoneForCountry(client.phone || '', country) : '';
  if (client && clientPhone) out.push({ phone: clientPhone, name: client.name, client: client.id, contact: '' });
  for (const c of contacts) {
    if (!(c.matters || []).includes(matterId)) continue;
    if (!CALLABLE_CONTACT_ROLES.includes(String(c.role || ''))) continue;
    const phone = phoneForCountry(c.phone || '', country);
    if (phone) out.push({ phone, name: c.name || client?.name || 'the client', client: client?.id || '', contact: c.id });
  }
  return out;
}

/** The asked-for target, or the reason it cannot be called. */
export function pickTarget(targets: CallTarget[], ask: { contact?: string; phone?: string }, country: 'US' | 'IN'): CallTarget | string {
  if (ask.contact) return targets.find((t) => t.contact === ask.contact) || `That contact is not on this ${terms().matter}, or has no phone number.`;
  if (ask.phone) {
    const phone = phoneForCountry(ask.phone, country);
    if (!phone) return country === 'IN' ? 'Nyaya Setu can only call Indian numbers (+91) from this site.' : 'Nyaya Setu can only call US numbers (+1) from this site.';
    return targets.find((t) => t.phone === phone) || `Nyaya Setu can only call a number saved on this ${terms().matter}'s client or contacts. Save the number on the client first.`;
  }
  return targets.find((t) => !t.contact) || targets[0] || `Add the client's phone number on the ${terms().matter} first.`;
}

/** The approved questions, deduplicated and capped, in the client's phrasing. */
export function normalizeGaps(raw: { id?: unknown; field?: unknown; question?: unknown; question_client?: unknown; why?: unknown }[], conversation = ''): CallGap[] {
  const seen = new Set<string>();
  const out: CallGap[] = [];
  for (const g of raw) {
    const id = String(g.id || '').trim().slice(0, 60);
    const question = String(g.question_client || g.question || '').trim().slice(0, 400);
    if (!id || !question || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, field: String(g.field || '').slice(0, 60), question, why: String(g.why || '').trim().slice(0, 300), conversation });
    if (out.length >= CLIENT_CALL_MAX_GAPS) break;
  }
  return out;
}

/** Questions without a known answer yet. */
export function openGaps(gaps: CallGap[] | null, answers: CallAnswer[] | null): CallGap[] {
  const done = new Set((answers || []).filter((a) => !a.unknown).map((a) => a.gap_id));
  return (gaps || []).filter((g) => !done.has(g.id));
}

/** A newer answer to the same question replaces the older one. */
export function mergeAnswer(answers: CallAnswer[] | null, a: CallAnswer): CallAnswer[] {
  return [...(answers || []).filter((x) => x.gap_id !== a.gap_id), a];
}

export function toTranscript(turns: unknown[] | undefined): TranscriptTurn[] {
  return (turns || []).flatMap((t: any) => {
    const text = String(t?.text || '').trim();
    if (!text || (t?.role !== 'user' && t?.role !== 'model')) return [];
    return [{ speaker: t.role === 'user' ? 'client' : 'lisa', text: text.slice(0, 4000) } as TranscriptTurn];
  });
}

const clean = (s: string) => String(s || '').replace(/\u2014/g, ', ').trim();

/** The short note the advocate gets (push, Today, and the call back if they chose it). */
export function callSummary(o: { client: string; gaps: CallGap[]; answers: CallAnswer[]; outcome: 'completed' | 'rescheduled' | 'no_answer'; rescheduledFor?: string; tries?: number }): string {
  const first = o.client.split(/\s+/)[0] || o.client;
  if (o.outcome === 'no_answer') return `Nyaya Setu could not reach ${o.client} after ${o.tries || CLIENT_CALL_MAX_TRIES} tries.`;
  const byId = new Map(o.gaps.map((g) => [g.id, g]));
  const known = o.answers.filter((a) => !a.unknown && byId.has(a.gap_id));
  const unknown = o.answers.filter((a) => a.unknown && byId.has(a.gap_id));
  const open = openGaps(o.gaps, o.answers).filter((g) => !unknown.some((u) => u.gap_id === g.id));
  const label = (g: CallGap | undefined) => clean(g?.field ? g.field.replace(/_/g, ' ') : g?.question || '');
  const parts: string[] = [];
  if (o.outcome === 'rescheduled') parts.push(`${first} asked to be called again at ${o.rescheduledFor}.`);
  if (known.length) parts.push(`${first} answered ${known.length} of ${o.gaps.length}: ${known.map((a) => `${label(byId.get(a.gap_id))}: ${clean(a.answer)}`).join('; ')}.`);
  else if (o.outcome === 'completed') parts.push(`${first} picked up but no answers were recorded.`);
  if (unknown.length) parts.push(`Did not know: ${unknown.map((a) => label(byId.get(a.gap_id))).join(', ')}.`);
  if (open.length && o.outcome === 'completed') parts.push(`Still open: ${open.map(label).join(', ')}.`);
  if (o.outcome === 'completed') parts.push(open.length || unknown.length ? `Next: review the answers on the ${terms().matter} and decide how to get the rest.` : `Next: review the answers on the ${terms().matter} and carry on with the work.`);
  const text = parts.join(' ');
  return text.length > 900 ? `${text.slice(0, 897)}...` : text;
}

/** The "client call" source on the matter: questions, answers with quotes, and the whole conversation. */
export function callRecordMarkdown(o: {
  client: string; phone: string; advocate: string; when: string; gaps: CallGap[]; answers: CallAnswer[];
  transcript: TranscriptTurn[]; audio?: string; outcome: string;
}): string {
  const byGap = new Map(o.answers.map((a) => [a.gap_id, a]));
  const masked = o.phone ? `${o.phone.slice(0, 3)} ***** ${o.phone.slice(-4)}` : '';
  const lines = [
    `# Client call with ${o.client}`,
    '',
    `- When: ${o.when}`,
    `- Number: ${masked}`,
    `- Asked by: ${o.advocate}`,
    '- Called by: Nyaya Setu, the office\'s automated assistant',
    `- Outcome: ${o.outcome}`,
    ...(o.audio ? [`- Audio: kept with the call record (${o.audio})`] : []),
    '',
    '## Questions and answers',
    '',
  ];
  for (const g of o.gaps) {
    const a = byGap.get(g.id);
    lines.push(`### ${clean(g.question)}`);
    if (!a) lines.push('', 'Not answered on this call.', '');
    else lines.push('', a.unknown ? `The client did not know. ${clean(a.answer)}` : `Answer: ${clean(a.answer)}`, '', `> ${clean(a.quote).replace(/\n/g, ' ')}`, '');
  }
  lines.push('## Transcript', '', 'Speech is transcribed automatically and may contain errors; the audio is the record.', '');
  for (const t of o.transcript) lines.push(`**${t.speaker === 'lisa' ? 'Nyaya Setu' : o.client}:** ${clean(t.text)}`, '');
  return lines.join('\n');
}
