/**
 * Conversation compaction — keeps a long chat under the model's context window so
 * it can continue indefinitely without ever overflowing.
 *
 * The worker rebuilds the model context from chat history on every run (see
 * chat.ts). As a chat grows, that transcript would eventually blow the context
 * window. Instead of silently dropping old turns (the previous behaviour), we
 * fold the oldest turns into a running summary stored on the chat record and keep
 * only the recent turns verbatim. Each run summarizes ONLY the newly aged-out
 * chunk (incremental), so the cost per run is small and bounded.
 *
 * Safety first: if summarization is unavailable, we fall back to a hard trim of
 * the oldest turns so the prompt still fits — we never let the run overflow.
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import type PocketBase from 'pocketbase';
import { config } from './config.js';
import type { Turn } from './chat.js';
import { computeRunCostUsd, type RawUsage, type ModelUsageLite } from './pricing.js';

/**
 * Model for the compaction summarizer. Compaction is a top-level query(), so the
 * SDK's agent-level 'inherit' alias does not apply — COMPACTION_MODEL=inherit is
 * resolved here to the run's own model instead, keeping 'inherit' meaning the
 * same thing across all four model-tier vars (see config.ts).
 */
export function resolveCompactionModel(runModel: string): string {
  const m = config.compactionModel;
  return !m || m === 'inherit' ? runModel : m;
}

/** Rough token estimate (~4 chars/token). Good enough for budgeting. */
const CHARS_PER_TOKEN = 4;
export function estimateTokens(text: string): number {
  return Math.ceil((text?.length ?? 0) / CHARS_PER_TOKEN);
}

/** Per-turn framing overhead ("User: " / "Assistant: " + separators), in tokens. */
const PER_TURN_OVERHEAD = 8;
/** Target size (tokens) of old turns folded into the summary per summarize call. */
const CHUNK_TOKENS = 8000;

/** Persisted on `chats.metadata.compaction`. */
export interface CompactionState {
  /** Running summary of every turn up to and including `throughCreated`. */
  summary: string;
  /** PocketBase `created` of the newest turn already folded into the summary. */
  throughCreated: string;
  /** How many turns the summary represents (for transparency / debugging). */
  turnsSummarized: number;
  updatedAt: string;
}

export interface CompactResult {
  /** Distilled context for the compacted turns, or undefined if nothing compacted. */
  summary?: string;
  /** The verbatim recent turns to send (oldest first; ends with the current message). */
  recent: Turn[];
  /** USD cost of the summarizer LLM call(s) made this run (0 if none). Billed to
   *  the user alongside the run cost so the usage meter stays accurate. */
  costUsd: number;
  /** Diagnostics for logging. */
  info: { compacted: boolean; turnsSummarized: number; recentTurns: number };
}

const COMPACT_SYSTEM = `You compact a long LEGAL assistant conversation so it fits the model's context window while losing nothing that matters.

Produce an updated running summary that preserves every legally material detail so the assistant can continue seamlessly, as if it still had the full transcript. NEVER drop:
- party names and roles, jurisdictions, and the matter/case at issue
- claims, causes of action, defenses, and the legal theories/elements discussed
- key facts, dates, deadlines, dollar amounts, and figures
- citations (cases, statutes, rules) exactly as given
- decisions made, conclusions reached, and the user's instructions or preferences
- any documents drafted or saved (their title, purpose, and vault location)

Omit only pleasantries and redundant phrasing. Be factual and specific; never invent or infer beyond what was said. Output ONLY the updated summary text — no preamble, no commentary.`;

function transcriptOf(turns: Turn[]): string {
  return turns.map((t) => `${t.role === 'assistant' ? 'Assistant' : 'User'}: ${t.text}`).join('\n\n');
}

/** Result of one summarize call: the new running summary + its priced cost. */
interface SummarizeResult {
  text: string;
  costUsd: number;
}

/** One bounded LLM call: fold `chunk` into `prevSummary`, returning the new summary. */
async function summarizeChunk(
  prevSummary: string,
  chunk: Turn[],
  model: string,
  signal?: AbortSignal,
): Promise<SummarizeResult> {
  const prompt =
    (prevSummary
      ? `Existing running summary of the earlier conversation:\n\n${prevSummary}\n\n---\n\n`
      : '') +
    `New conversation turns to fold into the summary:\n\n${transcriptOf(chunk)}\n\n---\n\n` +
    `Return the COMPLETE updated running summary incorporating these turns.`;

  const abortController = signal ? bridgeAbort(signal) : undefined;

  const iterator = query({
    prompt,
    options: {
      model,
      systemPrompt: { type: 'text', text: COMPACT_SYSTEM },
      // No tools, no skills, no project settings — this is a pure summarization
      // call, isolated from the agent's working configuration.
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
    if (signal?.aborted) break;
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

  const out = (result || streamed).trim();
  if (!out) throw new Error('summarizer returned empty text');
  // Price the summarizer call the same cache-aware way runs are priced.
  const costUsd = computeRunCostUsd({ usage, modelUsage, model }) ?? 0;
  return { text: out, costUsd };
}

async function readState(pb: PocketBase, chatId: string): Promise<CompactionState | null> {
  try {
    const chat: any = await pb.collection('chats').getOne(chatId, { fields: 'metadata' });
    const meta = typeof chat.metadata === 'string' ? safeParse(chat.metadata) : chat.metadata;
    const c = meta?.compaction;
    return c && typeof c.summary === 'string' ? (c as CompactionState) : null;
  } catch {
    return null;
  }
}

async function writeState(pb: PocketBase, chatId: string, state: CompactionState): Promise<void> {
  try {
    const chat: any = await pb.collection('chats').getOne(chatId, { fields: 'metadata' });
    const meta = (typeof chat.metadata === 'string' ? safeParse(chat.metadata) : chat.metadata) || {};
    meta.compaction = state;
    await pb.collection('chats').update(chatId, { metadata: meta });
  } catch (err) {
    // Non-fatal: if we can't persist, the next run just recomputes from scratch.
    console.warn('[compaction] persist failed:', (err as Error).message);
  }
}

function safeParse(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function bridgeAbort(signal: AbortSignal): AbortController {
  const ctrl = new AbortController();
  if (signal.aborted) ctrl.abort();
  else signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  return ctrl;
}

/**
 * Compact `history` (oldest-first, ending with the current user message) down to
 * a summary + verbatim recent tail that fits the token budget. Reuses and extends
 * the chat's stored summary so only the newly aged-out turns are summarized.
 */
export async function compactHistory(
  pb: PocketBase,
  chatId: string,
  history: Turn[],
  model: string,
  signal?: AbortSignal,
): Promise<CompactResult> {
  if (!history.length) return { recent: [], costUsd: 0, info: { compacted: false, turnsSummarized: 0, recentTurns: 0 } };

  const state = await readState(pb, chatId);
  let summary = state?.summary ?? '';
  let through = state?.throughCreated ?? '';
  let turnsSummarized = state?.turnsSummarized ?? 0;

  // Verbatim tail = turns not yet represented by the summary.
  let tail = through ? history.filter((t) => (t.created ?? '') > through) : [...history];
  // Defensive: a stored watermark ahead of everything we loaded means the state
  // is stale/inconsistent — reset and rebuild from the full loaded history.
  if (through && tail.length === 0) {
    summary = '';
    through = '';
    turnsSummarized = 0;
    tail = [...history];
  }

  const { historyTokenBudget: budget, compactMinRecentTurns: minRecent, compactMaxRecentTurns: maxRecent } = config;
  const sizeTokens = () =>
    estimateTokens(summary) + tail.reduce((n, t) => n + estimateTokens(t.text) + PER_TURN_OVERHEAD, 0);

  let changed = false;
  let summarizerFailed = false;
  let costUsd = 0;

  while (tail.length > minRecent && (sizeTokens() > budget || tail.length > maxRecent)) {
    // Pull a chunk off the oldest end, keeping at least `minRecent` turns verbatim.
    const chunk: Turn[] = [];
    let chunkTokens = 0;
    while (tail.length > minRecent && chunkTokens < CHUNK_TOKENS) {
      const t = tail.shift()!;
      chunk.push(t);
      chunkTokens += estimateTokens(t.text);
    }
    if (!chunk.length) break;

    let next: SummarizeResult;
    try {
      next = await summarizeChunk(summary, chunk, model, signal);
    } catch (err) {
      // Summarizer unavailable — stop folding. We've already removed `chunk` from
      // the tail; since `through` isn't advanced past it, the next run reloads and
      // retries it. For THIS run we hard-trim below to stay under the limit.
      console.warn('[compaction] summarize failed; will hard-trim to fit:', (err as Error).message);
      summarizerFailed = true;
      break;
    }
    summary = next.text;
    costUsd += next.costUsd;
    through = chunk[chunk.length - 1].created ?? through;
    turnsSummarized += chunk.length;
    changed = true;
  }

  // Last-resort safety: if summarization failed and we're still over budget, drop
  // the oldest remaining turns so the prompt fits. Lossy, but never overflows.
  if (summarizerFailed) {
    while (tail.length > minRecent && sizeTokens() > budget) tail.shift();
  }

  if (changed) {
    await writeState(pb, chatId, {
      summary,
      throughCreated: through,
      turnsSummarized,
      updatedAt: new Date().toISOString(),
    });
  }

  return {
    summary: summary || undefined,
    recent: tail,
    costUsd: Math.round(costUsd * 1e8) / 1e8,
    info: { compacted: changed || Boolean(summary), turnsSummarized, recentTurns: tail.length },
  };
}
