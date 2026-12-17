/**
 * Minimal one-shot Claude call for background jobs (doc checks / doc edits) —
 * the same pattern as compaction.ts: a bare Agent SDK query() with no tools,
 * no skills, maxTurns 1. Using the SDK (not a raw HTTP client) keeps every
 * provider working identically (vertex / anthropic / subscription).
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { computeRunCostUsd, type RawUsage, type ModelUsageLite } from './../pricing.js';

function bridgeAbort(signal: AbortSignal): AbortController {
  const controller = new AbortController();
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', () => controller.abort(), { once: true });
  return controller;
}

export async function claudeOneShot(args: {
  prompt: string;
  system: string;
  model: string;
  signal?: AbortSignal;
}): Promise<{ text: string; costUsd: number }> {
  const abortController = args.signal ? bridgeAbort(args.signal) : undefined;

  const iterator = query({
    prompt: args.prompt,
    options: {
      model: args.model,
      systemPrompt: { type: 'text', text: args.system },
      allowedTools: [],
      maxTurns: 1,
      permissionMode: 'dontAsk',
      ...(abortController ? { abortController } : {}),
    } as any,
  });

  let result = '';
  let streamed = '';
  let usage: RawUsage | undefined;
  let modelUsage: Record<string, ModelUsageLite> | undefined;
  for await (const message of iterator as AsyncIterable<any>) {
    if (args.signal?.aborted) break;
    if (message?.type === 'assistant') {
      const blocks = message?.message?.content ?? [];
      for (const b of Array.isArray(blocks) ? blocks : []) {
        if (b?.type === 'text' && typeof b.text === 'string') streamed += b.text;
      }
    } else if (message?.type === 'result') {
      if (message.subtype === 'success' && typeof message.result === 'string') result = message.result;
      usage = (message.usage as RawUsage) ?? usage;
      modelUsage = (message.modelUsage as Record<string, ModelUsageLite>) ?? modelUsage;
    }
  }

  const text = (result || streamed).trim();
  if (!text) throw new Error('model returned empty text');
  const costUsd = computeRunCostUsd({ usage, modelUsage, model: args.model }) ?? 0;
  return { text, costUsd };
}

/** Extract the first JSON object/array from model text (tolerates ``` fences
 * and prose before/after the JSON — models add "Let me know if…" tails despite
 * instructions, and that must not permanently fail the job). */
export function parseModelJson<T>(text: string): T {
  const unfenced = text.replace(/```(?:json)?\s*([\s\S]*?)\s*```/g, '$1').trim();
  const start = unfenced.search(/[[{]/);
  if (start === -1) throw new Error('no JSON found in model output');
  const end = findBalancedEnd(unfenced, start);
  if (end === -1) throw new Error('unterminated JSON in model output');
  return JSON.parse(unfenced.slice(start, end + 1)) as T;
}

/** Index of the bracket closing the object/array opening at `start`, honoring
 * strings/escapes; -1 if never balanced. */
function findBalancedEnd(s: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      depth++;
    } else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
