// LLM_PROVIDER=gemini: Google Gemini on Vertex AI, called over REST so the
// engine needs no Google SDK. Structured output uses Gemini's responseSchema
// (the zod schema is reduced to the OpenAPI subset Vertex accepts); images and
// PDFs go in as inlineData. Tool-using steps are refused here, loudly, so the
// caller degrades (matter chat without graph research) instead of hanging.
// Thinking is off by default: with thinking on, a small maxOutputTokens is
// consumed by thoughts and the JSON answer is cut off mid-object.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { sha256 } from './audit.js';

interface Call {
  purpose: string;
  model: string;
  system: string;
  prompt: string;
  schema?: z.ZodTypeAny;
  images?: { mediaType: string; data: string }[];
  documents?: { mediaType: string; data: string }[];
  signal?: AbortSignal;
  mcpServers?: Record<string, unknown>;
  allowedTools?: string[];
}

const project = () => process.env.GEMINI_PROJECT || process.env.GCP_PROJECT || '';
const location = () => process.env.GEMINI_LOCATION || 'asia-south1';
const priceIn = () => Number(process.env.GEMINI_PRICE_IN || 0.3);
const priceOut = () => Number(process.env.GEMINI_PRICE_OUT || 2.5);
const MODEL_TIMEOUT_MS = 9 * 60_000;
/** Enum values that are the empty string cannot be sent to Vertex; this stands in for them. */
const EMPTY_ENUM = '__none__';

let cached: { token: string; expires: number } | null = null;

function b64url(v: string | Buffer): string {
  return Buffer.from(v).toString('base64url');
}

/** Service-account JWT -> access token, cached until a minute before expiry.
 *  Falls back to the VM metadata server when no key file is mounted. */
async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const file = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (file) {
    const key = JSON.parse(readFileSync(file, 'utf8'));
    const now = Math.floor(Date.now() / 1000);
    const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64url(JSON.stringify({
      iss: key.client_email,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }));
    const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key, 'base64url');
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`Gemini credentials refused (${r.status}): ${String(j.error_description || j.error || '').slice(0, 200)}`);
    cached = { token: j.access_token, expires: Date.now() + Number(j.expires_in || 3600) * 1000 };
    return cached.token;
  }
  const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Gemini credentials unavailable: no key file and metadata server answered ${r.status}`);
  cached = { token: j.access_token, expires: Date.now() + Number(j.expires_in || 3600) * 1000 };
  return cached.token;
}

/** Reduce a draft-07 schema to what Vertex accepts. Refs are inlined from
 *  $defs; keywords outside the supported subset are dropped, not guessed. */
function cleanSchema(schema: any, defs: any, depth = 0): any {
  if (!schema || typeof schema !== 'object' || depth > 12) return {};
  if (typeof schema.$ref === 'string') {
    const name = schema.$ref.replace(/^#\/\$defs\//, '');
    return cleanSchema(defs?.[name] ?? {}, defs, depth + 1);
  }
  const out: any = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type' && typeof v === 'string') out.type = v.toLowerCase();
    else if (k === 'properties' && v && typeof v === 'object') {
      out.properties = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([n, s]) => [n, cleanSchema(s, defs, depth + 1)]));
    } else if (k === 'items') out.items = Array.isArray(v) ? cleanSchema(v[0], defs, depth + 1) : cleanSchema(v, defs, depth + 1);
    else if (k === 'anyOf' || k === 'oneOf') out.anyOf = (v as unknown[]).map((s) => cleanSchema(s, defs, depth + 1));
    else if (k === 'const') out.enum = [v === '' ? EMPTY_ENUM : v];
    else if (k === 'enum' && Array.isArray(v)) {
      // Vertex rejects an empty string inside an enum. Schemas here use ""
      // to mean "not stated", so it travels as a sentinel and is turned back
      // into "" before validation.
      const vals = (v as unknown[]).map((x) => (typeof x === 'string' && x.trim() === '' ? EMPTY_ENUM : x)).filter((x) => x !== null && x !== undefined);
      if (vals.length) out.enum = vals;
    } else if (['description', 'required', 'nullable'].includes(k)) out[k] = v;
  }
  if (out.type === 'object' && !out.properties) out.properties = {};
  return out;
}

/** Turn the empty-enum sentinel back into "" so the zod schema sees what it expects. */
function reviveEmpty(v: any): any {
  if (v === EMPTY_ENUM) return '';
  if (Array.isArray(v)) return v.map(reviveEmpty);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reviveEmpty(x)]));
  return v;
}

function parseJson(text: string): unknown {
  const unfenced = text.replace(/```(?:json)?\s*([\s\S]*?)\s*```/g, '$1').trim();
  const start = unfenced.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in the model reply');
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < unfenced.length; i++) {
    const ch = unfenced[i];
    if (inStr) {
      if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') { depth--; if (depth === 0) return JSON.parse(unfenced.slice(start, i + 1)); }
  }
  throw new Error('unterminated JSON in the model reply');
}

function geminiError(status: number, raw: string): string {
  try {
    const j = JSON.parse(raw);
    const details = Array.isArray(j?.error?.details)
      ? j.error.details.flatMap((d: any) => (Array.isArray(d?.fieldViolations) ? d.fieldViolations.map((f: any) => `${f?.field || ''}: ${f?.description || ''}`) : [d?.reason || ''])).filter(Boolean).slice(0, 4).join(' | ')
      : '';
    return `${status} ${String(j?.error?.status || '')} ${String(j?.error?.message || '').slice(0, 400)}${details ? ` [${details}]` : ''}`.trim();
  } catch {
    return `${status} ${raw.slice(0, 300)}`;
  }
}

async function one(call: Call) {
  const model = String(call.model).replace(/^gemini:/, '');
  const proj = project();
  const loc = location();
  if (!proj) throw new Error('Gemini is not configured: set GEMINI_PROJECT (or GCP_PROJECT)');
  const host = loc === 'global' ? 'aiplatform.googleapis.com' : `${loc}-aiplatform.googleapis.com`;
  const url = `https://${host}/v1/projects/${proj}/locations/${loc}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;

  const generationConfig: any = {
    maxOutputTokens: Number(process.env.GEMINI_MAX_OUTPUT_TOKENS || 32768),
    temperature: Number(process.env.GEMINI_TEMPERATURE || 0.2),
    thinkingConfig: { thinkingBudget: Number(process.env.GEMINI_THINKING_BUDGET || 0) },
  };
  if (call.schema) {
    const json = z.toJSONSchema(call.schema, { target: 'draft-7' }) as any;
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = cleanSchema(json, json.$defs);
  }

  const parts: any[] = [
    ...(call.documents ?? []).map((d) => ({ inlineData: { mimeType: d.mediaType, data: d.data } })),
    ...(call.images ?? []).map((i) => ({ inlineData: { mimeType: i.mediaType, data: i.data } })),
    { text: call.prompt },
  ];
  const body = {
    systemInstruction: { parts: [{ text: call.system }] },
    contents: [{ role: 'user', parts }],
    generationConfig,
  };

  const token = await accessToken();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('Gemini call timed out')), MODEL_TIMEOUT_MS);
  if (call.signal) call.signal.addEventListener('abort', () => ctl.abort(), { once: true });
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
  const raw = await res.text();
  if (!res.ok) {
    if (res.status === 400) console.error(`[gemini] 400 for ${call.purpose}: ${raw.replace(/\s+/g, ' ').slice(0, 1200)}`);
    const err: any = new Error(`Gemini ${geminiError(res.status, raw)}`);
    err.status = res.status;
    throw err;
  }
  let j: any;
  try { j = JSON.parse(raw); } catch { throw new Error('Gemini returned a non-JSON response'); }
  if (j?.promptFeedback?.blockReason) throw new Error(`Gemini refused the prompt (${j.promptFeedback.blockReason})`);
  const cand = j?.candidates?.[0];
  if (!cand) throw new Error('Gemini returned no candidate');
  if (cand.finishReason && !['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(cand.finishReason)) {
    throw new Error(`Gemini stopped early (${cand.finishReason}) for ${call.purpose}`);
  }
  const text = (cand.content?.parts ?? [])
    .filter((p: any) => typeof p?.text === 'string' && !p.thought)
    .map((p: any) => p.text)
    .join('');

  const u = j.usageMetadata || {};
  const tokensIn = Number(u.promptTokenCount || 0);
  const tokensOut = Number(u.candidatesTokenCount || 0) + Number(u.thoughtsTokenCount || 0);
  const cost = (tokensIn * priceIn() + tokensOut * priceOut()) / 1_000_000;
  return { text, tokensIn, tokensOut, cost };
}

export async function callGemini(call: Call, requestHash: string) {
  if (call.mcpServers && call.allowedTools?.length) {
    throw new Error('The Gemini provider does not run tool-using steps yet');
  }
  const started = Date.now();
  let last: any;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await one(call);
      let data: any;
      if (call.schema) {
        data = reviveEmpty(parseJson(r.text));
        const parsed = call.schema.safeParse(data);
        if (!parsed.success) {
          const issues = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ');
          throw Object.assign(new Error(`Gemini output failed validation for ${call.purpose}: ${issues}`), { retriable: true });
        }
        data = parsed.data;
      } else if (!r.text.trim()) {
        throw Object.assign(new Error(`Gemini returned an empty reply for ${call.purpose}`), { retriable: true });
      }
      return {
        data,
        text: r.text,
        model: call.model,
        costUsd: r.cost,
        tokensIn: r.tokensIn,
        tokensOut: r.tokensOut,
        requestHash,
        resultHash: sha256(JSON.stringify(data ?? r.text)),
        ms: Date.now() - started,
        attempts: attempt,
      };
    } catch (e: any) {
      last = e;
      const retriable = e?.retriable === true || e?.status === 429 || Number(e?.status) >= 500 || /fetch failed|ECONN|timeout|aborted|socket/i.test(String(e?.message));
      if (call.signal?.aborted || !retriable || attempt === 3) break;
      console.warn(`[gemini] ${call.purpose} attempt ${attempt} failed (${String(e?.message || e).slice(0, 180)}), retrying`);
      await new Promise((res) => setTimeout(res, 1500 * attempt));
    }
  }
  throw last;
}
