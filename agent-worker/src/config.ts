/**
 * Central runtime configuration, read once from the environment.
 * See .env.example for documentation of each variable.
 */

import { fileURLToPath } from 'node:url';

function bool(v: string | undefined, fallback = false): boolean {
  if (v == null) return fallback;
  return v === '1' || v.toLowerCase() === 'true';
}

export type LlmProvider = 'vertex' | 'anthropic' | 'subscription' | 'sharedllm';

// Computed once before the frozen config object so tier-model defaults can depend
// on the active provider and orchestrator model without self-referencing `config`.
const _llmProvider = (process.env.LLM_PROVIDER ?? 'vertex').toLowerCase() as LlmProvider;
const _orchestratorModel = process.env.ORCHESTRATOR_MODEL ?? 'claude-sonnet-5';
const _sharedllmDefaultToOrchestrator =
  _llmProvider === 'sharedllm' && bool(process.env.SHAREDLLM_DEFAULT_TO_ORCHESTRATOR, true);

export const config = {
  port: Number(process.env.PORT ?? 8080),

  // ---- LLM provider ----
  // 'vertex' (default): Claude served by Google Vertex AI — billed through GCP,
  // no Anthropic markup, auths via the Cloud Run service account (ADC).
  // 'anthropic': native Anthropic API via ANTHROPIC_API_KEY.
  // 'subscription': local Claude Code subscription (default for this repo).
  // 'sharedllm': optional passthrough to a SharedLLM / Ola-compatible gateway.
  //              Set SHAREDLLM_API_KEY and, if needed, SHAREDLLM_BASE_URL.
  llmProvider: _llmProvider,

  // Vertex settings (used when llmProvider === 'vertex').
  vertexProjectId: process.env.VERTEX_PROJECT_ID ?? process.env.ANTHROPIC_VERTEX_PROJECT_ID ?? '',
  vertexRegion: process.env.VERTEX_REGION ?? process.env.CLOUD_ML_REGION ?? 'global',

  // Native Anthropic key (used when llmProvider === 'anthropic').
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '',

  // SharedLLM / Ola gateway settings (used when llmProvider === 'sharedllm').
  sharedllmApiKey: process.env.SHAREDLLM_API_KEY ?? '',
  sharedllmBaseUrl: (process.env.SHAREDLLM_BASE_URL ?? 'https://api.sharedllm.com').replace(/\/+$/g, ''),
  // When SharedLLM is active and a tier model is not explicitly set, default it to
  // the orchestrator model instead of the Claude alias (haiku/sonnet/opus). Most
  // SharedLLM-compatible gateways do not understand Claude aliases.
  sharedllmDefaultToOrchestrator: _sharedllmDefaultToOrchestrator,

  // Model alias — the Agent SDK accepts the same alias on both providers.
  orchestratorModel: _orchestratorModel,
  // Reasoning-effort override for the orchestrator turn. UNSET by default so the
  // SDK's adaptive thinking decides per turn (the right production default). Set
  // AGENT_EFFORT=low|medium|high|xhigh|max only to A/B drafting quality vs cost —
  // a config flip, no code change. Invalid values are ignored (treated as unset).
  agentEffort: (['low', 'medium', 'high', 'xhigh', 'max'] as const).includes(
    (process.env.AGENT_EFFORT ?? '').trim().toLowerCase() as any,
  )
    ? ((process.env.AGENT_EFFORT ?? '').trim().toLowerCase() as 'low' | 'medium' | 'high' | 'xhigh' | 'max')
    : undefined,

  // ---- Conversation continuity (session-store.ts) ----
  // Mirror the SDK session transcript to PocketBase and RESUME it on the chat's
  // next turn (same model, unedited history) instead of re-feeding a flattened
  // transcript — prompt-cache hits on the whole prior conversation plus the
  // agent keeps its tool-result memory. Set AGENT_SESSION_CONTINUITY=0 to
  // always start fresh (the pre-v3 behavior).
  sessionContinuity: bool(process.env.AGENT_SESSION_CONTINUITY, true),
  // Don't resume a session older than this (the point is cache reuse + working
  // memory; a week-old session is neither).
  sessionMaxAgeMs: Number(process.env.SESSION_MAX_AGE_HOURS ?? 24 * 7) * 3_600_000,
  // Don't resume a transcript larger than this; start fresh with the compacted
  // history instead (bounds PocketBase load time and the materialized file).
  sessionMaxBytes: Number(process.env.SESSION_MAX_MB ?? 40) * 1024 * 1024,

  // ---- Model router (router.ts) ----
  // Picks the orchestrator model + effort per run from the lawyer's mode
  // (quick | standard | deep) and the inferred task intent (chat | research |
  // review | draft). Set AGENT_ROUTER=0 to fall back to the flat
  // ORCHESTRATOR_MODEL / AGENT_EFFORT above for every run.
  agentRouter: bool(process.env.AGENT_ROUTER, true),
  // The "standard" workhorse (chat, research, quick mode): Sonnet 5.
  modelStandard: (process.env.MODEL_STANDARD ?? '').trim() || 'claude-sonnet-5',
  // Drafting / document review / deep mode: Opus 5.
  modelDrafting: (process.env.MODEL_DRAFTING ?? '').trim() || 'claude-opus-5',
  // Opt-in frontier tier for deep-mode drafting/research (e.g. claude-fable-5-1).
  // Empty = deep mode uses the drafting model at xhigh effort.
  modelFrontier: (process.env.MODEL_FRONTIER ?? '').trim(),
  // Turn budget for deep-mode runs (they legitimately read and verify more).
  agentMaxTurnsDeep: Number(process.env.AGENT_MAX_TURNS_DEEP ?? 80),

  // Automatic failover model. When the primary is overloaded (529) or unavailable,
  // the SDK retries the turn on this model instead of failing the run. Defaults to
  // Opus 4.8 (a different capacity pool from Sonnet, so an overload on one rarely
  // hits the other). Set FALLBACK_MODEL='' to disable failover.
  fallbackModel: process.env.FALLBACK_MODEL ?? 'claude-opus-4-8',

  // ---- Subagent / auxiliary model tiers ----
  // The model ladder (docs/superpowers/specs/2026-07-04-tiered-subagent-models-design.md):
  //   haiku  — simple research subagents (vault/web) and history compaction
  //   sonnet — case-law researcher (the main orchestrator is set above)
  //   opus   — deep-researcher, the RARE escalation tier for hard legal questions
  // Values are SDK model aliases (which auto-track the newest version of each
  // family) or full model ids to pin. Set any to 'inherit' to run that piece on
  // the main orchestrator model instead (one-line rollback, no code change).
  //
  // SharedLLM shortcut: when this provider is active and a tier model is not
  // explicitly set, default it to the orchestrator model. Gateways that expose
  // OpenAI-compatible endpoints usually do not recognize Claude aliases.
  subagentModel: _sharedllmDefaultToOrchestrator && !process.env.SUBAGENT_MODEL
    ? _orchestratorModel
    : (process.env.SUBAGENT_MODEL ?? '').trim() || 'haiku',
  caselawSubagentModel: _sharedllmDefaultToOrchestrator && !process.env.CASELAW_SUBAGENT_MODEL
    ? _orchestratorModel
    : (process.env.CASELAW_SUBAGENT_MODEL ?? '').trim() || 'sonnet',
  compactionModel: _sharedllmDefaultToOrchestrator && !process.env.COMPACTION_MODEL
    ? _orchestratorModel
    : (process.env.COMPACTION_MODEL ?? '').trim() || 'haiku',
  // Escalation tier. ESCALATION_MODEL='' (empty) disables the deep-researcher
  // subagent entirely; unset defaults to opus.
  escalationModel: (process.env.ESCALATION_MODEL ?? 'opus').trim(),

  // ---- Citation grounding verification (citation-grounding.ts) ----
  // A post-generation pass that checks each surviving [[@url]] citation's
  // actual retrieved source text against the claim it backs — catching a real,
  // tool-fetched url attached to the WRONG claim (Layer B's deterministic
  // check only proves the url was fetched, not that it supports THIS
  // sentence). Uses real reading-comprehension judgment, not mechanical
  // summarization like compaction, so defaults to sonnet rather than haiku.
  citationVerifierModel: _sharedllmDefaultToOrchestrator && !process.env.CITATION_VERIFIER_MODEL
    ? _orchestratorModel
    : (process.env.CITATION_VERIFIER_MODEL ?? '').trim() || 'sonnet',
  // Master switch — set CITATION_GROUNDING_ENABLED=0 to disable the semantic
  // pass entirely (the deterministic url-existence backstop in chat.ts/
  // server.ts is unaffected either way).
  citationGroundingEnabled: bool(process.env.CITATION_GROUNDING_ENABLED, true),
  // Cap on citations semantically checked in one answer — bounds the added
  // cost/latency of a pathological answer with dozens of citations. Citations
  // past the cap are left as Layer-B-verified-but-semantically-unaudited
  // rather than blocking the run or silently timing out mid-check.
  citationGroundingMaxChecks: Number(process.env.CITATION_GROUNDING_MAX_CHECKS ?? 20),

  // ---- Vault OCR / native-PDF vision ----
  // When a vault file has no machine-readable text (a scanned/photocopied PDF or
  // an image), the agent's fetch_file_content sends the actual file to Claude as
  // a native document/image block — Claude reads the rendered pages with vision
  // and transcribes the text. Set VAULT_OCR_ENABLED=0 to disable (files then
  // report "needs OCR" instead of being transcribed).
  vaultOcr: bool(process.env.VAULT_OCR_ENABLED, true),
  // Model used for the transcription pass. Defaults to Opus 4.8 for best accuracy
  // on degraded photocopies; override (e.g. to the orchestrator model) if your
  // provider/region doesn't have Opus 4.8 enabled.
  vaultOcrModel: process.env.VAULT_OCR_MODEL ?? 'claude-opus-4-8',
  // Skip vision OCR above this raw file size — the Messages API caps a request at
  // 32MB and base64 inflates ~33%, so keep raw bytes comfortably under that.
  vaultOcrMaxBytes: Number(process.env.VAULT_OCR_MAX_BYTES ?? 24 * 1024 * 1024),
  // Max raw size of an EXPLICITLY-ATTACHED PDF/image that we hand the model as a
  // NATIVE document/image block (the "read it like Claude Code" path). Above this,
  // the file falls back to extracted/OCR'd text so a single huge attachment can't
  // blow up per-step token cost (the native block is re-sent on each agent step).
  // Keep under the 32MB request cap with headroom for base64 inflation + the prompt.
  nativeDocMaxBytes: Number(process.env.NATIVE_DOC_MAX_BYTES ?? 20 * 1024 * 1024),
  // Max PAGE count of an attached PDF sent as a NATIVE document block. The byte
  // cap above is a poor proxy for token cost: a digitally-generated PDF can be
  // only a few MB yet run to dozens/hundreds of pages, and Anthropic renders
  // every page with vision (~2-3k tokens/page) — an 88-page petition alone blows
  // the 200k context window ("Prompt is too long", run rejected on the first
  // call). A PDF over this many pages falls back to extracted text (bounded by
  // MAX_CHARS_PER_FILE), which always fits; the agent can still fetch_file_content
  // for the full text on demand. Roughly matches Anthropic's own native-PDF limit.
  nativeDocMaxPages: Number(process.env.NATIVE_DOC_MAX_PAGES ?? 50),
  // Max bytes materialize_document will write into the run workspace in one
  // call. The original file bytes land on disk in case/files/ so the agent can
  // run real tools over them (pdftotext, unzip, python). /tmp is RAM on Cloud
  // Run and the worker has 1GiB, so this is a memory budget, not just a disk one.
  materializeMaxBytes: Number(process.env.MATERIALIZE_MAX_BYTES ?? 256 * 1024 * 1024),
  // Max bytes of EXPLICITLY-ATTACHED files pre-staged into case/files/ before a
  // run starts. Past this the remaining attachments are listed by name and id
  // with an instruction to call materialize_document, so nothing a user attached
  // ever becomes invisible — it just isn't paid for up front.
  attachmentStageMaxBytes: Number(process.env.ATTACHMENT_STAGE_MAX_BYTES ?? 128 * 1024 * 1024),

  // Per-segment turn bound for the Agent SDK query(). A "turn" is one
  // tool-call→result round trip. Bounds a runaway loop; when a segment is
  // truncated (result.subtype === 'error_max_turns') the worker resumes the same
  // session to continue, so this is a safety bound, not a hard task ceiling.
  agentMaxTurns: Number(process.env.AGENT_MAX_TURNS ?? 40),
  // Max times the worker will resume its own session to finish a run that ended
  // without a clean final answer (truncated, or stopped after a tool with no
  // closing text). Each resume stays inside the SAME billed run — this is what
  // replaces the client sending a fresh "continue" message (a new billed run).
  agentMaxContinuations: Number(process.env.AGENT_MAX_CONTINUATIONS ?? 4),
  // Turn budget for each research subagent. The SDK defaults a subagent to a very
  // low cap (~3 turns) — far too few to read several vault files or run the
  // search→verify case-law workflow, so they were getting truncated mid-research.
  // But too HIGH lets a tool-call loop (the case-law researcher re-reading the same
  // opinions, which sonnet-4-6 is prone to) run for dozens of turns. A legit
  // search→read→verify pass fits in ~10–12 turns, so 14 gives headroom while bounding
  // the loop; the CourtListener per-(sub)run call budget (courtlistener-tools.ts) keeps
  // it API-safe regardless.
  agentSubagentMaxTurns: Number(process.env.AGENT_SUBAGENT_MAX_TURNS ?? 14),

  // Hand read-heavy research (vault sweeps, case-law lookups, web fetches) to
  // isolated research subagents. Each runs in its own context and returns only a
  // concise briefing, so the full tool dumps (file texts, court opinions, web
  // pages) never enter the main agent's context — keeping it fast and focused
  // without losing the facts. Set AGENT_SUBAGENTS=0 to fall back to the single
  // flat agent (the main agent then does all research inline).
  agentSubagents: bool(process.env.AGENT_SUBAGENTS, true),

  // Emit present-tense progress summaries for research subagents (e.g. "Searching
  // case law for qualified-immunity precedents") so the lawyer sees what a
  // delegated researcher is doing, not just its raw tool steps. The SDK forks the
  // subagent to write the summary, reusing its model + prompt cache (cost is
  // typically minimal). Set AGENT_PROGRESS_SUMMARIES=0 to disable. No effect when
  // subagents are off.
  agentProgressSummaries: bool(process.env.AGENT_PROGRESS_SUMMARIES, true),

  // Master switch for the "Plan first" feature. When the user turns on Plan-first
  // for a turn, the agent scopes the work (read-only research), presents a
  // structured plan (title + todos), and STOPS for the user to approve before
  // anything is executed; approving dispatches a follow-up run that carries it out.
  // Set AGENT_AUTO_PLAN=0 to disable the feature entirely (the toggle becomes a
  // no-op and the agent always just does the task).
  agentAutoPlan: bool(process.env.AGENT_AUTO_PLAN, true),

  // ---- Tool guardrails / audit (SDK PreToolUse/PostToolUse hooks) ----
  // Defense-in-depth for a headless agent ('dontAsk') that has Bash/Write/Edit
  // allowlisted on privileged client data. The PreToolUse hook denies dangerous
  // shell commands and any file write outside the run workspace; the PostToolUse
  // hook writes a one-line audit record per tool call. Set AGENT_GUARDRAILS=0 to
  // disable enforcement (e.g. local debugging) and AGENT_AUDIT_LOG=0 to silence
  // the audit log without dropping enforcement.
  agentGuardrails: bool(process.env.AGENT_GUARDRAILS, true),
  agentAuditLog: bool(process.env.AGENT_AUDIT_LOG, true),
  // Allow outbound HTTP from the shell (curl/wget). Off by default — the agent has
  // WebFetch/WebSearch for legitimate web access, so shell network calls are an
  // exfiltration vector we'd rather block. Set AGENT_ALLOW_SHELL_NET=1 to permit.
  agentAllowShellNet: bool(process.env.AGENT_ALLOW_SHELL_NET, false),

  // Hard per-run USD ceiling passed to the SDK as maxBudgetUsd. A backstop under
  // the per-user monthly cap so a single runaway run can't blow the budget. NOTE:
  // under the subscription provider the SDK reports total_cost_usd=0, so this only
  // bites on the API/Vertex providers (where cost is metered). 0 disables it.
  agentMaxBudgetUsd: Number(process.env.AGENT_MAX_BUDGET_USD ?? 0),

  // ---- Conversation compaction (keeps long chats under the context window) ----
  // The model context for a run is rebuilt each turn from chat history. Once the
  // history transcript grows past this many *estimated* tokens, the oldest turns
  // are folded into a running summary so the prompt stays bounded — letting a chat
  // continue indefinitely. Conservative by default so there's ample room left for
  // the system prompt, skills, tool I/O, and the answer within a 200k window.
  historyTokenBudget: Number(process.env.HISTORY_TOKEN_BUDGET ?? 80000),
  // Never summarize below this many of the most recent turns — keeps the latest
  // legal reasoning verbatim (lossless) even when compaction triggers.
  compactMinRecentTurns: Number(process.env.COMPACT_MIN_RECENT_TURNS ?? 6),
  // Hard ceiling on verbatim recent turns: compact down to this even if still
  // under the token budget. Also bounds how much history must be loaded per run.
  compactMaxRecentTurns: Number(process.env.COMPACT_MAX_RECENT_TURNS ?? 60),

  pocketbaseUrl: process.env.POCKETBASE_URL ?? 'https://us.councilgpt.com',
  // Admin (superuser) auth for the worker's own run-row bookkeeping writes, which
  // must not depend on the per-user token (it expires on long runs). PREFER
  // email/password: PocketBase superuser TOKENS last only ~24h, so a static
  // POCKETBASE_ADMIN_TOKEN would expire on a long-lived worker. Email/password is
  // re-authenticated and refreshed automatically (see getAdmin in pocketbase.ts).
  pocketbaseAdminEmail: process.env.POCKETBASE_ADMIN_EMAIL ?? process.env.PB_ADMIN_EMAIL ?? '',
  pocketbaseAdminPassword: process.env.POCKETBASE_ADMIN_PASSWORD ?? process.env.PB_ADMIN_PASSWORD ?? '',
  pocketbaseAdminToken: process.env.POCKETBASE_ADMIN_TOKEN ?? '',

  // ---- Connected-service tools ----
  // OAuth client credentials for the connectors live in the "Connectors" block
  // further down (googleConnectorClientId & co.) — the same values serve both the
  // direct connector tools and the confirmation-gated connected-service actions.
  // How long an approved connector action stays executable before it expires.
  connectorActionTtlMinutes: Math.min(
    60,
    Math.max(1, Number(process.env.CONNECTOR_ACTION_TTL_MINUTES ?? 15)),
  ),

  // The Next.js app's base URL (reserved for future internal calls; the agent now
  // builds .docx locally via the docx skill and uploads with save_to_vault).
  appInternalUrl: process.env.APP_INTERNAL_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',

  tasksInvokerSa: process.env.TASKS_INVOKER_SA ?? '',
  tasksOidcAudience: process.env.TASKS_OIDC_AUDIENCE ?? '',
  allowUnauthenticated: bool(process.env.ALLOW_UNAUTHENTICATED, false),

  allowedBuiltinTools: (process.env.ALLOWED_BUILTIN_TOOLS ?? 'Read,Glob,Grep,Bash,Write,Edit,WebSearch,WebFetch')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean),

  // ---- CourtListener (external case-law search) ----
  // Token for the CourtListener REST API (Authorization: Token <key>). When set,
  // the agent gets case-law search / opinion / citation-lookup tools (see
  // tools/courtlistener-tools.ts). Leave blank to disable those tools.
  courtlistenerApiKey: process.env.COURTLISTENER_API_KEY ?? '',
  courtlistenerBaseUrl: (process.env.COURTLISTENER_BASE_URL ?? 'https://www.courtlistener.com').replace(/\/+$/, ''),

  // ---- Indian Kanoon (external Indian case-law search) ----
  // Token for the Indian Kanoon Search API (api.indiankanoon.org/documentation/,
  // Authorization: Token <key>). When set, the agent gets Indian case-law
  // search / document-fetch tools (see tools/indiankanoon-tools.ts). The
  // calling agent (case-law-researcher-in) writes its own search keywords —
  // no separate extraction model/API key needed. Leave blank to disable.
  indianKanoonApiKey: process.env.INDIAN_KANOON_API_KEY ?? '',
  indianKanoonBaseUrl: (process.env.INDIAN_KANOON_BASE_URL ?? 'https://api.indiankanoon.org').replace(/\/+$/, ''),

  // ---- Connectors (Gmail / Calendar / Drive / Sheets / Outlook) ----
  // The OAuth client credentials the app used to obtain the user's connector
  // tokens. The worker never runs the consent flow — it only needs these to
  // REFRESH an expired access token (lib/connector-tokens.ts). They must be the
  // SAME client the app is configured with, or refresh returns invalid_client.
  // A vendor with no credentials here simply exposes no tools for its providers.
  googleConnectorClientId: process.env.GOOGLE_CONNECTOR_CLIENT_ID ?? '',
  googleConnectorClientSecret: process.env.GOOGLE_CONNECTOR_CLIENT_SECRET ?? '',
  microsoftConnectorClientId: process.env.MICROSOFT_CONNECTOR_CLIENT_ID ?? '',
  microsoftConnectorClientSecret: process.env.MICROSOFT_CONNECTOR_CLIENT_SECRET ?? '',
  // Slashes stripped: the tenant is spliced between two path segments, so a value
  // copied out of a portal URL with a leading "/" yields a double slash and a 404
  // from the token endpoint — which surfaces only as "refresh failed".
  microsoftConnectorTenant:
    (process.env.MICROSOFT_CONNECTOR_TENANT ?? 'common').replace(/^\/+|\/+$/g, '') || 'common',
  // Master switch for handing connector tools to the agent. On by default; a
  // user still only gets tools for the providers they personally connected.
  // Set AGENT_CONNECTORS=0 to withhold them org-wide without touching OAuth.
  agentConnectors: bool(process.env.AGENT_CONNECTORS, true),

  // ---- Background jobs (intake / table-review extraction) ----
  // These reuse the app's lightweight-model setup: OpenAI for extraction and
  // structured summaries (AI_MODEL), Gemini for audio transcription. Keys are
  // optional at boot — a job whose key is missing fails THAT run with a clear
  // error instead of blocking assistant runs.
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  jobAiModel: process.env.AI_MODEL ?? 'gpt-5.6-luna',
  transcribeModel: process.env.TRANSCRIBE_MODEL ?? 'gemini-3.5-flash',
  // Wall-clock deadline for a single job run (well under the assistant's
  // MAX_RUN_MS — jobs are lighter). On expiry the job is aborted and the cells
  // finished so far are kept; a retry naturally resumes the remainder.
  jobMaxMs: Number(process.env.JOB_MAX_MS ?? 15 * 60_000),
  // Parallel cell extractions per review run.
  jobConcurrency: Number(process.env.JOB_CONCURRENCY ?? 6),
  // Table-review runs use a continuous worker pool (not lockstep batches) with
  // per-document text caching, so a higher width is cheap — each distinct doc
  // is downloaded/parsed once regardless of how many cells reference it.
  reviewConcurrency: Number(process.env.REVIEW_CONCURRENCY ?? 10),
  // Min gap between streaming flushes of extracted cells to the tableReview
  // record. Lower = cells appear sooner (more PB writes); higher = fewer writes.
  reviewFlushMs: Number(process.env.REVIEW_FLUSH_MS ?? 700),

  workspaceRoot: process.env.WORKSPACE_ROOT ?? '/tmp/runs',
  skillsSrcDir: process.env.SKILLS_SRC_DIR ?? fileURLToPath(new URL('../skills', import.meta.url)),

  firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? '',
  enablePush: bool(process.env.ENABLE_PUSH, true),
} as const;

export function assertConfig(): void {
  const missing: string[] = [];
  if (config.llmProvider === 'anthropic') {
    if (!config.anthropicApiKey) {
      missing.push('ANTHROPIC_API_KEY (LLM_PROVIDER=anthropic)');
    }
  } else if (config.llmProvider === 'vertex') {
    if (!config.vertexProjectId) missing.push('VERTEX_PROJECT_ID (LLM_PROVIDER=vertex)');
  }
  // 'subscription' needs nothing here — it relies on the ambient Claude Code login.
  if (!config.pocketbaseUrl) missing.push('POCKETBASE_URL');
  if (!config.allowUnauthenticated && !config.tasksOidcAudience) {
    missing.push('TASKS_OIDC_AUDIENCE (or set ALLOW_UNAUTHENTICATED=1 for local dev)');
  }
  if (missing.length) {
    throw new Error(`Missing required configuration: ${missing.join(', ')}`);
  }
}
