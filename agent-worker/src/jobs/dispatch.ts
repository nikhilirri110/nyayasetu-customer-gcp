/**
 * Generic lifecycle for background jobs — the non-assistant counterpart of the
 * assistant path in server.ts. Shares its semantics exactly: quota re-check
 * before markRunning, 3s cancel polling, wall-clock deadline via abort, cost
 * billed even for cancelled/failed runs, HTTP 200 on permanent outcomes so
 * Cloud Tasks doesn't retry, 500 on transient errors so it does.
 */
import type { Response } from 'express';
import type PocketBase from 'pocketbase';
import { config } from '../config.js';
import {
  type AgentRun,
  markRunning,
  makeRunPatcher,
  isCancelled,
  completeRun,
  failRun,
  cancelRun,
} from '../runs.js';
import { refreshLimitsFromGlobal, isOverCap } from '../limits.js';
import { billRunCost } from '../billing.js';
import { notifyJobComplete, pushPreview } from '../notify.js';
import { runIntakeJob, type JobContext, type JobResult } from './intake.js';
import { runReviewJob } from './review.js';
import { runDocCheckJob } from './doc-check.js';
import { runDocEditJob } from './doc-edit.js';
import { runIndexVaultJob } from './index-vault.js';

const HANDLERS: Record<string, (ctx: JobContext) => Promise<JobResult>> = {
  intake: runIntakeJob,
  review: runReviewJob,
  doc_check: runDocCheckJob,
  doc_edit: runDocEditJob,
  index: runIndexVaultJob,
};

/** The model a kind actually runs on — recorded on the run row for accurate
 * cost/model reporting (doc jobs use the Claude tiers, not the OpenAI job model). */
function modelForKind(kind: string): string {
  if (kind === 'doc_check') return config.subagentModel;
  if (kind === 'doc_edit') return config.orchestratorModel;
  // Indexing never calls a chat model — it calls the embeddings endpoint, and
  // reports its own cost through addCost. Naming the chat model here would put a
  // model on the run row that was never invoked.
  if (kind === 'index') return 'text-embedding-3-small';
  return config.jobAiModel;
}

/** Failure-notification copy + destination per kind (doc jobs shouldn't claim
 * "Review extraction failed" and link to /review). */
function failureNotice(kind: string, run: AgentRun): { title: string; link: string } {
  const caseId = run.case_id || '';
  if (kind === 'intake') {
    return { title: 'Intake processing failed', link: `/dashboard/${caseId}/intake` };
  }
  if (kind === 'index') {
    return { title: 'Vault indexing failed', link: caseId ? `/dashboard/${caseId}/vault` : '/dashboard' };
  }
  if (kind === 'doc_check' || kind === 'doc_edit') {
    return {
      title: kind === 'doc_edit' ? 'Document revision failed' : 'Document check failed',
      link: caseId && run.ref_id ? `/dashboard/${caseId}/docs/${run.ref_id}` : caseId ? `/dashboard/${caseId}/vault` : '/dashboard',
    };
  }
  return { title: 'Review extraction failed', link: caseId ? `/dashboard/${caseId}/review` : '/dashboard' };
}

/** A job failure that retrying can never fix — dispatch fails the run and returns 200 so Cloud Tasks doesn't redeliver. */
export class PermanentJobError extends Error {}

export async function runJob(args: {
  kind: string;
  run: AgentRun;
  runId: string;
  adminPb: PocketBase | null;
  userPb: PocketBase;
  writePb: PocketBase;
  res: Response;
}): Promise<Response> {
  const { kind, run, runId, adminPb, userPb, writePb, res } = args;
  const handler = HANDLERS[kind];
  if (!handler) {
    await failRun(writePb, runId, `unknown run kind "${kind}"`);
    return res.status(200).json({ ok: false, skipped: 'unknown_kind' }); // permanent — don't retry
  }

  // Admin/write client bookkeeping (run-row updates, quota check, cancel poll,
  // billing) only — same split as the assistant path in server.ts. Domain reads
  // and writes (intakeSessions/tableReview/cases/documents) go through userPb so
  // PocketBase collection rules stay the authorization boundary: a run whose
  // payload was tampered with between Cloud Tasks retries 404s under the
  // attacker's own token instead of succeeding via admin privileges.
  const readPb = adminPb ?? userPb;
  const abort = new AbortController();
  let deadlineFired = false;
  let cancelRequested = false;
  const cancelPoll = setInterval(async () => {
    if (await isCancelled(readPb, runId)) {
      cancelRequested = true;
      abort.abort();
    }
  }, 3000);
  const deadline = setTimeout(() => {
    deadlineFired = true;
    abort.abort();
  }, config.jobMaxMs);
  if (typeof deadline.unref === 'function') deadline.unref();

  const patcher = makeRunPatcher(writePb, runId);
  let totalCost = 0;
  const ctx: JobContext = {
    run,
    runId,
    pb: userPb,
    signal: abort.signal,
    progress: (p) => patcher.patch({ progress: p }),
    addCost: (usd) => {
      if (usd > 0) totalCost += usd;
    },
  };

  // Best-effort: flip a deadline-exceeded intake session out of 'processing' so
  // it doesn't sit stuck forever with no retry affordance.
  const markIntakeSessionErrored = async () => {
    if (kind === 'intake' && (run.payload as any)?.sessionId) {
      await userPb
        .collection('intakeSessions')
        .update(String((run.payload as any).sessionId), { status: 'error' })
        .catch(() => {});
    }
  };

  try {
    // Defense-in-depth spending cap, same as the assistant path.
    await refreshLimitsFromGlobal(readPb);
    try {
      if (await isOverCap(readPb, run.user_id)) {
        await failRun(writePb, runId, 'Monthly spending limit reached.');
        return res.status(200).json({ ok: true, skipped: 'quota_exceeded' });
      }
    } catch (err) {
      console.warn(`[job ${runId}] quota check failed (allowing run):`, (err as Error).message);
    }

    await markRunning(writePb, runId, modelForKind(kind));

    const result = await handler(ctx);
    await patcher.final();
    await billRunCost(readPb, run.user_id, totalCost, runId);

    if (abort.signal.aborted) {
      if (deadlineFired && !cancelRequested) {
        // A wall-clock deadline is not a user cancel — landing an intake session
        // in 'cancelled' would strand it 'processing' forever with no retry.
        await failRun(writePb, runId, 'Job exceeded the time limit — retry to continue.');
        await markIntakeSessionErrored();
        console.log(`[job ${runId}] deadline exceeded — billed $${totalCost.toFixed(6)} for partial usage`);
        return res.status(200).json({ ok: true, failed: true, timedOut: true });
      }
      await cancelRun(writePb, runId);
      console.log(`[job ${runId}] cancelled — billed $${totalCost.toFixed(6)} for partial usage`);
      return res.status(200).json({ ok: true, cancelled: true });
    }

    await completeRun(writePb, runId, { contentJson: result.contentJson ?? null, finalText: '', usage: null, cost: totalCost });
    if (!result.silent) {
      await notifyJobComplete(readPb, {
        userId: run.user_id,
        runId,
        title: result.title,
        body: pushPreview(result.body) || result.title,
        link: result.link,
        success: true,
      }).catch(() => {});
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    await patcher.final().catch(() => {});
    await billRunCost(readPb, run.user_id, totalCost, runId).catch(() => {});
    if (abort.signal.aborted) {
      if (deadlineFired && !cancelRequested) {
        await failRun(writePb, runId, 'Job exceeded the time limit — retry to continue.').catch(() => {});
        await markIntakeSessionErrored();
        console.log(`[job ${runId}] deadline exceeded — billed $${totalCost.toFixed(6)} for partial usage`);
        return res.status(200).json({ ok: true, failed: true, timedOut: true });
      }
      // Cancellation surfaced as a throw from the handler.
      await cancelRun(writePb, runId).catch(() => {});
      return res.status(200).json({ ok: true, cancelled: true });
    }
    if (err instanceof PermanentJobError || (err as any)?.status === 404) {
      console.error(`[job ${runId}] permanent failure:`, msg);
      await failRun(writePb, runId, msg).catch(() => {});
      await notifyJobComplete(readPb, {
        userId: run.user_id,
        runId,
        ...failureNotice(kind, run),
        body: 'Something went wrong. Open the page to retry.',
        success: false,
      }).catch(() => {});
      return res.status(200).json({ ok: false, failed: true, permanent: true });
    }
    console.error(`[job ${runId}] failed:`, msg);
    await failRun(writePb, runId, msg).catch(() => {});
    await notifyJobComplete(readPb, {
      userId: run.user_id,
      runId,
      ...failureNotice(kind, run),
      body: 'Something went wrong. Open the page to retry.',
      success: false,
    }).catch(() => {});
    // 500 lets Cloud Tasks retry transient failures (same as assistant runs).
    return res.status(500).json({ error: msg });
  } finally {
    clearInterval(cancelPoll);
    clearTimeout(deadline);
  }
}
