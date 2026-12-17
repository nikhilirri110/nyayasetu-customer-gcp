// Nyaya Setu execution engine — configuration.
// Local-only by construction: refuses to start against a non-local PocketBase.

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Load engine/.env (git-ignored; holds OPENROUTER_API_KEY) without a dependency.
const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(String.fromCharCode(10))) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

function env(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback;
}

export const config = {
  pbUrl: env('OS_PB_URL', 'http://127.0.0.1:8091'),
  pbAdminEmail: env('OS_PB_ADMIN_EMAIL', 'admin@councilgpt.local'),
  pbAdminPassword: env('OS_PB_ADMIN_PASSWORD', 'councilgpt-local-admin'),
  port: Number(env('ENGINE_PORT', '8787')),

  // Model gateway. Every model call must use a model on the firm allowlist;
  // anything else fails closed (compliance BR-05 / MOD-01).
  models: {
    planner: env('MODEL_PLANNER', 'claude-opus-5-5'),
    review: env('MODEL_REVIEW', 'claude-sonnet-5'),
    council: env('MODEL_COUNCIL', 'claude-opus-5-5'),
    drafting: env('MODEL_DRAFTING', 'claude-opus-5-5'),
    chat: env('MODEL_CHAT', 'claude-sonnet-5'),
    fast: env('MODEL_FAST', 'claude-sonnet-5'),
    // Reads scanned PDF pages and photos natively (vision), replacing local OCR.
    reader: env('MODEL_READER', env('MODEL_FAST', 'claude-sonnet-5')),
    // Independent second model family for the Council (US, ZDR-only routing).
    councilAlt: env('MODEL_COUNCIL_ALT', process.env.OPENROUTER_API_KEY ? 'openrouter:openai/gpt-6-sol' : ''),
  },
  allowedModels: env('ALLOWED_MODELS', 'claude-sonnet-5,claude-opus-5-5,openrouter:openai/gpt-6-astra,openrouter:openai/gpt-6-sol').split(',').map((s) => s.trim()),

  // Model call slots: bulk work (reviews, ingest, graphs, jobs) and interactive
  // work (chat, voice, quick answers) have separate lanes; one firm may hold at
  // most firmConcurrency slots of a lane.
  concurrency: Number(env('LLM_CONCURRENCY', '4')),
  interactiveConcurrency: Number(env('LLM_INTERACTIVE_CONCURRENCY', '4')),
  firmConcurrency: Number(env('LLM_FIRM_CONCURRENCY', String(Math.max(1, Number(env('LLM_CONCURRENCY', '4')) - 1)))),
  pollMs: Number(env('ENGINE_POLL_MS', '1200')),
  stepStaleMs: Number(env('STEP_STALE_MS', String(20 * 60 * 1000))),
  maxDocChars: Number(env('MAX_DOC_CHARS', '600000')),
  courtListenerToken: env('COURTLISTENER_TOKEN', ''),
  // India case law (COUNTRY_CODE=IN). Paid API; without a key Nyaya Setu attaches no
  // authority rather than citing from memory.
  indianKanoonToken: env('INDIAN_KANOON_API_KEY', ''),
  indianKanoonUrl: env('INDIAN_KANOON_BASE_URL', 'https://api.indiankanoon.org').replace(/\/+$/, ''),
  // When set, LLM calls are served from recorded fixtures (tests / offline demo).
  fixturesDir: env('LLM_FIXTURES_DIR', ''),
  recordDir: env('LLM_RECORD_DIR', ''),
};

export function assertLocal(url: string = config.pbUrl) {
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', 'pocketbase', 'host.docker.internal'].includes(host)) {
    throw new Error(`Refusing to run against non-local PocketBase (${host}). v5 is local-containers only.`);
  }
}
