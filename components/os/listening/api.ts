// Writes for listening mode, client calls and narrative intake. Every call goes
// through /api/os (the server checks scope and writes the audit trail); reads
// come live from PocketBase. Shapes follow the India pilot plan's Contracts.
import { osApi, pb } from '@/lib/os/pb';
import { phoneForCountry } from '@/lib/os/phone/numbers';
import type { ClientLanguage, ConversationGap, NarrativeResult, SpeakerRole } from '@/lib/os/types-pilot';
import type { SpeakerInfo, SuggestionState } from './types';

export function createConversation(body: { mode: 'listening' | 'interactive'; matter?: string }) {
  return osApi<{ id: string }>('/conversations', { method: 'POST', json: body });
}

/** One recorded piece. The server transcribes it with speakers and keeps the file. */
export async function uploadAudio(id: string, audio: Blob, seq: number, final: boolean): Promise<{ segments_added: number }> {
  const fd = new FormData();
  fd.append('audio', audio, `piece-${seq}.${audio.type.includes('wav') ? 'wav' : 'webm'}`);
  fd.append('seq', String(seq));
  if (final) fd.append('final', '1');
  const res = await fetch(`/api/os/conversations/${id}/audio`, { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Upload failed (${res.status})`);
  return data;
}

export function processConversation(id: string) {
  return osApi(`/conversations/${id}/process`, { method: 'POST' });
}

/** Change a speaker's role and/or name ('' clears the name). The server marks the speaker as edited, so Nyaya Setu keeps it. */
export function relabelSpeaker(id: string, speaker: string, change: { role?: SpeakerRole; name?: string }) {
  return osApi<{ ok: true; speakers: SpeakerInfo[] }>(`/conversations/${id}`, { method: 'POST', json: { action: 'relabel', speaker, ...change } });
}

/** The advocate answers a missing item themselves (typed). */
export function answerGap(id: string, gap: string, answer: string) {
  return osApi<{ ok: true; gap: ConversationGap }>(`/conversations/${id}`, { method: 'POST', json: { action: 'answer', gap, answer } });
}

export function fileToMatter(id: string, matter: string) {
  return osApi<{ matter: string }>(`/conversations/${id}`, { method: 'POST', json: { action: 'file', target: 'existing', matter } });
}

/** Values keyed by field name (intake fields plus court, case_type, case_numbers, client_phone). */
export type NewMatterFields = Record<string, string | string[]>;

export function fileAsNewMatter(id: string, fields: NewMatterFields) {
  return osApi<{ matter: string }>(`/conversations/${id}`, { method: 'POST', json: { action: 'file', target: 'new', fields } });
}

/** Moves it to Recently discarded (nothing is deleted); restorable until `restore_until`. */
export function discardConversation(id: string) {
  return osApi<{ ok: true; restore_until?: string }>(`/conversations/${id}`, { method: 'POST', json: { action: 'discard' } });
}

/** Back to the status it had; 410 after the 24 hour window. */
export function restoreConversation(id: string) {
  return osApi<{ ok: true; status: string }>(`/conversations/${id}`, { method: 'POST', json: { action: 'restore' } });
}

/** An API call that tells "not there yet" (404, the backend not deployed) apart from a real failure. */
async function osPost<T>(path: string, json: unknown): Promise<{ status: number; data: T | null }> {
  const res = await fetch(`/api/os${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${pb().authStore.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(json),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok && res.status !== 404) throw new Error(data?.error || `Request failed (${res.status})`);
  return { status: res.status, data: res.ok ? (data as T) : null };
}

/** "What did I miss?": questions not asked yet. Null when the server has no such route (degrade quietly). */
export async function suggestQuestions(id: string): Promise<{ id: string; question: string; why: string }[] | null> {
  const r = await osPost<{ questions?: { id: string; question: string; why: string }[] }>(`/conversations/${id}/suggest`, {});
  return r.data ? r.data.questions || [] : null;
}

export async function markSuggestion(id: string, question: string, state: SuggestionState) {
  await osPost(`/conversations/${id}/suggest`, { action: 'mark', id: question, state });
}

export function narrativeIntake(text: string, matter?: string) {
  return osApi<NarrativeResult>('/intake/narrative', { method: 'POST', json: matter ? { text, matter } : { text } });
}

export function updateClient(id: string, body: { phone?: string; language?: ClientLanguage; email?: string }) {
  return osApi(`/clients/${id}`, { method: 'PATCH', json: body });
}

export function startClientCall(body: { matter: string; gaps: string[]; conversation?: string; client?: string; phone?: string; language?: ClientLanguage; notify: 'push' | 'call' }) {
  return osApi<{ id: string }>('/client-calls', { method: 'POST', json: body });
}

export function clientCallAction(id: string, action: 'cancel' | 'retry') {
  return osApi(`/client-calls/${id}`, { method: 'POST', json: { action } });
}

/** A phone number as typed, in E.164 for this site (lib/os/phone/numbers.ts, the server's own rule), or ''. */
export function normalisePhone(raw: string, country: 'IN' | 'US' = 'IN'): string {
  return phoneForCountry(raw, country);
}

export const isPhone = (p: string) => /^\+\d{8,15}$/.test(p);
