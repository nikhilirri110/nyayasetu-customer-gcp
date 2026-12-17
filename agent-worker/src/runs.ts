/**
 * Read/write helpers for the `agent_runs` PocketBase collection — the durable
 * record that lets an agent run survive the browser closing.
 *
 * Expected `agent_runs` schema (create this collection in PocketBase):
 *   id            (auto)
 *   chat_id       relation -> chats
 *   user_id       text/relation -> users
 *   case_id       text (optional)
 *   status        select: queued | running | completed | failed | cancelled
 *   input_message json    (the UIMessage / {role, content} the user sent)
 *   auth_token    text    (the user's PocketBase token, set by the producer)
 *   model         text
 *   partial_text  text    (incrementally flushed assistant output for live tail)
 *   content_json  json    (final normalized message blocks)
 *   usage         json
 *   cost          number
 *   error         text
 *   cancel_requested bool
 *   kind          text    ('' / absent / 'assistant' → the Claude agent; 'intake' / 'review' → job handlers)
 *   ref_id        text    (domain record this job targets: intakeSessions id / tableReview id)
 *   payload       json    (job input payload)
 *   progress      json    (job progress tracking)
 *   started_at    date
 *   finished_at   date
 */
import type PocketBase from 'pocketbase';

export type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface AgentRun {
  id: string;
  chat_id: string;
  user_id: string;
  case_id?: string;
  status: RunStatus;
  input_message: any;
  auth_token: string;
  model?: string;
  partial_text?: string;
  cancel_requested?: boolean;
  /** '' / absent / 'assistant' → the Claude agent; 'intake' / 'review' → job handlers. */
  kind?: 'assistant' | 'intake' | 'review' | '';
  /** Domain record this job targets (intakeSessions id / tableReview id). */
  ref_id?: string;
  payload?: Record<string, unknown>;
  progress?: Record<string, unknown>;
}

const COLLECTION = 'agent_runs';

export async function getRun(pb: PocketBase, runId: string): Promise<AgentRun> {
  return pb.collection(COLLECTION).getOne<AgentRun>(runId);
}

export async function markRunning(
  pb: PocketBase,
  runId: string,
  model: string,
  routing?: Record<string, unknown>,
): Promise<void> {
  await pb.collection(COLLECTION).update(runId, {
    status: 'running',
    model,
    // Router decision (mode/intent/effort/tier/reason) — shown in the UI as
    // "Opus 5 · high effort" and kept for cost analytics. Optional json field.
    ...(routing ? { routing } : {}),
    started_at: new Date().toISOString(),
    error: '',
  });
}

/**
 * Record the router's decision once the prompt is known (after the early
 * markRunning claim). `routing` is an optional json field on agent_runs — a
 * PocketBase schema without it simply ignores the key.
 */
export async function setRunRouting(
  pb: PocketBase,
  runId: string,
  model: string,
  routing: Record<string, unknown>,
): Promise<void> {
  try {
    await pb.collection(COLLECTION).update(runId, { model, routing });
  } catch (err) {
    console.warn(`[runs] could not persist routing for ${runId}:`, (err as Error).message);
  }
}

/**
 * Throttled patcher for live run updates (partial_text + events). Call patch()
 * freely; it coalesces and self-limits writes so we can stream smoothly without
 * hammering PocketBase.
 */
export function makeRunPatcher(pb: PocketBase, runId: string, minIntervalMs = 150) {
  let last = 0;
  let pending: Record<string, unknown> = {};
  let timer: NodeJS.Timeout | null = null;
  let writing = false;

  async function write() {
    if (writing || !Object.keys(pending).length) return;
    const data = pending;
    pending = {};
    last = Date.now();
    writing = true;
    try {
      await pb.collection(COLLECTION).update(runId, data);
    } catch (err) {
      console.warn('[runs] patch failed:', (err as any)?.status ?? '', (err as Error).message);
    } finally {
      writing = false;
    }
  }

  return {
    patch(obj: Record<string, unknown>) {
      Object.assign(pending, obj);
      const since = Date.now() - last;
      if (since >= minIntervalMs && !writing) {
        void write();
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          void write();
        }, Math.max(0, minIntervalMs - since));
      }
    },
    async final() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await write();
    },
  };
}

export async function isCancelled(pb: PocketBase, runId: string): Promise<boolean> {
  try {
    const run = await pb.collection(COLLECTION).getOne<AgentRun>(runId, { fields: 'cancel_requested,status' });
    return run.cancel_requested === true || run.status === 'cancelled';
  } catch {
    return false;
  }
}

export async function completeRun(
  pb: PocketBase,
  runId: string,
  data: { contentJson: any; finalText: string; usage?: any; cost?: number },
): Promise<void> {
  await pb.collection(COLLECTION).update(runId, {
    status: 'completed',
    content_json: data.contentJson,
    partial_text: data.finalText,
    usage: data.usage ?? null,
    cost: data.cost ?? 0,
    finished_at: new Date().toISOString(),
  });
}

export async function failRun(pb: PocketBase, runId: string, error: string): Promise<void> {
  await pb.collection(COLLECTION).update(runId, {
    status: 'failed',
    error: error.slice(0, 2000),
    finished_at: new Date().toISOString(),
  });
}

export async function cancelRun(pb: PocketBase, runId: string): Promise<void> {
  await pb.collection(COLLECTION).update(runId, {
    status: 'cancelled',
    finished_at: new Date().toISOString(),
  });
}
