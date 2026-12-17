// (server-only) Client for the Nyaya Setu engine's internal quick API.
// Callers MUST authenticate the lawyer (requireUser / requireMatter) first;
// the engine trusts this service via ENGINE_KEY and re-checks matter policy.
import type { UserRecord } from './types';

const ENGINE_URL = process.env.ENGINE_URL || 'http://127.0.0.1:8787';
const ENGINE_KEY = process.env.ENGINE_KEY || 'local-dev-engine-key';
// A hosted deployment (a platform owner is configured) must not use the dev key.
const HOSTED = !!process.env.PLATFORM_ADMIN_EMAIL;

export type QuickOp = 'brief' | 'review' | 'ask' | 'redline' | 'draft' | 'email' | 'playbook' | 'search' | 'intake' | 'read' | 'graph' | 'chat' | 'deployment' | 'browse' | 'browse_control' | 'browse_forget'
  | 'inbox_draft' | 'inbox_import' | 'calendar_add' | 'brief_now' | 'workflow_status' | 'drive_token' | 'drive_import' | 'narrative' | 'match'
  | 'causelist_refresh' | 'conversation_suggest';

export async function quick<T = any>(op: QuickOp, user: UserRecord, payload: Record<string, unknown>, opts: { timeoutMs?: number } = {}): Promise<T> {
  if (HOSTED && ENGINE_KEY.length < 24) throw new Error('ENGINE_KEY (24+ characters) is not set on this server');
  const res = await fetch(`${ENGINE_URL}/quick/${op}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-engine-key': ENGINE_KEY },
    body: JSON.stringify({ ...payload, firm: user.firm, user: { id: user.id, name: user.name } }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 10 * 60 * 1000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.error || `Nyaya Setu is unavailable (${res.status})`);
    err.status = res.status === 403 ? 403 : res.status === 400 ? 400 : 502;
    throw err;
  }
  return data as T;
}

/*
Quick API contract (engine/src/quick.ts):
  brief    { matter, force?, surface? } → { brief, cached?, empty? } (saved as matters.summary)
  review   { matter?, title, text, playbook?, focus?, surface? } → { document, findings[{title, severity, topic, consent_required, analysis, deviation, recommendation, action_required, needs_judgment, readings, locator, quote, verified, match, start, end}], truncated, playbook }
  ask      { matter?, question, text?, surface? } → { answer (markdown, [P1] refs), citations[{key, source, label, quote, start, end}] }
  redline  { matter?, text, instruction?, playbook?, side?, surface? } → { summary, edits[{find, replace, reason, anchored, locator}] }
  draft    { matter?, instruction, template?, context?, surface? } → { title, text, notes[] }
  email    { matter?, from, subject, body, instruction?, surface? } → { summary[], requests[], deadlines[{title,due_text}], reply, injection_warning }
  playbook { text } → { name, practice, positions[{topic, preferred, fallback, escalate, severity}] }
  search   { matter, query, limit? } → { results[{source, document, locator, text, start, end}] }
  intake   { sources[{kind, name, text}], messages[{role, text}], draft, options } → { reply, summary, fields[{field, value, confidence, source, source_name, quote}], parties[], facts[], dates[], questions[] }
  read     { name, data (base64) } → { text, pages, chars, ocr }
  narrative { text, matter?, today, firm_name, options } → intake result + { court, court_code, case_type, case_numbers[], cnr, client_phone, counterparty, client_name, matter_name, match{matter, score, reasons, name, number}|null, candidates[] }
  match    { client_name?, counterparty?, parties?, case_numbers?, court_code?, case_type?, subject? } → { match|null, candidates[] }  (no model call)
  conversation_suggest { conversation, asked[{question, state}] } → { questions[{question, why}] } (3 to 6, English)
  graph    { matter, op: overview|search|node|neighbors|path|timeline, args } → { text, evidence[{source, locator, quote, start, end, verified}], nodes[], ready, titles{sourceId: title} }  (no model call)
*/
