/**
 * Cloud Run HTTP entrypoint.
 *
 *   GET  /healthz      liveness probe
 *   POST /tasks/run    invoked by Cloud Tasks with { runId }. Runs the agent to
 *                      completion within this request (keeping the Cloud Run
 *                      instance's CPU allocated for the whole run), persists the
 *                      result to PocketBase, and sends a push notification.
 *
 * Because the work happens inside the request, the run completes whether or not
 * the user's browser is still open — that is the whole point.
 */
import express from 'express';
import { config, assertConfig } from './config.js';
import { applyProviderEnv } from './provider.js';
import { AuthError, verifyTaskRequest } from './auth.js';
import { pbForUser, getAdmin } from './pocketbase.js';
import {
  getRun,
  markRunning,
  setRunRouting,
  makeRunPatcher,
  isCancelled,
  completeRun,
  failRun,
  cancelRun,
} from './runs.js';
import type { RunEvent } from './agent.js';
import { prepareWorkspace, sweepStaleWorkspaces } from './skills.js';
import { materializeCaseCorpus, describeCaseCorpus } from './lib/case-workspace.js';
import { runAgent } from './agent.js';
import { notifyRunComplete, pushPreview } from './notify.js';
import { loadHistory, buildPrompt, saveAssistantTurn, collectVerifiedSourceUrls, stripUnverifiedCitations } from './chat.js';
import { checkCitationGrounding } from './citation-grounding.js';
import { prepareAttachments } from './lib/message-attachments.js';
import { compactHistory, resolveCompactionModel } from './compaction.js';
import { refreshPricingFromGlobal } from './pricing.js';
import { refreshLimitsFromGlobal, isOverCap } from './limits.js';
import { refreshSkillSettingsFromGlobal } from './skill-settings.js';
import { refreshCapabilitiesFromGlobal } from './capabilities.js';
import { billRunCost } from './billing.js';
import { runJob } from './jobs/dispatch.js';
import { routeRun, describeRouting } from './router.js';
import {
  PocketBaseSessionStore,
  decideResume,
  loadStoredSession,
  saveStoredSession,
  deleteSessionEntries,
  RESUME_WORKSPACE_NOTE,
} from './session-store.js';

assertConfig();
applyProviderEnv();

const app = express();
app.use(express.json({ limit: '2mb' }));

// How long a 'running' run is considered actively claimed by another delivery.
// Past this, a still-'running' run is treated as a crashed worker and may be
// re-claimed by a retry. Sized above the worst-case run wall-clock.
const RUNNING_CLAIM_TTL_MS = Number(process.env.RUNNING_CLAIM_TTL_MS ?? 15 * 60_000);

// Overall wall-clock deadline for a single run. A run still going past this is
// forced to a terminal (failed) status by the watchdog so it can't hang forever.
// Keep below the worker's Cloud Run request timeout.
const MAX_RUN_MS = Number(process.env.MAX_RUN_MS ?? 20 * 60_000);

// Grace period after the deadline-abort before the hard backstop force-rejects.
// Gives runAgent time to unwind on the abort signal and return its partial result
// (so the tokens spent can still be billed) instead of being force-failed.
const ABORT_GRACE_MS = Number(process.env.ABORT_GRACE_MS ?? 30_000);

app.get('/healthz', (_req, res) => res.status(200).json({ ok: true }));

app.post('/tasks/run', async (req, res) => {
  // 1. Verify the caller is Cloud Tasks (OIDC).
  try {
    await verifyTaskRequest(req.header('authorization'));
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 401;
    return res.status(status).json({ error: (err as Error).message });
  }

  const runId = req.body?.runId as string | undefined;
  if (!runId) return res.status(400).json({ error: 'runId is required' });

  // 2. Load the run. Prefer admin client (auto-refreshed) to read it.
  const admin = await getAdmin();
  let run;
  try {
    run = await getRun(admin ?? pbForUser(req.body?.authToken ?? ''), runId);
  } catch (err) {
    return res.status(404).json({ error: `run ${runId} not found: ${(err as Error).message}` });
  }

  // Idempotency: Cloud Tasks delivers at-least-once. Don't re-run a finished run.
  if (run.status === 'completed' || run.status === 'cancelled') {
    return res.status(200).json({ ok: true, skipped: run.status });
  }
  // Concurrent-redelivery guard: if another delivery already claimed this run and
  // is actively working it (status 'running', started recently), skip so we don't
  // run it twice — which would double-bill usage and persist a duplicate answer.
  // A 'running' run whose started_at is older than the claim TTL is treated as a
  // crashed worker and allowed to re-claim (the run would otherwise hang forever).
  if (run.status === 'running') {
    const startedAt = (run as any).started_at ? Date.parse((run as any).started_at) : 0;
    const age = Date.now() - startedAt;
    if (startedAt && age >= 0 && age < RUNNING_CLAIM_TTL_MS) {
      return res.status(200).json({ ok: true, skipped: 'running' });
    }
  }

  // Non-assistant kinds (intake / table-review) run through the generic job
  // dispatcher — same queue, OIDC auth, and idempotency guards; different work.
  const runKind = (run.kind || 'assistant') as string;
  if (runKind !== 'assistant') {
    const jobUserPb = pbForUser(run.auth_token);
    return runJob({
      kind: runKind,
      run,
      runId,
      adminPb: admin,
      userPb: jobUserPb,
      writePb: admin ?? jobUserPb,
      res,
    });
  }

  // 3. Act as the run's user for user-scoped reads (history, cases, vault).
  const userPb = pbForUser(run.auth_token);
  // The worker's OWN bookkeeping writes to the run row (status, partial_text,
  // events, completion) go through the admin client when one is configured: a long
  // run can outlive the user's PocketBase token, after which user-scoped writes
  // fail with "Failed to update record" near the end and the whole run is lost.
  // Falls back to the user client when no admin token is set (no behavior change).
  const writePb = admin ?? userPb;
  // Placeholder until the router decides (needs the prompt + chat mode below).
  let model = run.model || config.orchestratorModel;

  const abort = new AbortController();
  const cancelPoll = setInterval(async () => {
    if (await isCancelled(admin ?? userPb, runId)) abort.abort();
  }, 3000);

  await refreshSkillSettingsFromGlobal(admin ?? userPb);
  await refreshCapabilitiesFromGlobal(admin ?? userPb);
  const workspace = await prepareWorkspace(runId);
  const patcher = makeRunPatcher(writePb, runId);
  const events: RunEvent[] = [];

  try {
    // Defense-in-depth spending cap. The app already blocks over-cap users in
    // createRun, but re-check here so a direct enqueue (or a cap hit between
    // enqueue and pickup) can never bill past the limit. Done BEFORE markRunning
    // so a blocked run never shows 'running'. Fail OPEN if the check itself errors
    // (transient PB read) — a blip must not strand legitimate runs.
    await refreshLimitsFromGlobal(admin ?? userPb);
    try {
      if (await isOverCap(admin ?? userPb, run.user_id)) {
        await failRun(writePb, runId, 'Monthly spending limit reached.');
        // 200 so Cloud Tasks does NOT retry — this is a permanent rejection.
        return res.status(200).json({ ok: true, skipped: 'quota_exceeded' });
      }
    } catch (err) {
      console.warn(`[run ${runId}] quota check failed (allowing run):`, (err as Error).message);
    }

    await markRunning(writePb, runId, model);

    // Refresh pricing from the editable global/pricing record (TTL-cached, never
    // throws) so cost is computed at the current rates without a redeploy.
    await refreshPricingFromGlobal(admin ?? userPb);

    // Continue the SAME assistant conversation. The producer persisted the user
    // message before the run, so history already ends with it. Compact older turns
    // into a running summary first so a long chat never exceeds the context window
    // (the summary is stored on the chat and extended incrementally each run).
    const history = await loadHistory(userPb, run.chat_id);
    // The new user message on its own (what a RESUMED session receives) and the
    // per-turn injections (attachments, doc context) that apply on either path.
    const currentText = history.length ? history[history.length - 1].text : normalizePrompt(run.input_message);
    const injections: string[] = [];
    let prompt: string;
    let compactionCostUsd = 0;
    try {
      const { summary, recent, costUsd, info } = await compactHistory(
        admin ?? userPb,
        run.chat_id,
        history,
        resolveCompactionModel(model),
        abort.signal,
      );
      compactionCostUsd = costUsd;
      if (info.compacted) {
        console.log(
          `[run ${runId}] context compacted: ${info.turnsSummarized} turn(s) summarized, ` +
            `${info.recentTurns} kept verbatim` +
            (costUsd > 0 ? ` ($${costUsd.toFixed(6)} summarizer cost)` : ''),
        );
      }
      prompt = buildPrompt(recent, summary);
    } catch (err) {
      // Compaction is best-effort: on any failure, fall back to the full transcript.
      console.warn(`[run ${runId}] compaction skipped:`, (err as Error).message);
      prompt = buildPrompt(history);
    }
    if (!prompt) prompt = normalizePrompt(run.input_message); // fallback if not persisted

    // Documents the user EXPLICITLY attached — all of them vault references
    // (_attachedDocs); chat-dropped files are uploaded to the vault by the browser
    // before the run is created. Read them the optimal way: PDFs/images go as
    // NATIVE document/image blocks (it reads the real pages, text + vision, like
    // Claude Code reading a PDF); DOCX/TXT and oversized files fall back to extracted
    // text. The native blocks ride on the agent's FIRST message (runAgent's
    // `attachments`); the extracted-text section + any notes are injected here.
    let attachmentBlocks: any[] = [];
    try {
      const prepared = await prepareAttachments(userPb, run.input_message, {
        cwd: workspace.cwd,
        caseId: run.case_id,
      });
      attachmentBlocks = prepared.blocks;
      const inject = [
        prepared.textSection,
        prepared.notes.length ? `Notes about the attachments:\n- ${prepared.notes.join('\n- ')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      if (inject) {
        prompt = `${inject}\n\n---\n\n${prompt}`;
        injections.push(inject);
      }
      if (attachmentBlocks.length) {
        console.log(`[run ${runId}] attached ${attachmentBlocks.length} native content block(s) to the agent message`);
      }
    } catch (err) {
      console.warn(`[run ${runId}] preparing attachments failed:`, (err as Error).message);
    }

    // Doc context (unified-docs spec §4): the user has an editable doc open in
    // the doc view — inject its live text and teach the agent the revised-doc
    // handshake (the app turns a ```revised-doc block into a redline review).
    try {
      const docCtx =
        run.input_message && typeof run.input_message === 'object'
          ? ((run.input_message as any)._docContext as { docId?: string } | undefined)
          : undefined;
      if (docCtx?.docId) {
        const [{ generateText }, { getCollabExtensions }] = await Promise.all([
          import('@tiptap/core'),
          import('./collab-extensions.js'),
        ]);
        const docRec: any = await userPb.collection('editor_docs').getOne(docCtx.docId);
        const docText = generateText(docRec.content, getCollabExtensions()).slice(0, 60_000);
        const docInject =
          `The user currently has the editable document "${docRec.title}" open in the doc editor (docId: ${docCtx.docId}).\n\n` +
          `Current document content:\n"""\n${docText}\n"""\n\n` +
          `When the user asks you to modify THIS document, end your reply with the complete revised document as HTML inside a fenced code block tagged revised-doc (\`\`\`revised-doc ... \`\`\`), and briefly summarize the changes in prose before it. Use only p, h1-h6, ul/ol/li, blockquote, table, strong, em, u, s, a, span tags and preserve everything you weren't asked to change. If the user is only asking questions about the document, answer normally without that block.`;
        prompt = `${docInject}\n\n---\n\n${prompt}`;
        injections.push(docInject);
        console.log(`[run ${runId}] injected doc context for ${docCtx.docId} (${docText.length} chars)`);
      }
    } catch (err) {
      console.warn(`[run ${runId}] doc context injection failed:`, (err as Error).message);
    }

    // An approved plan rides on the run's input_message (set when the user clicked
    // "Approve Plan"). When present, this run EXECUTES that plan rather than
    // planning again. Otherwise the agent may itself propose a plan for a complex
    // task (gated by AGENT_AUTO_PLAN) and stop for the user's approval.
    const executePlan =
      run.input_message && typeof run.input_message === 'object' && (run.input_message as any)._executePlan
        ? ((run.input_message as any)._executePlan as import('./agent.js').PlanData)
        : undefined;

    const approvedConnectorActionId =
      run.input_message && typeof run.input_message === 'object' && typeof (run.input_message as any)._approvedConnectorActionId === 'string'
        ? String((run.input_message as any)._approvedConnectorActionId)
        : undefined;

    // The user turned on "Plan first" for this turn (and the feature is enabled):
    // research and propose a plan instead of executing.
    const planFirst =
      config.agentAutoPlan &&
      !executePlan &&
      Boolean(run.input_message && typeof run.input_message === 'object' && (run.input_message as any)._planFirst);

    let caseSummary: string | undefined;
    if (run.case_id) {
      try {
        const c: any = await userPb.collection('cases').getOne(run.case_id);
        caseSummary = c?.summary || undefined;
      } catch {
        /* non-fatal */
      }
    }

    // Per-chat "Case search" toggle (chats.case_search_enabled), shared by the
    // web and mobile apps — every chat is isolated and a new chat always starts
    // OFF. Read fresh each run so a toggle takes effect on the very next
    // message. Absent field or a failed read both mean the default: disabled.
    let caseSearchEnabled = false;
    let chatMode: string | undefined;
    if (run.chat_id) {
      try {
        const c: any = await userPb.collection('chats').getOne(run.chat_id);
        caseSearchEnabled = c?.case_search_enabled === true;
        chatMode = typeof c?.assistant_mode === 'string' ? c.assistant_mode : undefined;
      } catch {
        /* non-fatal — stays disabled */
      }
    }
    if (caseSearchEnabled) console.log(`[run ${runId}] case search enabled for this chat`);

    // ---- Model routing (router.ts): mode × intent → model + effort ----
    // Per-message `_mode` beats the chat's stored mode; `_model` is an explicit
    // override. The previous completed run's model is consulted so a long chat
    // doesn't flip models (and lose its prompt cache) for one lighter turn.
    const im = run.input_message && typeof run.input_message === 'object' ? (run.input_message as any) : {};
    let previousModel: string | undefined;
    let previousMode: string | undefined;
    if (run.chat_id) {
      try {
        const prev = await (admin ?? userPb).collection('agent_runs').getList(1, 1, {
          filter: `chat_id = "${run.chat_id}" && status = "completed" && id != "${runId}"`,
          sort: '-created',
          fields: 'id,model,routing',
          $autoCancel: false,
        });
        const p: any = prev.items[0];
        previousModel = p?.model || undefined;
        previousMode = p?.routing?.mode || undefined;
      } catch {
        /* non-fatal */
      }
    }
    const routing = routeRun({
      prompt,
      mode: typeof im._mode === 'string' ? im._mode : chatMode,
      explicitModel: typeof im._model === 'string' ? im._model : undefined,
      hasAttachments: attachmentBlocks.length > 0 || Boolean(im._attachedDocs?.length),
      planFirst,
      executePlan: Boolean(executePlan),
      previousModel,
      previousMode,
    });
    model = routing.model;
    const routingRecord = { ...routing, label: describeRouting(routing) };
    console.log(`[run ${runId}] routed → ${routingRecord.label} (${routing.reason})`);
    await setRunRouting(writePb, runId, model, routingRecord);

    // ---- Conversation continuity (session-store.ts) ----
    // Resume the chat's stored SDK session when it is safe (same model, history
    // unedited, not a plan/connector execution). The resumed turn gets only the
    // new message + per-turn injections; the SDK reloads the prior transcript
    // from PocketBase so the API prompt cache serves the whole conversation.
    const storedSession = admin && run.chat_id ? await loadStoredSession(admin, run.chat_id) : null;
    const resumeDecision = decideResume({
      stored: storedSession,
      model,
      messageCount: history.length,
      executePlan: Boolean(executePlan),
      approvedConnectorAction: Boolean(approvedConnectorActionId),
    });
    const sessionStore = admin && config.sessionContinuity ? new PocketBaseSessionStore(admin) : undefined;
    const resumeSessionId = resumeDecision.resume ? resumeDecision.sessionId : undefined;
    if (resumeSessionId) {
      prompt = [RESUME_WORKSPACE_NOTE, ...injections, currentText].join('\n\n---\n\n');
      // Keep the session's reasoning effort: an effort change invalidates the
      // API's messages cache exactly like a thinking-config change, which would
      // throw away the whole point of resuming (a 49k-token re-write instead of
      // a cache read). The lawyer's mode still governs model choice above.
      const sessionEffort = (storedSession?.effort || '') as typeof routing.effort;
      if (sessionEffort && sessionEffort !== routing.effort) {
        routingRecord.reason += ` (effort ${routing.effort ?? 'default'} → ${sessionEffort} kept from the resumed session)`;
        routing.effort = sessionEffort;
        routingRecord.effort = sessionEffort;
        routingRecord.label = describeRouting(routing);
        await setRunRouting(writePb, runId, model, routingRecord);
      }
      console.log(`[run ${runId}] resuming session ${resumeSessionId} (prompt ${prompt.length} chars, effort ${routing.effort ?? 'default'})`);
    } else {
      console.log(`[run ${runId}] fresh session (${resumeDecision.resume ? '' : resumeDecision.reason})`);
    }

    // Put the case's document corpus on disk so the agent can grep it like a repo
    // instead of receiving documents through the prompt. Uses the cached extracted
    // text, so this costs a query rather than N downloads, and reads through the
    // USER's PocketBase client — PB's access rules are what bound the corpus.
    if (run.case_id) {
      try {
        const corpus = await materializeCaseCorpus({ pb: userPb, caseId: run.case_id, cwd: workspace.cwd });
        const section = describeCaseCorpus(corpus);
        // A resumed session already saw the corpus manifest (same paths every
        // run); re-sending it would only add uncached tokens to the new turn.
        if (section && !resumeSessionId) {
          prompt = `${section}\n\n---\n\n${prompt}`;
          console.log(
            `[run ${runId}] case workspace: ${corpus.documents} document(s), ${corpus.withText} with text, ` +
              `${Math.round(corpus.textBytes / 1024)}KB on disk`,
          );
        }
      } catch (err) {
        // The agent still has search_case_files / fetch_file_content — a corpus
        // failure degrades performance, it must not fail the run.
        console.warn(`[run ${runId}] could not build the case workspace:`, (err as Error).message);
      }
    }

    // Watchdog: race the agent against an overall deadline so a wedged run (e.g.
    // the SDK never returning, even after abort) still reaches a terminal status
    // instead of hanging 'running' forever. On timeout we abort the run and let
    // the outer catch fail it. `.catch` on the promise prevents an unhandled
    // rejection if the deadline wins and the agent later rejects.
    const runPromise = runAgent({
      prompt,
      cwd: workspace.cwd,
      model,
      effort: routing.effort,
      maxTurns: routing.maxTurns,
      allowEscalation: routing.allowEscalation,
      sessionStore,
      resumeSessionId,
      caseSelected: Boolean(run.case_id),
      caseSummary,
      caseSearchEnabled,
      // Stamped on the run by the producer (lib/agent-runs-server.ts) so the
      // worker never has to resolve tenancy itself. Absent on a pre-v4 run, or
      // for a user who belongs to no firm — both mean "platform defaults".
      orgId: (run as { org_id?: string }).org_id || undefined,
      planFirst,
      executePlan,
      attachments: attachmentBlocks,
      toolsContext: {
        pb: userPb,
        caseId: run.case_id,
        userId: run.user_id,
        chatId: run.chat_id,
        runId,
        approvedConnectorActionId,
        token: run.auth_token,
        cwd: workspace.cwd,
      },
      onPartial: (text) => patcher.patch({ partial_text: text }),
      onEvent: (e) => {
        events.push(e);
        patcher.patch({ events });
      },
      signal: abort.signal,
    });
    // Enforce the wall-clock deadline by ABORTING the run (not by rejecting the
    // race). runAgent resolves cleanly on abort with the partial answer + the cost
    // of the tokens spent so far, so a timed-out run can still be billed and isn't
    // a hard failure. A genuine throw from runAgent still propagates to catch.
    let timedOut = false;
    const deadlineTimer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, MAX_RUN_MS);
    if (typeof deadlineTimer.unref === 'function') deadlineTimer.unref();
    // Hard backstop: if the run hasn't wound down a grace period after the abort
    // (e.g. the SDK ignored the signal), reject so the handler can't hang forever.
    // The normal deadline path aborts and lets runAgent resolve with its partial
    // result so we can still bill it; only a truly stuck run hits this reject.
    let backstopTimer: NodeJS.Timeout | undefined;
    const result = await Promise.race([
      runPromise,
      new Promise<never>((_, reject) => {
        backstopTimer = setTimeout(
          () => reject(new Error(`run exceeded the ${Math.round((MAX_RUN_MS + ABORT_GRACE_MS) / 1000)}s deadline`)),
          MAX_RUN_MS + ABORT_GRACE_MS,
        );
        if (typeof backstopTimer.unref === 'function') backstopTimer.unref();
      }),
    ]).finally(() => {
      clearTimeout(deadlineTimer);
      if (backstopTimer) clearTimeout(backstopTimer);
    });

    await patcher.final();

    // Total billed cost = the agent run + any compaction summarizer calls this run.
    // Computed for completed AND cancelled/timed-out runs: an aborted run still
    // spent tokens (Anthropic bills them), so we charge for them either way.
    const totalCostUsd = (typeof result.costUsd === 'number' ? result.costUsd : 0) + compactionCostUsd;

    if (abort.signal.aborted) {
      // Cancelled by the user or stopped at the deadline. Bill the partial cost,
      // then mark the run cancelled (the partial answer, if any, is discarded).
      await billRunCost(admin ?? userPb, run.user_id, totalCostUsd, runId);
      await cancelRun(writePb, runId);
      console.log(
        `[run ${runId}] ${timedOut ? 'timed out' : 'cancelled'} — billed $${totalCostUsd.toFixed(6)} for partial usage`,
      );
      return res.status(200).json({ ok: true, cancelled: true, timedOut });
    }

    // Hard failure mid-run: the agent burned tokens before erroring (Anthropic
    // billed them), so charge the partial cost BEFORE marking the run failed —
    // otherwise a failed run silently bills $0 and the user's meter undercounts.
    if (result.error) {
      await billRunCost(admin ?? userPb, run.user_id, totalCostUsd, runId);
      await failRun(writePb, runId, result.error);
      console.log(`[run ${runId}] failed — billed $${totalCostUsd.toFixed(6)} for partial usage: ${result.error}`);
      await notifyRunComplete(admin ?? userPb, {
        userId: run.user_id,
        chatId: run.chat_id,
        runId,
        title: 'LISA run failed',
        body: 'Something went wrong. Open the chat to retry.',
        success: false,
      }).catch(() => {});
      return res.status(200).json({ ok: false, failed: true });
    }

    // Citation grounding backstop (worker-side, authoritative): the model can
    // still emit a [[@url]] marker for a url it invented rather than one a
    // tool actually returned this run (that's what produced a dead
    // indiankanoon.org/doc/<slug>/ link in production). Strip any marker
    // whose url isn't among the run's real tool-returned source urls — on
    // every domain, not just the legal-research ones — BEFORE either
    // persisted copy of the answer is written. The text was already streamed
    // live via onPartial before this point (see patcher.patch above), so this
    // guarantees the PERSISTED/reloaded answer is clean even if the live
    // stream briefly showed a marker; the frontend's own render-time check
    // (lib/citations) still runs too, as defense-in-depth for older messages.
    const verifiedUrls = collectVerifiedSourceUrls(events);
    let groundedText = stripUnverifiedCitations(result.finalText, verifiedUrls);

    // Semantic grounding pass (safety net #2): a REAL, tool-fetched url can
    // still be attached to the WRONG claim — the deterministic strip above
    // only proves the url was fetched, not that its content backs THIS
    // sentence. One isolated model call checks each surviving citation's
    // actual retrieved text against its claim; anything not supported gets
    // stripped the same way, by narrowing the verified set and re-running the
    // identical strip. Fails open (see citation-grounding.ts) — a failed
    // check never removes something the deterministic pass already confirmed.
    const groundingResult = await checkCitationGrounding(groundedText, events, model, abort.signal).catch((err) => {
      console.warn(`[run ${runId}] citation grounding check failed:`, (err as Error).message);
      return { unsupportedUrls: new Set<string>(), costUsd: 0 };
    });
    if (groundingResult.unsupportedUrls.size > 0) {
      const narrowedUrls = new Set([...verifiedUrls].filter((u) => !groundingResult.unsupportedUrls.has(u)));
      groundedText = stripUnverifiedCitations(groundedText, narrowedUrls);
    }
    const finalCostUsd = totalCostUsd + groundingResult.costUsd;

    const contentJson = { parts: [{ type: 'text', text: groundedText }] };
    await completeRun(writePb, runId, {
      contentJson,
      finalText: groundedText,
      usage: result.usage,
      cost: finalCostUsd,
    });

    // Persist the full assistant turn (reasoning + tools + answer) into the
    // normal chat history so it reloads after a refresh / on another device.
    let assistantTurnSaved = false;
    try {
      await saveAssistantTurn(writePb, run.chat_id, events, groundedText, {
        usage: result.usage,
        model,
        cost: finalCostUsd,
        routing: routingRecord,
      });
      assistantTurnSaved = true;
    } catch (err) {
      console.warn(`[run ${runId}] saveAssistantTurn failed:`, (err as Error).message);
    }

    // Session watermark for the next turn. Only when the assistant turn landed
    // (otherwise the message count would be off and the next run starts fresh
    // anyway — the safe default). A plan-first / connector-confirmation run
    // still records its session: approving it starts fresh by decideResume.
    if (admin && sessionStore && result.sessionId && assistantTurnSaved && run.chat_id) {
      const supersededId =
        storedSession?.session_id && storedSession.session_id !== result.sessionId ? storedSession.session_id : undefined;
      await saveStoredSession(admin, {
        chatId: run.chat_id,
        sessionId: result.sessionId,
        model,
        effort: routing.effort,
        messageCount: history.length + 1,
        entriesBytes: (result.resumed ? Number(storedSession?.entries_bytes) || 0 : 0) + sessionStore.appendedBytes,
        previous: storedSession,
      });
      if (supersededId) deleteSessionEntries(admin, supersededId).catch(() => {});
    }

    // Bill the run to the user's running total + monthly spend + ledger.
    await billRunCost(admin ?? userPb, run.user_id, finalCostUsd, runId);

    await notifyRunComplete(admin ?? userPb, {
      userId: run.user_id,
      chatId: run.chat_id,
      runId,
      title: result.plan
        ? 'LISA prepared a plan for your approval'
        : result.connectorConfirmationRequested
          ? 'LISA needs your confirmation'
          : 'Your LISA answer is ready',
      body: result.plan
        ? pushPreview(`${result.plan.title} — review and approve to proceed.`)
        : result.connectorConfirmationRequested
          ? 'Review the connected-service action before LISA continues.'
        : pushPreview(groundedText) || 'Tap to view the response.',
      success: true,
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    console.error(`[run ${runId}] failed:`, (err as any)?.status ?? '', msg);
    await failRun(writePb, runId, msg).catch(() => {});
    await notifyRunComplete(admin ?? userPb, {
      userId: run.user_id,
      chatId: run.chat_id,
      runId,
      title: 'LISA run failed',
      body: 'Something went wrong. Open the chat to retry.',
      success: false,
    }).catch(() => {});
    // 500 lets Cloud Tasks retry transient failures; set a low max-attempts on
    // the queue so a permanently-failing run doesn't loop.
    return res.status(500).json({ error: msg });
  } finally {
    clearInterval(cancelPoll);
    await workspace.cleanup();
  }
});

/** Turns the stored input_message into a plain prompt string for the agent. */
function normalizePrompt(input: any): string {
  if (typeof input === 'string') return input;
  if (input?.content && typeof input.content === 'string') return input.content;
  if (Array.isArray(input?.parts)) {
    return input.parts
      .filter((p: any) => p?.type === 'text' && p.text)
      .map((p: any) => p.text)
      .join('\n');
  }
  return JSON.stringify(input);
}

const httpServer = app.listen(config.port, () => {
  console.log(`lisa-agent-worker listening on :${config.port}`);
  // Clear workspaces orphaned by a run that died before its cleanup ran. On a
  // warm Cloud Run instance those both leak one case's documents into a
  // filesystem later runs share and permanently consume memory, since /tmp is
  // tmpfs. Fire-and-forget: it must never delay readiness.
  void sweepStaleWorkspaces().catch((err) => console.warn('[skills] workspace sweep failed:', err?.message));
});

// Backstop: an escaped rejection anywhere (timer-driven library internals,
// fire-and-forget promises) must not silently terminate the instance and kill
// every in-flight run — log it loudly instead.
process.on('unhandledRejection', (reason) => {
  console.error('[fatal-averted] unhandled rejection:', reason);
});

// ── Realtime doc collaboration (unified-docs spec §3) ──────────────────────
// Hocuspocus rides the same HTTP server as a websocket upgrade on /collab.
// COLLAB_ENABLED=0 turns the endpoint off entirely.
if ((process.env.COLLAB_ENABLED ?? '1') !== '0') {
  void (async () => {
    try {
      const [{ WebSocketServer }, { createCollabServer }] = await Promise.all([
        import('ws'),
        import('./collab.js'),
      ]);
      const collab = createCollabServer();
      const wss = new WebSocketServer({ noServer: true });
      httpServer.on('upgrade', (req, socket, head) => {
        if (!req.url || !req.url.startsWith('/collab')) {
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          // Hocuspocus v4 takes a fetch `Request` rather than Node's
          // IncomingMessage. The auth token arrives in the Hocuspocus protocol
          // message (see collab.ts onAuthenticate), not here — this only needs
          // to carry the URL and headers faithfully.
          const host = req.headers.host ?? 'localhost';
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers)) {
            if (value === undefined) continue;
            for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v);
          }
          collab.handleConnection(ws, new Request(`http://${host}${req.url}`, { headers }));
        });
      });
      // Cloud Run sends SIGTERM on redeploy/scale-down. The Y.Doc is the
      // source of truth but lives in memory between debounced stores — flush
      // every document with a pending store before exiting, so the last ~2s
      // of edits aren't dropped even though clients saw them synced. (This
      // Hocuspocus version has no destroy(); its debouncer's executeNow is
      // the flush primitive.)
      process.once('SIGTERM', async () => {
        console.log(`[collab] SIGTERM — flushing ${collab.documents.size} open document(s)`);
        try {
          for (const name of collab.documents.keys()) {
            if (collab.debouncer.isDebounced(name)) {
              await collab.debouncer.executeNow(name);
            }
          }
        } catch (err) {
          console.error('[collab] flush on shutdown failed:', err);
        } finally {
          process.exit(0);
        }
      });
      console.log('collab websocket mounted at /collab');
    } catch (err) {
      console.error('failed to mount collab server:', err);
    }
  })();
}
