// Decision adapter: fast, cheap, typed answers (a choice with calibrated
// probabilities) for triage and matching, behind one function so the backend
// can change without touching callers.
//
// Backends:
//  - openrouter (default): OpenRouter's decisions endpoint, ZDR-pinned
//    (Perplexity Decider unless MODEL_TRIAGE_DECISIONS names another decision model on
//    the ZDR list, e.g. typesafe/jev-1.13 or inception/mercury-decide).
//  - openai: OpenAI's Decisions API. Disabled unless OPENAI_DECISIONS_ZDR=1
//    records that OpenAI approved this account for zero data retention.
//  - none: rules only.
// Every call is bounded (timeout, per-firm daily cap, the OpenRouter budget)
// and returns null instead of failing, so triage falls back to the rules.
import { openRouterAvailable, recordOpenRouterSpend } from '../llm.js';
import { zdrProviders } from './zdr.js';

export interface DecisionQuestion { instructions: string; criteria: Record<string, string> }
export interface DecisionAnswer { choice: string; probabilities: Record<string, number>; confidence: number }
export interface DecisionResult { answers: Record<string, DecisionAnswer>; model: string; cost: number; ms: number }

const BACKEND = (process.env.DECISIONS_BACKEND || 'openrouter').toLowerCase();
const DAILY_CAP = Number(process.env.TRIAGE_DAILY_DECISIONS || '2000');
const perDay = new Map<string, number>();
const dayKey = (firm: string) => `${firm}:${new Date().toISOString().slice(0, 10)}`;

// Default from the bake-off (engine/scripts/decisions-bakeoff.ts, 2026-10-13): Perplexity Decider
// 100% / Brier 0.016 vs Jev 96% / 0.074 on 200 synthetic emails, at a quarter of the cost.
export const decisionModel = () => process.env.MODEL_TRIAGE_DECISIONS || 'perplexity/pplx-decider-v1.1-27b';

/** Keep a decision answer honest: a choice from the criteria, probabilities in 0..1. */
export function normalizeAnswer(a: any, criteria: Record<string, string>): DecisionAnswer | null {
  if (!a || typeof a !== 'object') return null;
  const choice = String(a.choice ?? a.value ?? '');
  if (!(choice in criteria)) return null;
  const probabilities: Record<string, number> = {};
  for (const k of Object.keys(criteria)) {
    const p = Number(a.probabilities?.[k]);
    if (Number.isFinite(p)) probabilities[k] = Math.max(0, Math.min(1, p));
  }
  const conf = Number(a.confidence);
  return { choice, probabilities, confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : probabilities[choice] ?? 0 };
}

export async function decide(opts: { purpose: string; firm: string; state: Record<string, unknown>; questions: Record<string, DecisionQuestion>; timeoutMs?: number }): Promise<DecisionResult | null> {
  if (BACKEND === 'none') return null;
  const k = dayKey(opts.firm);
  if ((perDay.get(k) || 0) >= DAILY_CAP) return null;
  perDay.set(k, (perDay.get(k) || 0) + 1);
  const started = Date.now();
  try {
    if (BACKEND === 'openai') return await openaiDecide(opts, started);
    return await openrouterDecide(opts, started);
  } catch (err: any) {
    console.warn(`[decide] ${opts.purpose}:`, String(err?.message || err).slice(0, 200));
    return null;
  }
}

async function openrouterDecide(opts: Parameters<typeof decide>[0], started: number): Promise<DecisionResult | null> {
  if (!openRouterAvailable()) return null;
  const model = decisionModel();
  const only = zdrProviders(model);
  if (!only.length) return null; // no live ZDR endpoint: fail closed to the rules
  const res = await fetch('https://openrouter.ai/api/alpha/decisions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json', 'X-Title': 'Nyaya Setu' },
    body: JSON.stringify({
      model, state: opts.state,
      questions: Object.fromEntries(Object.entries(opts.questions).map(([id, q]) => [id, { type: 'choice', instructions: q.instructions, criteria: q.criteria }])),
      provider: { zdr: true, data_collection: 'deny', allow_fallbacks: false, only },
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j?.error?.message || `decisions ${res.status}`);
  const cost = Number(j.usage?.cost || 0);
  recordOpenRouterSpend(cost, opts.purpose.split(/[.:]/)[0]);
  const answers: Record<string, DecisionAnswer> = {};
  for (const [id, q] of Object.entries(opts.questions)) {
    const a = normalizeAnswer(j.answers?.[id], q.criteria);
    if (a) answers[id] = a;
  }
  return { answers, model: `${j.model || model} (ZDR)`, cost, ms: Date.now() - started };
}

async function openaiDecide(opts: Parameters<typeof decide>[0], started: number): Promise<DecisionResult | null> {
  // Client email may only reach OpenAI under a written ZDR approval for this account.
  if (process.env.OPENAI_DECISIONS_ZDR !== '1' || !process.env.OPENAI_API_KEY) return null;
  const model = process.env.MODEL_OPENAI_DECISIONS || 'gpt-6-luna';
  const res = await fetch('https://api.openai.com/v1/decisions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, state: opts.state, store: false,
      questions: Object.fromEntries(Object.entries(opts.questions).map(([id, q]) => [id, { type: 'choice', instructions: q.instructions, criteria: q.criteria }])),
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j?.error?.message || `openai decisions ${res.status}`);
  const answers: Record<string, DecisionAnswer> = {};
  for (const [id, q] of Object.entries(opts.questions)) {
    const a = normalizeAnswer(j.answers?.[id], q.criteria);
    if (a) answers[id] = a;
  }
  return { answers, model: `${model} (OpenAI, ZDR)`, cost: Number(j.usage?.cost || 0), ms: Date.now() - started };
}
