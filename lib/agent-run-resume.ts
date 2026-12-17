'use client';

/**
 * Client-side resume for an in-flight background run.
 *
 * After a refresh, the worker keeps generating (the server never cancels on
 * disconnect). This subscribes to the run's PocketBase record over realtime and
 * maps its live `partial_text` + `events` into AI SDK UIMessage parts (reasoning,
 * tool, text) so the assistant keeps streaming exactly where it left off — no
 * dependency on the AI SDK's resume machinery.
 */
import { pb } from './pocketbase';
import { safeRunErrorMessage } from './agent-run-errors';

export interface ActiveRun {
  id: string;
  chat_id?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  partial_text?: string;
  error?: string;
  events?: any[];
  content_json?: { parts?: Array<{ type: string; text?: string }> };
  updated?: string;
  finished_at?: string;
}

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
export const isRunTerminal = (s: string) => TERMINAL.has(s);

/** The latest in-flight run for a chat (for cancellation), or null. */
export async function findActiveRun(chatId: string): Promise<ActiveRun | null> {
  try {
    const res = await pb.collection('agent_runs').getList<ActiveRun>(1, 1, {
      filter: `chat_id = "${chatId}" && (status = "queued" || status = "running")`,
      sort: '-created',
    });
    return res.items[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * The latest run for a chat regardless of status (for resume). Use when the
 * loaded history ends with a user message: the run may still be streaming OR
 * have just completed in the refresh window (its answer not yet in history).
 */
export async function findLatestRun(chatId: string): Promise<ActiveRun | null> {
  try {
    const res = await pb.collection('agent_runs').getList<ActiveRun>(1, 1, {
      filter: `chat_id = "${chatId}"`,
      sort: '-created',
    });
    return res.items[0] ?? null;
  } catch {
    return null;
  }
}

/** Build AI SDK UIMessage parts (reasoning + tool + text) from a run record. */
export function runToAssistantParts(run: ActiveRun): any[] {
  const parts: any[] = [];
  const started = new Map<string, any>();
  for (const ev of run.events ?? []) {
    if (ev?.kind === 'reasoning' && ev.text) {
      parts.push({ type: 'reasoning', text: ev.text });
    } else if (ev?.kind === 'tool_start') {
      const part = {
        type: `tool-${ev.name}`,
        toolName: ev.name,
        toolCallId: ev.id,
        state: 'input-available',
        input: ev.input ?? {},
      };
      started.set(ev.id, part);
      parts.push(part);
    } else if (ev?.kind === 'tool_end') {
      const p = started.get(ev.id);
      if (p) {
        p.state = 'output-available';
        p.output = ev.output;
      }
    }
  }
  if (run.status === 'failed') {
    parts.push({
      type: 'text',
      text: safeRunErrorMessage({
        runId: run.id,
        chatId: run.chat_id,
        occurredAt: run.finished_at || run.updated,
      }),
    });
    return parts;
  }

  const finalText = run.content_json?.parts
    ?.filter((p) => p.type === 'text' && p.text)
    .map((p) => p.text)
    .join('');
  const text = finalText || run.partial_text || '';
  if (text) parts.push({ type: 'text', text });
  return parts;
}

export interface ResumeHandle {
  stop: () => void;
}

/**
 * Subscribe to an active run and call `onUpdate` with the assistant message parts
 * as it streams; calls `onDone` when it reaches a terminal status.
 */
export async function resumeRun(
  run: ActiveRun,
  onUpdate: (runId: string, parts: any[]) => void,
  onDone: (runId: string, status: string) => void,
): Promise<ResumeHandle> {
  onUpdate(run.id, runToAssistantParts(run));

  const unsub = await pb.collection('agent_runs').subscribe<ActiveRun>(run.id, (e) => {
    onUpdate(e.record.id, runToAssistantParts(e.record));
    if (isRunTerminal(e.record.status)) {
      onDone(e.record.id, e.record.status);
    }
  });

  // Safety: if it's already terminal by the time we subscribed.
  if (isRunTerminal(run.status)) onDone(run.id, run.status);

  return {
    stop: () => {
      void unsub();
    },
  };
}

/** Request cancellation of the active run for a chat (the Stop button). */
export async function cancelActiveRun(chatId: string): Promise<void> {
  const run = await findActiveRun(chatId);
  if (run) {
    await pb.collection('agent_runs').update(run.id, { cancel_requested: true }).catch(() => {});
  }
}
