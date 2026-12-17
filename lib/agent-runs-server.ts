/**
 * Server helpers for durable background runs. The assistant route creates a run
 * and hands it to the worker (Cloud Run), then streams the run back to the
 * client. The browser can disconnect — the worker finishes and persists anyway.
 */
import type PocketBase from 'pocketbase';
import { createUIMessageStream } from 'ai';
import { enforceQuota } from '@/lib/usage-limits';
import { safeRunErrorMessage } from '@/lib/agent-run-errors';
import { assertCapabilityEnabled } from '@/lib/capabilities/capabilities-server';
import { enforceOrgBudget, orgRunFields, resolveOrgContext } from '@/lib/org/org-server';

const GCP_PROJECT = process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '';
const TASKS_LOCATION = process.env.TASKS_LOCATION || 'us-central1';
const TASKS_QUEUE = process.env.TASKS_QUEUE || '';
const WORKER_URL = process.env.AGENT_WORKER_URL || '';
const INVOKER_SA = process.env.TASKS_INVOKER_SA || '';
const DEFAULT_MODEL = process.env.ORCHESTRATOR_MODEL || 'claude-sonnet-5';

// v2 is Claude-only. This PocketBase is SHARED with v1 (which supported other
// models, e.g. glm-5.2:cloud — those historical runs live in the same agent_runs
// collection). Guard the model so v2 can never persist a non-Claude run: a
// non-Claude (or misconfigured) value is normalized to a Claude model.
const CLAUDE_FALLBACK = 'claude-sonnet-5';
function claudeOnly(model: string | undefined): string {
  if (model && /^claude/i.test(model)) return model;
  return /^claude/i.test(DEFAULT_MODEL) ? DEFAULT_MODEL : CLAUDE_FALLBACK;
}

export const ASSISTANT_MODES = ['quick', 'standard', 'deep'] as const;
export type AssistantMode = (typeof ASSISTANT_MODES)[number];

/** 'quick' | 'standard' | 'deep', or undefined for anything else (worker default = standard). */
export function normalizeAssistantMode(v: unknown): AssistantMode | undefined {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return (ASSISTANT_MODES as readonly string[]).includes(s) ? (s as AssistantMode) : undefined;
}

export interface CreateRunArgs {
  pb: PocketBase;
  chatId: string;
  userId: string;
  caseId?: string;
  message: unknown; // the latest UIMessage (or {role, content})
  token: string;
  model?: string;
  /** Case vault docs the user attached by reference — the worker tells the agent to read them. */
  attachedDocs?: { id: string; name: string }[];
  /** When set, this run executes an already-approved plan (carried to the worker). */
  approvedPlan?: { title: string; summary: string; todos: { title: string; detail?: string }[] };
  /** Id of the planning run whose plan was approved (audit/dedup; optional). */
  planRunId?: string;
  /** Exact server-side connector action approved by the user for this run. */
  approvedConnectorActionId?: string;
  /** When true, the user toggled "Plan first" — the worker proposes a plan, doesn't execute. */
  planFirst?: boolean;
  /**
   * v3 assistant mode for THIS turn: 'quick' | 'standard' | 'deep'. Overrides
   * the chat's stored `assistant_mode`; the worker's router turns mode × task
   * intent into a model + reasoning effort (see agent-worker/src/router.ts).
   */
  mode?: string;
  /** Explicit Claude model override (advanced; normally the router decides). */
  modelOverride?: string;
  /** The editable doc the user has open (unified-docs §4) — the worker injects
   *  its live text and the revised-doc handshake into the prompt. */
  docContext?: { docId: string };
}

export async function createRun(args: CreateRunArgs): Promise<string> {
  // Hard spending limit: block at run start (covers web + mobile, both of which
  // funnel through here) so an over-cap user never persists a run nor reaches the
  // worker. Throws QuotaExceededError → the routes map it to HTTP 402.
  await enforceQuota(args.pb, args.userId);
  // v4: the firm's pooled budget, layered under the per-user cap. Both apply —
  // a member inside their own cap is still blocked once the firm's month is
  // spent. No org, or a budget of 0, is a no-op.
  const orgCtx = await resolveOrgContext(args.userId);
  await enforceOrgBudget(orgCtx);
  const tenancy = await orgRunFields(args.userId, args.caseId);

  // Carry side-channel data inside input_message (already a json field) so the
  // worker can act on it — no schema change. `_attachedDocs` tells the agent which
  // vault files to read; `_executePlan` makes this run EXECUTE an approved plan
  // (set when the user clicked "Approve Plan") instead of planning again.
  const base = args.message && typeof args.message === 'object' ? { ...(args.message as any) } : args.message;
  const mode = normalizeAssistantMode(args.mode);
  const modelOverride = args.modelOverride && /^claude/i.test(args.modelOverride) ? args.modelOverride : undefined;
  const inputMessage =
    args.attachedDocs?.length ||
    args.approvedPlan ||
    args.approvedConnectorActionId ||
    args.planFirst ||
    args.docContext ||
    mode ||
    modelOverride
      ? {
          ...(base && typeof base === 'object' ? base : {}),
          ...(args.attachedDocs?.length ? { _attachedDocs: args.attachedDocs } : {}),
          ...(args.approvedPlan ? { _executePlan: args.approvedPlan, _planRunId: args.planRunId } : {}),
          ...(args.approvedConnectorActionId
            ? { _approvedConnectorActionId: args.approvedConnectorActionId }
            : {}),
          ...(args.planFirst ? { _planFirst: true } : {}),
          ...(args.docContext ? { _docContext: args.docContext } : {}),
          ...(mode ? { _mode: mode } : {}),
          ...(modelOverride ? { _model: modelOverride } : {}),
        }
      : args.message;

  const run = await args.pb.collection('agent_runs').create({
    chat_id: args.chatId,
    user_id: args.userId,
    ...(args.caseId ? { case_id: args.caseId } : {}),
    ...tenancy,
    status: 'queued',
    input_message: inputMessage,
    auth_token: args.token,
    model: claudeOnly(args.model),
  });
  return run.id;
}

export async function enqueueRun(runId: string, authToken: string): Promise<'queued' | 'dev-direct'> {
  const payload = { runId, authToken };

  if (TASKS_QUEUE && WORKER_URL && GCP_PROJECT) {
    const { CloudTasksClient } = await import('@google-cloud/tasks');
    const client = new CloudTasksClient();
    const parent = client.queuePath(GCP_PROJECT, TASKS_LOCATION, TASKS_QUEUE);
    await client.createTask({
      parent,
      task: {
        httpRequest: {
          httpMethod: 'POST',
          url: `${WORKER_URL}/tasks/run`,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify(payload)).toString('base64'),
          ...(INVOKER_SA ? { oidcToken: { serviceAccountEmail: INVOKER_SA, audience: WORKER_URL } } : {}),
        },
      },
    });
    return 'queued';
  }

  if (WORKER_URL) {
    void fetch(`${WORKER_URL}/tasks/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch((e) => console.warn('[run] dev enqueue failed:', e?.message));
    return 'dev-direct';
  }

  throw new Error('No task target configured (set TASKS_QUEUE + WORKER_URL, or AGENT_WORKER_URL for dev).');
}

export type JobKind = 'intake' | 'review' | 'doc_check' | 'doc_edit' | 'index';

export interface CreateJobRunArgs {
  pb: PocketBase;
  userId: string;
  kind: JobKind;
  /** The domain record the job targets (intakeSessions id / tableReview id). */
  refId: string;
  caseId?: string;
  payload: Record<string, unknown>;
  token: string;
}

/**
 * Durable background job run (intake processing / review extraction). Same
 * lifecycle as assistant runs — created queued, executed by the worker via
 * Cloud Tasks — but carries kind + payload instead of a chat message.
 */
// Maps a background-job kind to the Settings > Capabilities id that gates it.
// 'doc_check' has no matching capability (predates the capabilities system) and
// stays ungated.
const JOB_KIND_CAPABILITY: Partial<Record<JobKind, 'tabular_review' | 'intake' | 'editor' | 'semantic_search'>> = {
  review: 'tabular_review',
  intake: 'intake',
  doc_edit: 'editor',
  index: 'semantic_search',
};

export async function createJobRun(args: CreateJobRunArgs): Promise<string> {
  const capability = JOB_KIND_CAPABILITY[args.kind];
  if (capability) await assertCapabilityEnabled(args.pb, capability);
  await enforceQuota(args.pb, args.userId);
  await enforceOrgBudget(await resolveOrgContext(args.userId));
  const tenancy = await orgRunFields(args.userId, args.caseId);
  const run = await args.pb.collection('agent_runs').create({
    user_id: args.userId,
    ...(args.caseId ? { case_id: args.caseId } : {}),
    ...tenancy,
    kind: args.kind,
    ref_id: args.refId,
    payload: args.payload,
    status: 'queued',
    auth_token: args.token,
  });
  return run.id;
}

/**
 * The non-terminal job run for a domain record, if any. Reaps stale runs for
 * that record first (same TTL as chat runs) so a dead worker can't leave a
 * phantom "already running" forever.
 */
export async function findActiveJobRun(
  pb: PocketBase,
  kind: JobKind,
  refId: string,
): Promise<{ id: string; status: string } | null> {
  const activeFilter = `kind = "${kind}" && ref_id = "${refId}" && (status = "queued" || status = "running")`;
  try {
    const candidates = await pb.collection('agent_runs').getFullList({ filter: activeFilter, fields: 'id,status,updated' });
    const now = Date.now();
    for (const r of candidates as any[]) {
      const updatedAt = Date.parse(String(r.updated).replace(' ', 'T'));
      if (Number.isFinite(updatedAt) && now - updatedAt > RUN_STALE_MS) {
        await pb
          .collection('agent_runs')
          .update(r.id, {
            status: 'failed',
            error: 'The background worker stopped responding. Please retry.',
            finished_at: new Date().toISOString(),
          })
          .catch(() => {});
      } else {
        return { id: r.id, status: r.status };
      }
    }
  } catch {
    /* lookup is best-effort */
  }
  return null;
}

/** Content-carrying parts (text/file/image) of a UIMessage, provider-meta stripped. */
function extractParts(message: any): any[] {
  if (typeof message === 'string') return [{ type: 'text', text: message }];
  const parts = message?.parts;
  if (Array.isArray(parts)) {
    const safe = parts
      .filter((p: any) => p && (p.type === 'text' || p.type === 'file' || p.type === 'image'))
      .map(({ providerMetadata, id, ...rest }: any) => rest);
    if (safe.length) return safe;
  }
  if (typeof message?.content === 'string') return [{ type: 'text', text: message.content }];
  return [{ type: 'text', text: '' }];
}

/**
 * Editing an old message branches the conversation: the edited message replaces
 * the original, and everything after it is discarded (Claude-web / ChatGPT style).
 * The worker rebuilds context purely from `chat_messages`, so we must delete the
 * stale rows here — otherwise the agent would still see the original message and
 * its now-orphaned answers (wrong context) plus the edit appended as a new turn
 * (wasted tokens). Truncating also keeps the prompt-cache tail valid: only the
 * abandoned branch is invalidated, which is correct since we're abandoning it.
 *
 * Cutoff resolution: `messageId` (the edited message's id) matches a row id only
 * when the message was loaded from the DB on reload; for current-session messages
 * the AI-SDK id differs, so we fall back to `priorCount` — the number of messages
 * the client kept before the edited one, which maps 1:1 to chronological rows.
 */
export async function truncateHistoryForEdit(
  pb: PocketBase,
  chatId: string,
  edit: { messageId?: string; priorCount?: number },
): Promise<void> {
  try {
    // Oldest-first so positions line up with the client's message array.
    const list = await pb.collection('chat_messages').getFullList({
      filter: pb.filter('chat_id = {:chatId}', { chatId }),
      sort: 'created',
    });

    let cutoff = -1;
    if (edit.messageId) {
      cutoff = list.findIndex((r: any) => r.id === edit.messageId);
    }
    if (cutoff < 0 && typeof edit.priorCount === 'number') {
      cutoff = Math.max(0, Math.min(edit.priorCount, list.length));
    }
    if (cutoff < 0) return; // couldn't locate the edit point — leave history intact

    const toDelete = list.slice(cutoff);
    if (!toDelete.length) return;

    // If any deleted turn was already folded into the compaction summary (its
    // `created` is at or before the summary watermark), that summary now describes
    // the abandoned branch — invalidate it so the worker recomputes from the
    // surviving history on the next run. The watermark is a PocketBase `created`
    // string; compare as strings, matching the worker's own comparison.
    const oldestDeletedCreated = (toDelete[0] as any).created as string;
    await invalidateCompactionIfStale(pb, chatId, oldestDeletedCreated);

    for (const r of toDelete) {
      await pb.collection('chat_messages').delete(r.id);
    }

    // If the edit replaced the FIRST message, the auto-generated title (derived
    // from that message) is now stale. Clear it so maybeSetTitle regenerates from
    // the edited message later in this same request. Without this, a chat keeps
    // its original title forever even after its first turn is rewritten — the
    // cause of titles that no longer match the conversation.
    if (cutoff === 0) {
      try {
        const chat: any = await pb.collection('chats').getOne(chatId, { fields: 'metadata' });
        const meta = (typeof chat.metadata === 'string' ? JSON.parse(chat.metadata) : chat.metadata) || {};
        if (meta.title) {
          delete meta.title;
          await pb.collection('chats').update(chatId, { metadata: meta });
        }
      } catch {
        /* non-fatal: title just stays as-is */
      }
    }
  } catch (e: any) {
    console.warn('[edit] truncateHistoryForEdit failed:', e?.message);
    // Non-fatal: a failed truncate falls back to today's behavior (stale tail kept).
  }
}

/**
 * Clear `chats.metadata.compaction` when the edit branch point falls at or before
 * the summary watermark (`throughCreated`), since the summary then covers turns
 * we're deleting. A cleared state makes the worker rebuild the summary from the
 * surviving verbatim history; an edit entirely within the un-summarized recent
 * tail leaves the summary untouched.
 */
async function invalidateCompactionIfStale(
  pb: PocketBase,
  chatId: string,
  oldestDeletedCreated: string,
): Promise<void> {
  try {
    const chat: any = await pb.collection('chats').getOne(chatId, { fields: 'metadata' });
    const meta =
      (typeof chat.metadata === 'string' ? JSON.parse(chat.metadata) : chat.metadata) || {};
    const through: string | undefined = meta?.compaction?.throughCreated;
    if (!through) return; // nothing compacted yet
    if (through < oldestDeletedCreated) return; // summary is entirely before the cut — still valid
    delete meta.compaction;
    await pb.collection('chats').update(chatId, { metadata: meta });
  } catch (e: any) {
    console.warn('[edit] compaction invalidation failed:', e?.message);
    /* non-fatal */
  }
}

/** Persist the user message immediately so it shows on reload / mid-run refresh. */
export async function persistUserMessage(pb: PocketBase, chatId: string, message: unknown): Promise<string> {
  const parts = extractParts(message);
  const text = parts.filter((p: any) => p.type === 'text').map((p: any) => p.text).join('');
  await pb.collection('chat_messages').create({
    chat_id: chatId,
    role: 'user',
    content: text,
    content_json: { parts },
  });
  return text;
}

/** Give the chat a real title from the first user message (Claude-web style). */
export async function maybeSetTitle(pb: PocketBase, chatId: string, text: string): Promise<void> {
  if (!text) return;
  try {
    const chat: any = await pb.collection('chats').getOne(chatId);
    const meta = (typeof chat.metadata === 'string' ? JSON.parse(chat.metadata) : chat.metadata) || {};
    // Treat placeholder titles as "unset" so the first real message names the
    // chat. Mobile creates chats with a 'New Chat' placeholder; web leaves the
    // title undefined. Both must fall through to be retitled here.
    const PLACEHOLDER_TITLES = new Set(['Background task', 'New Chat']);
    if (meta.title && !PLACEHOLDER_TITLES.has(meta.title)) return;
    meta.title = text.length > 60 ? `${text.slice(0, 60).trim()}…` : text;
    await pb.collection('chats').update(chatId, { metadata: meta });
  } catch {
    /* non-fatal */
  }
}

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

export function finalTextOf(run: any): string {
  const parts = run?.content_json?.parts;
  if (Array.isArray(parts)) {
    const t = parts.filter((p: any) => p?.type === 'text' && p.text).map((p: any) => p.text).join('');
    if (t) return t;
  }
  return run?.partial_text || '';
}

export function isTerminal(status: string): boolean {
  return TERMINAL.has(status);
}

// A run whose worker instance dies (OOM, eviction, a deploy, or Cloud Tasks
// redelivering past the dispatch deadline) never reaches a terminal status: the
// only watchdog is the in-process timer inside the worker (server.ts), which
// dies with the instance. Such a run sits in 'queued'/'running' forever, and on
// reload the client re-attaches to it and spins indefinitely (the chats showed
// runs orphaned for days). This reaper guarantees every run reaches a terminal
// state even when the worker vanishes, by failing any run whose `updated` stamp
// hasn't advanced within RUN_STALE_MS.
//
// The deadline sits safely ABOVE the worker's own watchdog (MAX_RUN_MS 20m +
// ABORT_GRACE_MS 30s) so a run the worker is still actively tracking is never
// reaped out from under it — the reaper only fires once the worker provably
// can't (because it's gone). A live run advances `updated` on every streamed
// event/partial; the gap only grows unbounded once the instance is dead.
// (A worker-side heartbeat that touches `updated` during long single tool calls
// would let this deadline drop to a couple of minutes for snappier recovery.)
const RUN_STALE_MS = Number(process.env.RUN_STALE_MS ?? 25 * 60_000);

const REAP_ERROR =
  'The background worker stopped responding before this run finished, so it was ' +
  'marked failed automatically. Please retry.';

/** PocketBase date-filter literal (`YYYY-MM-DD HH:MM:SS.sssZ`) for `ms` ago. */
function pbDateAgo(ms: number): string {
  return new Date(Date.now() - ms).toISOString().replace('T', ' ');
}

/**
 * Fail runs orphaned in a non-terminal state (their worker died before they
 * reached 'completed'/'failed'/'cancelled'). Scoped to one chat when `chatId`
 * is given — the lazy reap used on the read/stream paths below — or global
 * (no chatId) for a scheduled sweep, once a superuser-authed PB is wired up so
 * it can reach every user's runs. Best-effort and idempotent: returns how many
 * runs it reaped. Never throws (a reaper failure must not break the read path
 * that called it).
 */
export async function reapStaleRuns(
  pb: PocketBase,
  opts: { chatId?: string; olderThanMs?: number } = {},
): Promise<number> {
  const cutoff = pbDateAgo(opts.olderThanMs ?? RUN_STALE_MS);
  const scope = opts.chatId ? `chat_id = "${opts.chatId}" && ` : '';
  let reaped = 0;
  try {
    const stale = await pb.collection('agent_runs').getFullList({
      filter: `${scope}(status = "queued" || status = "running") && updated < "${cutoff}"`,
      sort: 'updated',
    });
    for (const run of stale) {
      try {
        await pb.collection('agent_runs').update(run.id, {
          status: 'failed',
          error: REAP_ERROR,
          finished_at: new Date().toISOString(),
        });
        reaped++;
      } catch (e: any) {
        console.warn(`[reap] could not fail orphaned run ${run.id}:`, e?.message);
      }
    }
    if (reaped) {
      console.warn(`[reap] failed ${reaped} stale run(s)${opts.chatId ? ` in chat ${opts.chatId}` : ' (global sweep)'}`);
    }
  } catch (e: any) {
    console.warn('[reap] sweep failed:', e?.message);
  }
  return reaped;
}

/** Latest in-flight run id for a chat (for resume), or null. */
export async function findActiveRunId(pb: PocketBase, chatId: string): Promise<string | null> {
  try {
    // Clear any run orphaned by a dead worker FIRST, so we never hand the client
    // back a run that will never finish — the cause of the infinite spinner.
    await reapStaleRuns(pb, { chatId });
    const res = await pb.collection('agent_runs').getList(1, 1, {
      filter: `chat_id = "${chatId}" && (status = "queued" || status = "running")`,
      sort: '-created',
    });
    return res.items[0]?.id ?? null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Build a UI-message stream that tails a run: replays progress events
 * (reasoning + tool steps) then the streamed answer text, until terminal.
 * Shared by the send path (POST) and the resume path (GET .../stream).
 */
export function buildRunStream(pb: PocketBase, runId: string, signal: AbortSignal | undefined) {
  return createUIMessageStream({
    execute: async ({ writer }) => {
      const textId = `text-${runId}`;
      let textOpen = false;
      let sentText = 0;
      let eventCursor = 0;
      let reasoningSeq = 0;
      const openTools = new Set<string>();

      const flushEvents = (events: any[]) => {
        for (; eventCursor < events.length; eventCursor++) {
          const ev = events[eventCursor];
          if (ev?.kind === 'tool_start') {
            writer.write({ type: 'tool-input-start', toolCallId: ev.id, toolName: ev.name });
            writer.write({ type: 'tool-input-available', toolCallId: ev.id, toolName: ev.name, input: ev.input ?? {} });
            openTools.add(ev.id);
          } else if (ev?.kind === 'tool_end') {
            writer.write({ type: 'tool-output-available', toolCallId: ev.id, output: ev.output ?? 'Completed' });
            openTools.delete(ev.id);
          } else if (ev?.kind === 'reasoning' && ev.text) {
            const rid = `reason-${runId}-${reasoningSeq++}`;
            writer.write({ type: 'reasoning-start', id: rid });
            writer.write({ type: 'reasoning-delta', id: rid, delta: ev.text });
            writer.write({ type: 'reasoning-end', id: rid });
          }
        }
      };

      for (;;) {
        // Client detached (refresh / closed tab / navigated away). Do NOT cancel —
        // the run keeps generating server-side and the client resumes via realtime.
        if (signal?.aborted) break;

        let run: any;
        try {
          run = await pb.collection('agent_runs').getOne(runId);
        } catch {
          await sleep(400);
          continue;
        }

        // Self-heal an open tail: if the worker died mid-run (instance OOM /
        // eviction / deploy), this run will never go terminal and the loop would
        // poll forever. Once it hasn't advanced within RUN_STALE_MS, reap it and
        // re-read so the terminal block below ends the stream with a clear error.
        if (!isTerminal(run.status) && Date.now() - new Date(run.updated).getTime() > RUN_STALE_MS) {
          await reapStaleRuns(pb, { chatId: run.chat_id });
          try {
            run = await pb.collection('agent_runs').getOne(runId);
          } catch {
            /* keep the pre-reap snapshot; next iteration retries */
          }
        }

        flushEvents(Array.isArray(run.events) ? run.events : []);

        const text = isTerminal(run.status) ? finalTextOf(run) : run.partial_text || '';
        if (run.status !== 'failed' && text.length > sentText) {
          if (!textOpen) {
            writer.write({ type: 'text-start', id: textId });
            textOpen = true;
          }
          writer.write({ type: 'text-delta', id: textId, delta: text.slice(sentText) });
          sentText = text.length;
        }

        if (isTerminal(run.status)) {
          for (const id of openTools) {
            writer.write({ type: 'tool-output-available', toolCallId: id, output: 'Completed' });
          }
          openTools.clear();
          if (run.status === 'failed') {
            const safeText = safeRunErrorMessage({
              runId,
              chatId: run.chat_id,
              occurredAt: run.finished_at || run.updated,
            });
            if (!textOpen) {
              writer.write({ type: 'text-start', id: textId });
              textOpen = true;
            }
            writer.write({ type: 'text-delta', id: textId, delta: sentText > 0 ? `\n\n${safeText}` : safeText });
          }
          if (textOpen) writer.write({ type: 'text-end', id: textId });
          // v3: attach usage + the router's decision to the live message so the
          // "Opus 5 · high effort" badge (and the context meter) show without a
          // reload. History loads get the same shape from chat_messages.usage.
          if (run.usage || run.routing) {
            writer.write({
              type: 'message-metadata',
              messageMetadata: {
                usage: {
                  ...(run.usage && typeof run.usage === 'object' ? run.usage : {}),
                  model: run.model,
                  cost: run.cost ?? 0,
                  ...(run.routing ? { routing: run.routing } : {}),
                },
              },
            } as any);
          }
          break;
        }
        await sleep(250);
      }
    },
    onError: (e) => (e instanceof Error ? e.message : String(e)),
  });
}
