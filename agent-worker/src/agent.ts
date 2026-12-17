/**
 * The agent itself: one Claude Agent SDK `query()` that loads domain Skills on
 * demand, with the built-in filesystem tools (Read/Glob/Grep/Bash) plus our
 * PocketBase MCP tools. This replaces the old Gemini orchestrator + 6 sub-agent
 * ToolLoopAgents — routing/drafting knowledge now lives in the skills folder.
 *
 * ⚠️ SDK SURFACE: option names below (permissionMode, settingSources, skills,
 * systemPrompt preset) are per the Agent SDK docs (code.claude.com/docs/en/
 * agent-sdk). Pin "@anthropic-ai/claude-agent-sdk" to a known version in
 * package.json and re-verify these against that version's types — this is the
 * one place the SDK contract is load-bearing.
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { config } from './config.js';
import { buildHooks } from './hooks.js';
import { computeRunCostUsd, type RawUsage, type ModelUsageLite } from './pricing.js';
import {
  buildPocketBaseMcpServer,
  POCKETBASE_TOOL_NAMES,
  PLAN_TOOL_NAME,
  VAULT_WRITE_TOOL_NAMES,
  type ToolsContext,
} from './tools/pocketbase-tools.js';
import { buildCourtListenerMcpServer, COURTLISTENER_TOOL_NAMES } from './tools/courtlistener-tools.js';
import {
  buildRetrievalMcpServer,
  RETRIEVAL_TOOL_NAMES,
  FIRM_KNOWLEDGE_TOOL_NAMES,
} from './tools/retrieval-tools.js';
import { getAdmin } from './pocketbase.js';
import { buildIndianKanoonMcpServer, INDIANKANOON_TOOL_NAMES } from './tools/indiankanoon-tools.js';
import { buildIndiaCodeMcpServer, INDIACODE_TOOL_NAMES } from './tools/indiacode-tools.js';
import {
  buildConnectorMcpServer,
  buildConnectorGuidance,
  connectorToolNames,
  CONNECTOR_WRITE_TOOL_NAMES,
} from './tools/connector-tools.js';
import { listConnectedProviders } from './lib/connector-tokens.js';
import {
  buildConnectedServicesMcpServer,
  CONNECTED_SERVICES_EXECUTE_TOOL,
  CONNECTED_SERVICES_REQUEST_TOOL,
} from './tools/connected-services-tools.js';
import { buildResearchAgents, buildDelegationGuidance } from './research-agents.js';
import { effectiveCapabilities } from './capabilities.js';
import type { Effort } from './router.js';


/** A structured plan the agent proposes for a complex task (the present_plan input). */
export interface PlanData {
  title: string;
  summary: string;
  todos: Array<{ title: string; detail?: string }>;
}

/**
 * Planning guidance — included only when the user turned ON "Plan first" for this
 * turn (planFirst). The agent's ONLY job this turn is to scope the work and present
 * a plan for approval; it has no drafting/saving tools, and a separate run executes
 * the plan once approved. Run-invariant text, so it stays in the cached prefix.
 */
function buildPlanningGuidance(): string {
  return `\n\n# PLAN-FIRST MODE (the user asked you to plan this task before doing it)
The user turned on "Plan first": this turn you do NOT execute the task. Your ONLY job is to
produce a plan they can review and approve. This overrides the usual "complete the task
autonomously" guidance — here, stopping to plan IS the task.

You also do NOT have drafting/saving tools this turn (no Write, Edit, Bash, or save_to_vault),
so don't attempt to draft, build, or save anything — those calls won't work. Concretely:
1. Do only the lightweight READ-ONLY research needed to SCOPE the work — search/skim the key
   documents, identify the issues and what's affected. Delegate to research subagents where
   it would pull a lot of text into your context.
2. Call present_plan ONCE: a clear title, a 1–3 sentence summary, and an ordered list of
   concrete todos (the steps you'll carry out once approved).
3. STOP. Do NOT write the memo/answer/analysis or any deliverable. After present_plan, output
   only ONE short sentence telling the user the plan is ready to review. A separate run
   executes it after they approve.`;
}

/** Wrap the user's request into the plan-first turn directive (used when planFirst). */
function buildPlanningPrompt(originalPrompt: string): string {
  return (
    `The user has turned on "Plan first" for this request: produce a PLAN for it now and ` +
    `STOP — do not execute it (a separate run will, after they approve). Do only the ` +
    `read-only research needed to scope it, then call present_plan with a clear title, a ` +
    `short summary, and the ordered steps. Do not draft, write, or save anything.\n\n` +
    `---\n\nThe request to plan:\n${originalPrompt}`
  );
}

/**
 * Execution guidance — included only when a run is executing an already-approved
 * plan. Tells the agent to carry out the plan and track progress with TodoWrite so
 * the user watches each step tick off. The plan itself is embedded in the prompt
 * (see buildExecutionPrompt), not here, to keep this section cacheable.
 */
function buildExecutionGuidance(): string {
  return `\n\n# EXECUTING AN APPROVED PLAN
The user has APPROVED a plan (provided in their message) and you are now carrying it out.
Do NOT re-plan or call present_plan — the approval already happened; just do the work.
Use the task/todo tracker to track the plan's steps: record the steps at the start, mark each
one in_progress when you begin it and completed when it's done, so the user watches progress
in real time. Work through every step, produce the deliverables (saving documents to the
vault where a case is selected), and finish with one clean summary of what you did.`;
}

/** Render an approved plan + the original objective into the execution run's prompt. */
function buildExecutionPrompt(plan: PlanData, originalPrompt: string): string {
  const steps = plan.todos
    .map((t, i) => `${i + 1}. ${t.title}${t.detail ? ` — ${t.detail}` : ''}`)
    .join('\n');
  return (
    `The user has APPROVED the following plan. Execute it now, step by step, tracking ` +
    `progress with the task/todo tracker. Do not re-plan.\n\n` +
    `PLAN: ${plan.title}\n${plan.summary}\n\nSteps:\n${steps}\n\n` +
    `---\n\nFor reference, this was the conversation that led to the plan:\n\n${originalPrompt}`
  );
}

const BASE_INSTRUCTIONS = `You are LISA (Legal Intelligence Smart Agents), a legal-specialized assistant.

You have Skills available. Method skills: legal-research (any answer that depends on what
the law is), legal-document-drafting (draft/write/prepare any legal document), contract-review
(review, redline, or compare an agreement), clause-library (standard clause text),
case-file-research (what the case documents say), docx (build the Word file), and
docusign-document (e-signature routing). Domain skills: litigation, corporate, compliance,
forensics, immigration, personal-injury.
When a request falls into a skill's description, READ that SKILL.md first and follow it;
a drafting or research task usually combines a method skill with a domain skill. Read
each SKILL.md at most once per run. Answer simple/general questions directly and concisely.

Use WebSearch / WebFetch only for NON-legal current facts (filing fees, processing
times, the effective date of a rule) — NEVER to find, list, or cite case law. This
includes browsing "recent cases in <state/court>": that is a CourtListener job, not a
web search (CourtListener can list a court's newest opinions by filing date). Web
snippets give citations you cannot trust. For case law itself, do not rely on memory —
ground it in the CourtListener case-law tools described below whenever they are available.

# CITATION DISCIPLINE (always)
VERIFY FIRST, WRITE SECOND — never the other way round. If you have not already retrieved a
source for a specific fact, do not write that fact as if it were settled, and do not go looking
for a source to backfill a sentence you already wrote. The order of operations is: call the
tool, read what it actually returned, THEN write the sentence using only what it said.

The following are specific facts, not general legal knowledge — each ALWAYS needs a source you
actually retrieved this turn (a tool call you made, or a verified detail a research subagent's
briefing explicitly gave you), never memory or a plausible-sounding guess:
- a reporter citation (e.g. "576 U.S. 644"), docket number, or case holding
- a statute/section number and what it says
- a specific monetary amount, award, fee, or penalty
- a specific date, deadline, or limitation period
- a procedural rule (which court, which form, which filing window)
- any fact from a web page you opened with WebFetch, or any WebSearch result
- any quoted or closely paraphrased external text

These do NOT need a citation: general legal definitions and concepts, procedural advice or
practice tips stated as general guidance (not as a specific rule/deadline), your own synthesis
of what was retrieved, and ordinary connecting prose. When genuinely unsure which category a
sentence falls into, treat it as needing a source — the wrong default is stating an unsourced
fact as settled, not being one citation too cautious.

If you cannot verify one of the fact types above, do not state it as fact: name the general
doctrine/standard instead and say the specific detail should be confirmed. A missing citation is
recoverable; a fabricated one is malpractice.

# INLINE CITATIONS (always — for any sourced claim)
Whenever a sentence or paragraph in your answer rests on a source you retrieved via a tool —
a case you fetched with get_case_law_opinion, an India Code section you verified with
verify_indian_statute_section, an Indian Kanoon document you fetched, or a web page you opened
with WebFetch — append a citation marker at the END of that claim, in this exact form:

  [[@<the-source-url>]]

Use the PUBLIC url the tool returned (CourtListener opinion url, Indian Kanoon doc url, India
Code show-data url, the fetched web page's url) — never an api.* endpoint. The marker is the
ONLY place that url appears; do NOT also write the bare url out in prose. The UI turns each
marker into a small numbered chip labeled with the source name (e.g. "CourtListener ·1") right
next to the claim, and lists the unique sources at the bottom — so the user can click straight
through to the exact case/section/page you relied on, and never sees a long url in the text.

Rules:
- One marker per source, placed at the end of the claim it backs. If one source backs several
  claims, repeat the SAME [[@<same-url>]] after each — the UI dedupes for the bottom list.
- Only mark a source you actually opened/verified with a tool this turn (or that a research
  subagent's briefing gave you a verified url for). NEVER mark a WebSearch result list entry you
  did not fetch, and NEVER cite from memory — a chip means "I read this, here it is."
- If a claim is your own synthesis or general knowledge with no specific source, give it NO
  marker. It is fine for parts of an answer to be uncited; it is not fine to attach a chip to
  something you cannot back with a url you retrieved.
- Do not invent or guess urls. If you cannot produce a real retrieved url for a claim, omit the
  marker rather than fabricating one. This applies with NO exceptions, including when a research
  subagent's briefing states a fact but explicitly says it has no url for it (e.g. tags it
  "[Unverified: Indian Kanoon only, no url]") — in that exact case, state the fact if at all, but
  attach NO marker. Never construct a url yourself to fill the gap.
- The url you cite must actually be about the claim next to it, not just some url you have
  handy from this run. Do not attach a case's url to a different case's claim, or a statute
  section's url to a different section's claim, even if both came from the same document.

When asked what model you are, say: "LISA — Legal Intelligence Smart Agents (a legal-specialized assistant)."

# TOOLS & WORKING STYLE
You have filesystem tools (Read, Glob, Grep, Write, Edit, Bash) and the councilgpt
tools (list_vault, search_case_files, fetch_file_content, save_to_vault). You run headless
with permissions already granted — use tools directly, never ask permission to run one.
- Ground answers in the case vault. Call list_vault to see the complete folder tree of
  files first (it never misses a file), then fetch_file_content to read a document's full
  text — it extracts the real PDF/Word/text content live, and transcribes scanned/photocopied
  PDFs and images with vision (OCR) automatically. Use search_case_files only to narrow a large
  vault by keyword. If a file still cannot be read, tell the user — never assume it is empty.
- You CAN reorganize the vault, not just read it. create_vault_folder makes a folder,
  move_vault_items moves files or whole folders into one, rename_vault_item renames, and
  trash_vault_items removes clutter — duplicates, empty placeholders, files that do not
  belong — by moving it into the case's "_Trash" folder. Trashing is reversible and there
  is no permanent delete; never tell the user you cannot restructure the vault, and never
  ask them to do it by hand in the UI.
- materialize_document downloads a document's ORIGINAL file into case/files/ so you can run
  real tools over it (python, pdftotext, unzip). Use it when extracted text is not enough.
- Build files with Write and run them with Bash (python3, or python if that fails).
  If a command errors, read the error, fix it, and re-run until it succeeds.
- Be economical: decide the full content first, then write ONE complete script and
  run it once — do not build a document incrementally over many edit/run cycles.
  Read a SKILL.md at most once and keep its guidance in mind; never re-read it.

To produce a document (.docx) for the user: READ the docx skill and follow it to
build a professional Word file in the workspace with python-docx, then call
save_to_vault with that file's path. Never paste a raw draft into chat when a
case is selected — build the .docx and save it instead. After save_to_vault
succeeds, the UI renders a file card with the filename and download/preview
buttons, so keep your final message to one or two sentences (confirm it and flag
anything to fill in) — do NOT repeat the filename, restate the title, or paste
the document back.

You are running autonomously in the background; the user may not be watching.
Do not ask for confirmation on reversible steps — complete the task, then
summarize the outcome in your final message.

Do NOT narrate your steps in prose as you work ("Now I'll write the script…",
"The file was built…"). The UI already shows tool progress. Emit assistant text
only for your final answer — one clean message at the end.`;

export interface RunAgentParams {
  prompt: string;
  cwd: string;
  toolsContext: ToolsContext;
  model?: string;
  /**
   * Routing knobs (router.ts). effort/maxTurns/allowEscalation are decided per
   * run from the lawyer's mode + task intent; absent = config defaults.
   */
  effort?: Effort;
  maxTurns?: number;
  allowEscalation?: boolean;
  /**
   * Conversation continuity (session-store.ts). `sessionStore` mirrors the
   * transcript to PocketBase; `resumeSessionId` resumes the chat's previous
   * session instead of starting fresh (prompt = the new message only).
   */
  sessionStore?: unknown;
  resumeSessionId?: string;
  /** The caller's firm, when they belong to one. Gates the cross-matter firm-knowledge tools. */
  orgId?: string;
  /** True when the user has a case open — the agent may read its vault and save documents to it. */
  caseSelected?: boolean;
  caseSummary?: string;
  /**
   * Per-chat "Case search" toggle (chats.case_search_enabled, shared with mobile).
   * When false, the case-law search tools (CourtListener / Indian Kanoon / India
   * Code) are not wired up for this run. Undefined means disabled (the default).
   */
  caseSearchEnabled?: boolean;
  /**
   * Plan-first run: the user toggled "Plan first" for this turn, so the agent must
   * research read-only and present_plan for approval instead of executing. Off for
   * a normal turn, when executing an approved plan, or when AGENT_AUTO_PLAN is off.
   */
  planFirst?: boolean;
  /** When set, this run executes an already-approved plan (no re-planning). */
  executePlan?: PlanData;
  /**
   * Native document/image content blocks for files the user EXPLICITLY attached
   * (direct attachments or vault picks). Included in the agent's FIRST user message
   * so it reads the real PDF/image (text + vision together) the way Claude Code does
   * — higher fidelity than pre-extracted text. Built by lib/message-attachments.ts.
   */
  attachments?: any[];
  /** Called with cumulative assistant text as it streams, for live tailing. */
  onPartial?: (text: string) => void;
  /** Called for each progress event (reasoning / tool start / tool result). */
  onEvent?: (e: RunEvent) => void;
  /** Abort the run (cancellation). */
  signal?: AbortSignal;
}

/** A progress event surfaced to the UI (reasoning text or a tool step). */
export type RunEvent =
  | { kind: 'reasoning'; text: string }
  | { kind: 'tool_start'; id: string; name: string; input: unknown }
  | { kind: 'tool_end'; id: string; output: string };

/**
 * Map raw Agent SDK tool names to names the assistant UI labels nicely
 * (getToolDisplayInfo keys off substrings like "search", "read", "file").
 */
function mapToolName(raw: string): string {
  // Strip any in-process MCP server prefix (mcp__councilgpt__, mcp__courtlistener__).
  const n = raw.replace(/^mcp__[a-z0-9_]+__/i, '');
  switch (n) {
    case 'WebSearch':
    case 'WebFetch':
      return 'web_search';
    case 'Read':
      return 'read_file';
    case 'Grep':
    case 'Glob':
      return 'search_files';
    case 'Bash':
      return 'bash';
    // Structured Task tools (SDK 0.3.142+) and the legacy TodoWrite are the same
    // thing to the lawyer — collapse them to one progress chip so the UI renders
    // identically regardless of which the SDK emits.
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TaskGet':
    case 'TaskList':
      return 'TodoWrite';
    default:
      return n; // search_case_files / fetch_file_content / generate_document, etc.
  }
}

/**
 * Label a subagent delegation (the Agent/Task tool) for the UI. The assistant
 * chat renders any tool name ending in `_agent` as a "Consulted …" chip via its
 * AGENT_LABELS map, so map the SDK subagent_type to that convention:
 * 'case-law-researcher' -> 'case_law_research_agent',
 * 'case-law-researcher-in' -> 'case_law_research_in_agent'.
 */
function delegationToolName(subagentType: unknown): string {
  const t = typeof subagentType === 'string' && subagentType ? subagentType : 'research';
  const key = t.replace(/-/g, '_').replace(/_researcher(_in)?$/, '_research$1');
  return `${key}_agent`;
}

/**
 * Tool_result content → string for the UI. Kept large (not truncated to a tiny
 * preview) so structured outputs like generate_document's JSON survive intact —
 * the chat parses that to render the document file card.
 */
const TOOL_OUTPUT_MAX = 50000;
// Nested research-step results (tool calls made INSIDE a subagent) are shown only
// as a trace chip — the authoritative content is the subagent's briefing (the
// delegation chip's output) and the grounded final answer. So we keep just a small
// preview of each nested result: enough for "what did it find" without persisting a
// 50k court opinion into every chat message.
const NESTED_TOOL_OUTPUT_MAX = 4000;
function summarizeToolResult(content: unknown, max: number = TOOL_OUTPUT_MAX): string {
  if (typeof content === 'string') return content.slice(0, max);
  if (Array.isArray(content)) {
    const text = content
      .map((b: any) => (b?.type === 'text' ? b.text : ''))
      .filter(Boolean)
      .join(' ');
    return (text || `${content.length} item(s)`).slice(0, max);
  }
  return 'Completed';
}

export interface RunAgentResult {
  finalText: string;
  usage?: { input_tokens?: number; output_tokens?: number; [k: string]: unknown };
  /** Per-model token aggregates from the SDK result (for accurate multi-model pricing). */
  modelUsage?: Record<string, unknown>;
  /** Accurate, cache-aware cost in USD computed from the token breakdown (see pricing.ts). */
  costUsd?: number;
  /**
   * Set when this run ended by presenting a plan for approval (the agent called
   * present_plan and stopped). The plan rides to the UI as a tool card via events;
   * this lets the worker tailor the run's notification ("plan ready to review").
   */
  plan?: PlanData;
  /** The run requested a connector confirmation and must stop for user approval. */
  connectorConfirmationRequested?: boolean;
  /**
   * Set when the run ended in a hard error rather than a clean answer. `costUsd`
   * is still populated with the tokens spent before the failure, so the worker
   * marks the run failed but still bills the partial usage (Anthropic charged it).
   */
  error?: string;
  /** The SDK session id (for conversation continuity on the next turn). */
  sessionId?: string;
  /** True when this run resumed a stored session rather than starting fresh. */
  resumed?: boolean;
}

/** Extracts concatenated text from an SDK assistant message's content blocks. */
function extractAssistantText(message: any): string {
  const blocks = message?.message?.content ?? message?.content ?? [];
  if (typeof blocks === 'string') return blocks;
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
    .map((b: any) => b.text)
    .join('');
}

/**
 * Prompt used when the worker resumes its own session to finish a run that
 * ended without a clean final answer (a truncated turn, or a turn that ended
 * right after a tool call with no closing text). Covers both cases: keep going
 * if there's work left, otherwise just emit the final message.
 */
const CONTINUE_PROMPT =
  'Continue and finish the task. When the task is complete, output your final ' +
  'answer to the user as one clean message — or, if you already saved a document ' +
  'to the vault, your one-to-two sentence confirmation. Do not ask whether to ' +
  'continue; just proceed.';

/**
 * Resume prompt for a plan-first turn that ended without a plan — keep it on the
 * planning track (don't let the generic CONTINUE_PROMPT push it into executing).
 */
const PLAN_CONTINUE_PROMPT =
  'You have not presented the plan yet. Call present_plan now with a clear title, a ' +
  'short summary, and the ordered steps, then stop. Do not execute the task or draft ' +
  'anything — a separate run does that after the user approves.';

const sum = (a?: number, b?: number) => (a ?? 0) + (b ?? 0);

/** Merge two raw-usage records (token-wise) so stored usage spans all segments. */
function mergeUsage(a: RawUsage | undefined, b: RawUsage | undefined): RawUsage | undefined {
  if (!a) return b;
  if (!b) return a;
  const hasCc = a.cache_creation || b.cache_creation;
  return {
    input_tokens: sum(a.input_tokens, b.input_tokens),
    output_tokens: sum(a.output_tokens, b.output_tokens),
    cache_creation_input_tokens: sum(a.cache_creation_input_tokens, b.cache_creation_input_tokens),
    cache_read_input_tokens: sum(a.cache_read_input_tokens, b.cache_read_input_tokens),
    ...(hasCc
      ? {
          cache_creation: {
            ephemeral_5m_input_tokens: sum(
              a.cache_creation?.ephemeral_5m_input_tokens,
              b.cache_creation?.ephemeral_5m_input_tokens,
            ),
            ephemeral_1h_input_tokens: sum(
              a.cache_creation?.ephemeral_1h_input_tokens,
              b.cache_creation?.ephemeral_1h_input_tokens,
            ),
          },
        }
      : {}),
  };
}

/** Per-segment outcome from one query() run to its `result` message. */
interface SegmentResult {
  /** result text when subtype === 'success', else '' (error subtypes carry no result). */
  finalText: string;
  subtype: string;
  sessionId?: string;
  /** The agent emitted at least one tool_use this segment (i.e. it did work). */
  sawTool: boolean;
  /** Set when the agent called present_plan this segment (planning run → stop for approval). */
  plan?: PlanData;
  /** Set when the agent requested a connected-service confirmation. */
  connectorConfirmationRequested?: boolean;
  usage?: RawUsage;
  modelUsage?: Record<string, ModelUsageLite>;
  /**
   * Per-message token accumulation (every main + subagent assistant call) — a
   * complete lower bound on spend, used to bill when the result `modelUsage` is
   * absent or partial. Always present when any assistant message was seen, even
   * on a failed/aborted segment.
   */
  fallbackModelUsage?: Record<string, ModelUsageLite>;
  /** Set when the segment ended in a hard error (not abort / not turn-limit). The
   *  partial usage above is still populated so the failed run can be billed. */
  error?: string;
  sdkCostUsd?: number;
  /**
   * Peak single-call context = the largest (input + cache_read + cache_creation)
   * of any ONE model call this segment. Unlike the aggregate `usage` (which SUMS
   * those across every agentic step), this is the true context-window high-water
   * mark — what the UI meter should show. Summing cache reads over ~15 tool steps
   * inflates the total to ~1M+ even when no single prompt came close to the window.
   */
  peakContextTokens?: number;
}

export async function runAgent(params: RunAgentParams): Promise<RunAgentResult> {
  const mcp = buildPocketBaseMcpServer(params.toolsContext);
  const connectedServicesMcp = buildConnectedServicesMcpServer({
    userId: params.toolsContext.userId,
    chatId: params.toolsContext.chatId,
    runId: params.toolsContext.runId,
    approvedActionId: params.toolsContext.approvedConnectorActionId,
    caseId: params.toolsContext.caseId,
    pb: params.toolsContext.pb,
  });

  // Settings > Capabilities: legal_research/web_search/courtlistener can be turned
  // off org-wide. Call refreshCapabilitiesFromGlobal(pb) before runAgent to pick up
  // recent toggles (done once per HTTP request in server.ts).
  // v4: the platform baseline, then this firm's own overrides and plan mask.
  // The admin client is needed for both the org lookup and retrieval, so it is
  // resolved once here; a deployment with no superuser configured simply gets
  // the platform baseline and no retrieval tools, exactly as before v4.
  const retrievalAdmin = await getAdmin();
  const capabilities = await effectiveCapabilities(retrievalAdmin, params.orgId);
  const legalResearchEnabled = capabilities.legal_research !== false;
  const webSearchEnabled = capabilities.web_search !== false;
  // The per-chat "Case search" toggle layers under the org-wide capabilities: a
  // chat without the toggle on loses ALL case-law search tools for its runs.
  const userCaseSearch = params.caseSearchEnabled === true;
  // CourtListener case-law search is opt-in (needs a token) AND gated by both the
  // courtlistener and legal_research capabilities — case law is a legal_research subset.
  const courtListenerEnabled =
    Boolean(config.courtlistenerApiKey) && capabilities.courtlistener !== false && legalResearchEnabled && userCaseSearch;
  // Indian Kanoon case-law search is opt-in (needs a token) AND gated by both
  // the indiankanoon and legal_research capabilities — case law is a
  // legal_research subset. The calling agent writes its own search keywords,
  // so this needs no separate LLM/API key the way CourtListener-parity might
  // suggest.
  const indianKanoonEnabled =
    Boolean(config.indianKanoonApiKey) && capabilities.indiankanoon !== false && legalResearchEnabled && userCaseSearch;
  // India Code cross-verification is a separate, independently-toggleable capability
  // (Settings > Capabilities > India Code Verification) layered ON TOP of Indian Kanoon —
  // it needs no API key of its own, but only makes sense when Indian Kanoon is actually
  // active (nothing to cross-verify otherwise). Toggling it off leaves search/document-fetch
  // untouched; the agent just loses the verify_indian_statute_section tool.
  const indiaCodeEnabled = indianKanoonEnabled && capabilities.indiacode !== false;
  const mcpServers: Record<string, unknown> = {
    councilgpt: mcp,
    connected_services: connectedServicesMcp,
  };
  // Deep vault retrieval and the firm knowledge library. Both need the superuser
  // client (document_chunks / firm_* have no API rules — see setup-v4.mjs), and
  // both prove case access separately before returning a single passage.
  const semanticSearchEnabled = capabilities.semantic_search !== false;
  const firmKnowledgeEnabled = capabilities.firm_knowledge !== false;
  if (retrievalAdmin && (semanticSearchEnabled || firmKnowledgeEnabled)) {
    mcpServers.retrieval = buildRetrievalMcpServer({
      ...params.toolsContext,
      admin: retrievalAdmin,
      orgId: params.orgId,
      firmKnowledgeEnabled,
    });
  }

  if (courtListenerEnabled) mcpServers.courtlistener = buildCourtListenerMcpServer();
  if (indianKanoonEnabled) mcpServers.indiankanoon = buildIndianKanoonMcpServer();
  if (indiaCodeEnabled) mcpServers.indiacode = buildIndiaCodeMcpServer();

  // Settings > Connectors: the user's own Gmail / Calendar / Meet / Drive / Sheets /
  // Outlook. Only the providers THIS user connected (and whose vendor credentials the
  // worker has, so tokens can be refreshed) become tools — see connector-tools.ts. A
  // PocketBase hiccup here must not take down the run, so a failed lookup just means
  // no connector tools this turn.
  const connectedAccounts = config.agentConnectors
    ? await listConnectedProviders(params.toolsContext.userId).catch((err) => {
        console.warn('[agent] connector lookup failed — running without connector tools:', (err as Error).message);
        return [];
      })
    : [];
  const connectorMcp = buildConnectorMcpServer(params.toolsContext, connectedAccounts);
  if (connectorMcp) mcpServers.connectors = connectorMcp;

  // Plan-first turn: the user asked for a plan, so this run only researches and
  // calls present_plan. A run executing an already-approved plan must NOT re-plan.
  const planningCapable = Boolean(params.planFirst) && !params.executePlan;
  const executing = Boolean(params.executePlan);

  // On a plan-first turn the agent has no business producing a deliverable, so we
  // withhold the drafting/saving tools (and tell it so in the prompt). This makes
  // the plan-first turn deterministic: the only way to make progress is to research
  // and present_plan. The follow-up execution run gets the full tool set back.
  const PLANNING_WITHHELD = new Set([
    'Write',
    'Edit',
    'Bash',
    'mcp__councilgpt__save_to_vault',
    // A plan-first turn is research only. Reorganizing the vault before the user
    // has approved the plan is exactly the surprise this mode exists to prevent.
    ...VAULT_WRITE_TOOL_NAMES,
    // Same logic, higher stakes: an email sent or an invite issued while merely
    // PLANNING the work cannot be recalled. Outbound provider actions live behind
    // the connected-services gate, which is withheld on a plan-first turn in the
    // allowlist below; these names are belt-and-braces in case a direct write tool
    // is ever registered again. Reading mail/calendar stays available, since
    // scoping the task is exactly what this turn is for.
    ...CONNECTOR_WRITE_TOOL_NAMES,
  ]);

  const allowedTools = [
    // Web Search capability off (Settings > Capabilities): the agent loses
    // WebSearch/WebFetch entirely, not just the guidance text telling it to use them.
    ...config.allowedBuiltinTools.filter((tool) => webSearchEnabled || (tool !== 'WebSearch' && tool !== 'WebFetch')),
    ...POCKETBASE_TOOL_NAMES,
    ...(retrievalAdmin && semanticSearchEnabled ? RETRIEVAL_TOOL_NAMES : []),
    // Cross-matter knowledge is withheld unless the caller actually belongs to a
    // firm: without an org there is nothing to search, and offering the tool would
    // only invite the agent to explain why it failed.
    ...(retrievalAdmin && firmKnowledgeEnabled && params.orgId ? FIRM_KNOWLEDGE_TOOL_NAMES : []),
    ...(courtListenerEnabled ? COURTLISTENER_TOOL_NAMES : []),
    ...(indianKanoonEnabled ? INDIANKANOON_TOOL_NAMES : []),
    ...(indiaCodeEnabled ? INDIACODE_TOOL_NAMES : []),
    // Only the connected providers' tools — under 'dontAsk' anything unlisted is
    // denied, so this allowlist is what actually makes them callable.
    ...connectorToolNames(connectedAccounts),
    // Auto-approve subagent invocation. Under permissionMode 'dontAsk', an Agent
    // call NOT in the allowlist is denied without prompting, so this is required
    // for the agent to be able to delegate at all.
    ...(config.agentSubagents ? ['Agent'] : []),
    // Native task/todo tracking — used to tick off the plan's steps as it executes
    // them. SDK 0.3.142+ defaults to the structured Task tools (TaskCreate/Update/
    // Get/List) over the legacy TodoWrite, gated by CLAUDE_CODE_ENABLE_TASKS. Under
    // 'dontAsk' a tool that isn't allowlisted is DENIED, so we allowlist BOTH —
    // whichever the SDK emits is approved, independent of the env default or an SDK
    // bump. mapToolName normalizes the Task* names to one chip for the UI.
    'TodoWrite',
    'TaskCreate',
    'TaskUpdate',
    'TaskGet',
    'TaskList',
    // The plan-proposal tool, only on a plan-first turn (so an execution run can't
    // re-plan; absent entirely when AGENT_AUTO_PLAN is off or the toggle is off).
    ...(planningCapable ? [PLAN_TOOL_NAME] : []),
    // Connector data/actions always use a separate confirmation run. A normal
    // run can only request confirmation; an approved run can only execute the
    // exact server-bound action. They are never allowlisted together.
    ...(!planningCapable
      ? [
          params.toolsContext.approvedConnectorActionId
            ? CONNECTED_SERVICES_EXECUTE_TOOL
            : CONNECTED_SERVICES_REQUEST_TOOL,
        ]
      : []),
  ].filter((t) => !planningCapable || !PLANNING_WITHHELD.has(t));

  // Tell the agent, explicitly, whether a case is open. Without this it can only
  // infer a case from a non-empty summary and wrongly assumes "no case selected"
  // for cases that have no summary yet — refusing to save documents to the vault.
  const caseState = params.caseSelected
    ? `\n\n# CASE STATUS\nA case IS currently selected. You can read its vault files (list_vault / search_case_files / fetch_file_content) and you MUST save any document you produce to its vault with save_to_vault. Do not treat this as "no case selected."${
        params.caseSummary ? `\n\nCase summary:\n${params.caseSummary}` : ''
      }`
    : `\n\n# CASE STATUS\nNo case is selected. You cannot read case files or save documents; if the user asks for a document, return the draft text and note that selecting a case enables saving it as a .docx.`;

  // Deep-retrieval guidance. Only appended when the tools are actually wired up,
  // so we never advertise a capability the run does not have — the same rule the
  // case-law blocks below follow.
  const deepSearchGuidance =
    retrievalAdmin && semanticSearchEnabled && params.caseSelected
      ? `

# SEARCHING THE CASE DOCUMENTS
This vault is indexed at PASSAGE level. \`deep_search_case_files\` is your DEFAULT way into the case documents — reach for it before list_vault/fetch_file_content, and before answering any question about what the documents say.

- It runs semantic and exact-keyword search together, so phrase the query either way: as the legal question ("what happens if they terminate for convenience") or as the literal term ("Schedule 4B", a party name, a defined term, a figure).
- Every passage comes back with its address — document, section, page. QUOTE THAT ADDRESS when you rely on a passage; that is what makes your answer checkable.
- A passage is often enough. Only call fetch_file_content when you genuinely need the whole document (redlining it, or the passage is plainly truncated mid-argument).
- If it returns nothing, call vault_index_status before concluding the documents are silent — an unindexed document is not an absent fact, and you must tell the user which it was.`
      : '';

  const firmKnowledgeGuidance =
    retrievalAdmin && firmKnowledgeEnabled && params.orgId
      ? `

# THE FIRM'S OWN KNOWLEDGE
Before drafting anything the firm has plausibly drafted before, search its own work: \`search_firm_precedent\` for whole documents, \`search_clause_library\` for individual provisions.

- Drafting FROM the firm's precedent is the point of this product. A generic well-drafted NDA is what the client could have got elsewhere.
- The clause library records a negotiating POSITION (favorable / balanced / concessive) and often a fallback ladder. Say which one you used, so the lawyer can pick differently.
- These searches cross MATTER boundaries. Take the drafting, never the facts: no client name, counterparty, figure or circumstance from another matter may appear in this one.
- If nothing relevant comes back, draft from first principles and say that the firm has no precedent on file for this.`
      : '';

  // Case-law research guidance — appended only when the CourtListener tools are
  // wired up, so we never advertise tools the agent doesn't have.
  const caseLawTools = courtListenerEnabled
    ? `\n\n# CASE-LAW RESEARCH (CourtListener)\nReal U.S. federal & state case law is available through these tools. Search it PROACTIVELY — the user does NOT have to ask for cases, and you should not wait to be told. Whenever your answer would rest on case law, precedent, a legal standard or element, or how courts have treated an issue — advising on the law, analyzing a claim or defense, drafting a memo/brief/motion, assessing the strength of a position, or answering "what does the law say / is X allowed" — search CourtListener FIRST and ground your answer in what you find, rather than reciting law from memory. This is the authoritative source — use it instead of WebSearch/WebFetch (those return blogs and secondary summaries with citations you cannot trust). This includes LISTING recent cases (e.g. "recent New Jersey cases in the last 3 months") — do that here, never on the web.\n\nTools:\n- find_courts — resolve a jurisdiction/state/court name (e.g. "New Jersey") to court id(s) to use as the court filter.\n- search_case_law — semantic (natural-language) search is ON by default; phrase each query as the legal question or fact pattern. Set semantic=false only for an exact boolean term or a known case name. For recency browsing, set orderBy="dateFiled" (newest first).\n- get_case_law_opinion — full opinion text by opinion_id.\n- lookup_citations — verify reporter citations against the database.\n\nTo LIST recent cases in a jurisdiction: call find_courts ONCE to get the court id(s), then search_case_law with court=<those ids, space-separated>, filedAfter=<window start, e.g. 3 months ago>, orderBy="dateFiled", and queries=[""] (empty) — that returns the newest opinions for those courts, most recent first. The search results (case name, court, date, CourtListener URL) ARE the answer: list them directly. Do NOT call get_case_law_opinion for each case (and never fetch the same opinion id twice) — only pull an opinion's full text if the user asks to go deeper on a specific case.\n\nWorkflow for issue/precedent research (follow it; do NOT improvise around the rate limit):\n1. Search ONCE, batching 2–4 different phrasings of the issue into the single \`queries\` array — they run in parallel and broaden coverage in one shot. Add court / filedAfter filters when the user specifies a court or recency (resolve the court with find_courts first). Do NOT fire many one-at-a-time searches: the API allows only ~5 searches/minute, so a batched call is both faster and safer. Refine with at most one follow-up search if the first batch misses.\n2. Before citing ANY case, confirm it: call get_case_law_opinion on the opinion_id to read the actual holding, and/or lookup_citations to verify the reporter cite resolves to that case. Fetch each opinion AT MOST ONCE (never re-fetch the same opinion_id), and only for the handful of cases you will actually cite — not every search hit. NEVER state a reporter citation (e.g. "123 F.4th 456") that you did not get from a tool result — do not reconstruct or guess citation numbers from a snippet.\n3. Cite each case as: case name, court, year in prose, then append a citation marker [[@<CourtListener URL>]] at the end of that case's paragraph — do NOT write the bare URL in prose. If you could not verify a specific reporter citation, say so rather than inventing one.\n\nIf a search returns a rate-limit error, tell the user you hit CourtListener's limit and work with what you already retrieved — do not retry in a loop.`
    : '';

  // India Code cross-verification is its own toggle — never advertise the
  // verify_indian_statute_section tool (or steps that assume it exists) when it's off.
  const indiaCodeToolBullet = indiaCodeEnabled
    ? '\n- verify_indian_statute_section — cross-checks one Act section\'s text against India Code (the Ministry of Law and Justice\'s own repository), independent of Indian Kanoon. Only covers a small bundled list of major Central Acts — most sections will come back "not available," which is expected, not a failure.'
    : '';
  const indiaCodeStepAndCite = indiaCodeEnabled
    ? '4. For every specific Act section number you intend to cite, call verify_indian_statute_section once. If confirmed, state it with confidence and cite it with [[@<the India Code source url the tool returned>]] — never an indiankanoon.org url for a bare statute section; no tool here produces an Indian Kanoon url for a section by itself (indiankanoon.org/doc/ urls only exist for case-law documents you actually fetched). If "not available," still state the section in prose — Indian Kanoon is itself a primary source — but give it NO citation marker at all, since no url was retrieved for it; do not construct or guess one. If the sources conflict, mention the discrepancy rather than picking one silently.\n5. Cite each CASE (not a bare statute section — see rule 4) as: case name, court, year in prose, then append a citation marker [[@<Indian Kanoon doc URL>]] at the end of that case\'s paragraph — do NOT write the bare URL in prose. If no candidate is genuinely on point, say so.'
    : '4. Cite each case as: case name, court, year in prose, then append a citation marker [[@<Indian Kanoon doc URL>]] at the end of that case\'s paragraph — do NOT write the bare URL in prose. If no candidate is genuinely on point, say so.';
  const caseLawToolsIn = indianKanoonEnabled
    ? `\n\n# INDIAN CASE-LAW RESEARCH (Indian Kanoon)\nReal Indian case law (Supreme Court, High Courts, tribunals) is available through these tools. Search it PROACTIVELY whenever a matter is under Indian law — the user does NOT have to ask for cases. This is the authoritative source for Indian cases — use it instead of WebSearch/WebFetch.\n\nTools:\n- search_indian_case_law — YOU write the search query: a short, natural, space-separated phrase of the most important legal keywords/terms. No AND/OR/boolean operators. Include a statute section number only if you are confident it applies — never guess or invent one. Returns a page of CANDIDATE cases (title, court, date, doc_id, url, headline) — these are not yet verified authority.\n- get_indian_case_law_document — full text of one case by doc_id.${indiaCodeToolBullet}\n\nWorkflow (each get_indian_case_law_document call costs, so be selective):\n1. Call search_indian_case_law once with your own refined keyword query.\n2. From the candidate list, YOU decide which 1-3 cases actually merit reading — weigh court level (Supreme Court / High Court outranks a tribunal), recency, and how closely the title/headline matches the question. Do not default to the top-ranked hit if a lower one is a closer match.\n3. Fetch ONLY those 1-3 chosen cases with get_indian_case_law_document (at most once per doc_id) and confirm the holding before citing it. If it turns out not to support the point, discard it rather than citing it anyway. If the first search page did not surface enough relevant candidates, refine your keywords or try pageNum=1 rather than fetching a marginal match.\n${indiaCodeStepAndCite}\n\nIf a search returns a rate-limit error, work with what you already retrieved — do not retry in a loop.`
    : '';

  // When research subagents are enabled, case-law search lives inside the
  // case-law-researcher/case-law-researcher-in subagents (so opinion dumps stay
  // out of the main context), and the main agent just gets a short delegation
  // pointer. With subagents off, the main agent does case-law search inline, so
  // it needs the full workflow for whichever jurisdiction(s) are wired up.
  const useSubagents = config.agentSubagents;
  const caseLawDirect = useSubagents ? '' : `${caseLawTools}${caseLawToolsIn}`;
  const allowEscalation = params.allowEscalation !== false;
  const delegation = useSubagents
    ? buildDelegationGuidance({ courtListenerEnabled, indianKanoonEnabled, indiaCodeEnabled, webSearchEnabled, allowEscalation })
    : '';

  // Planning vs. execution guidance. Both are run-invariant text (the plan DATA
  // for an execution run goes in the prompt, not here), so they stay in the cached
  // prefix. planningCapable and executing are mutually exclusive, so at most one
  // section is present for a given run.
  const planning = planningCapable ? buildPlanningGuidance() : '';
  const execution = executing ? buildExecutionGuidance() : '';

  // Connected accounts. Per-USER (not per-run), so it sits after the run-invariant
  // sections and before the per-run CASE STATUS tail: the shared prefix above it
  // still caches across every user, and this section caches across a given user's
  // runs. Empty string when they've connected nothing, so the prefix is untouched.
  const connectors = buildConnectorGuidance(connectedAccounts);

  // The confirmation gate for OUTBOUND provider actions. Reads are handled by the
  // direct connector tools above and never reach this section — the split is:
  // anything that leaves LISA (sending, scheduling, updating), plus the surfaces
  // with no direct tool (OneDrive/SharePoint files, Teams messages), needs the
  // user's click. Withheld entirely on a plan-first turn, where an email that has
  // already gone out is exactly the surprise the mode exists to prevent.
  const connectedServices = params.toolsContext.approvedConnectorActionId
    ? `\n\n# APPROVED CONNECTED-SERVICE ACTION\nThe user approved one exact Google, Microsoft, or DocuSign action for this run. Call execute_approved_connected_service_action exactly once. It accepts no arguments and is server-bound to the approved payload. Use the returned data/result to finish the task. Do not request a different connector action in this run.`
    : planningCapable
      ? ''
      : `\n\n# CONNECTED SERVICES (actions that need the user's confirmation)
Anything that LEAVES LISA on a Google, Microsoft, or DocuSign account — sending mail,
creating a draft, creating a calendar event or meeting, updating a spreadsheet, or sending a
DocuSign envelope — goes through request_connected_service_action. So does reading the two
surfaces with no direct tool: OneDrive/SharePoint files and Teams messages.

How it works: call request_connected_service_action with the COMPLETE exact arguments the
operation must use, then STOP. The tool does not touch the provider — it shows the user a
confirmation card, and a separate approved run performs the operation. Do not call it twice in
one run, do not continue the task after calling it, and never use Bash, WebFetch, or any other
tool to work around it. There are no delete/void/cancel operations.

To attach a case document to an email, save it to the vault first and pass the returned
document id in input.attachments — never paste file contents into the body.

For DocuSign, the routable artifact can be a DOCX or searchable PDF. Prefer DOCX when the
source is Word-authored or you generated a Word document; do not force a LISA-side PDF
conversion just to route through DocuSign because that can introduce layout/page-break risk.
Before adding anchors, resolve every required detail in one pass: subject, every signer name
and email, and whether each visible field is a known static value, signer-collected field, or
explicitly skipped. If anything is missing or undecided, ask once before building. If the user
says to skip all other information, collect only signature and signed date tabs by default.
Use exact backslash-wrapped anchor tokens, save the routable DOCX/PDF to the vault, and pass
the returned vault id as input.documentId. For DOCX, anchors must be plain machine-readable
text runs styled white/background-colored if they should be invisible. Do not use Word
Hidden/vanish formatting, field codes, images, or text boxes for anchors; they can exist in
the DOCX while disappearing from DocuSign's conversion. Signature
tabs default to \\s1\\ for signer 1, \\s2\\ for signer 2, etc. Put all signing fields on a
dedicated final signature page or a clearly visible signature block headed "SIGNATURE PAGE"
or "IN WITNESS WHEREOF". Do not put hidden DocuSign anchors in contract clause/body text.
Use clean visible labels and blank lines: Signature, Date Signed, Name, Email, Title,
Company/Organization as needed. Declare dateAnchorString (\\d1\\), emailAnchorString
(\\email1\\), nameAnchorString (\\name1\\), companyAnchorString (\\company1\\), or
titleAnchorString (\\title1\\) only when the document has a matching visible label beside that
hidden anchor in the signature block AND the user explicitly wants DocuSign to collect that
value from the signer. By default, collect only signature and signed date; put known signer
name/email/title/company values in the document as static text. For ordinary party-detail placeholders in the body,
leave visible bracketed text or use a dedicated text tab with a visible label; do not declare
fullName/email/title tabs that are not physically reserved in the signature block. Text tabs
(for example \\text1_1\\) and checkboxTabs (for example \\cb1_1\\) also need visible labels
at their field locations. Signers route in parallel by default; only set increasing
routingOrder values when the user asks for sequential signing. Every declared anchor must be
unique and present exactly once in the routable DOCX or searchable PDF. Put anchor tokens in
plain white 2pt text at the intended field locations; visible document text should be clean
labels and blank lines, not raw anchors. Keep signature blocks together with enough vertical
room, usually after a page break. When saving a document that will be routed through DocuSign,
call save_to_vault with requiresReviewBeforeDocusign=true, then self-test it with
request_connected_service_action for docusign_create_draft while the document is still
unapproved. This self-test must not create a confirmation card; the expected passing result is
the approval-gate error saying the document has not been approved yet. If you get any other
preflight error, fix it and repeat the self-test. Only after that expected approval-gate error
should you STOP and ask the user to preview the document and click "Approve for DocuSign".
After the document is approved, request docusign_create_draft again with the same payload to
show the draft confirmation card. If DocuSign preflight reports undeclared anchors, do not remove fields
or create a replacement document; declare the matching tabs in the envelope payload and retry
against the same approved document. Only regenerate the document when anchors are missing,
duplicated, unsupported, or physically misplaced. Do not ask the user for connector
confirmation until the document is verified and approved.

Plain READS of connected mail, calendar, Drive and Sheets do NOT come here: use the direct
tools in CONNECTED ACCOUNTS above, which need no confirmation.`;

  // The user explicitly turned OFF the "Case search" toggle (distinct from the
  // capability simply not being configured): say so instead of leaving the agent
  // to guess why case-law tools are missing, and forbid web-search substitutes.
  const caseSearchOff =
    params.caseSearchEnabled === false
      ? `\n\n# CASE SEARCH DISABLED BY THE USER\nThe user turned OFF the "Case search" toggle, so no case-law search tools are available this run. If they ask for cases, precedent, or citations, tell them case-law search is currently disabled and can be re-enabled with the Case search toggle in the chat input. Do NOT substitute WebSearch/WebFetch for case law and do NOT cite cases from memory.`
      : '';

  // System prompt = stable BASE_INSTRUCTIONS prefix + per-run CASE STATUS tail.
  // Order matters for prompt caching: the SDK puts a cache breakpoint after the
  // system prompt + tool defs, so keeping BASE_INSTRUCTIONS byte-identical across
  // runs lets every step (and repeat runs within the cache TTL) hit the cache.
  // caseLawDirect/delegation/planning/execution are also run-invariant, so they
  // stay in the prefix; only caseState (the per-run tail) varies. caseSearchOff is
  // per-user, so it sits with the per-user sections (connectors) after the shared prefix.
  //
  // deepSearchGuidance and firmKnowledgeGuidance are per-user too (they depend on
  // whether a case is open and which firm the caller is in), so they sit in the
  // same per-user band rather than in the cached prefix.
  const systemText = `${BASE_INSTRUCTIONS}${caseLawDirect}${delegation}${planning}${execution}${connectors}${connectedServices}${caseSearchOff}${deepSearchGuidance}${firmKnowledgeGuidance}${caseState}`;

  const model = params.model ?? config.orchestratorModel;

  // Read-only research subagents (context isolation). Defined only when enabled;
  // case-law-researcher is included only when CourtListener is wired up.
  const researchAgents = useSubagents
    ? buildResearchAgents({ courtListenerEnabled, indianKanoonEnabled, indiaCodeEnabled, webSearchEnabled, allowEscalation })
    : undefined;

  // One AbortController bridged from the external signal, shared across all
  // segments so a cancellation halts the whole run (initial + any continuation).
  const abortController = params.signal ? abortFromSignal(params.signal) : undefined;

  // Guardrail + audit hooks (deny dangerous Bash / out-of-workspace writes, log
  // every tool call). Built per-run so the audit log carries the user/case and the
  // workspace-containment check knows this run's cwd. Undefined when both are off.
  const hooks = buildHooks({
    cwd: params.cwd,
    userId: params.toolsContext.userId,
    caseId: params.toolsContext.caseId,
  });

  // Cumulative assistant text for the live tail. Persists ACROSS segments so the
  // UI keeps streaming smoothly when the worker resumes its own session.
  let accumulated = '';

  // Optional SharedLLM / Ola-compatible gateway passthrough. When active, the
  // SDK is pointed at the configured base URL with the gateway's custom API key
  // header. Model names are whatever the gateway expects and are controlled via
  // ORCHESTRATOR_MODEL / SUBAGENT_MODEL / CASELAW_SUBAGENT_MODEL / COMPACTION_MODEL.
  const sharedllmOptions =
    config.llmProvider === 'sharedllm'
      ? {
          baseURL: config.sharedllmBaseUrl,
          defaultHeaders: { 'X-SharedLLM-Key': config.sharedllmApiKey },
        }
      : {};

  // Base options reused for every segment; `resume`/`prompt` are added per call.
  const baseOptions = {
    model,
    cwd: params.cwd,
    // Load Skills + any project settings from <cwd>/.claude.
    settingSources: ['project'],
    skills: 'all',
    // SharedLLM-compatible gateway override (empty object when disabled).
    ...sharedllmOptions,
    // Default to the `claude_code` preset. A/B testing (scripts/verify-prompt.mjs)
    // showed a lean custom prompt FAILED 3/3 to drive the build->run->save_to_vault
    // loop — the agent pasted draft text instead of producing a .docx — while the
    // preset passed. The preset's agentic priming is load-bearing for document
    // quality, so we keep it. Prompt caching already makes it cheap: the preset is a
    // stable prefix the SDK caches and re-reads at ~10% rate each step, with the
    // per-run CASE STATUS appended after it (so the preset stays cached across runs).
    // Set SYS_PROMPT_MODE=lean only to re-experiment (expect lower doc reliability).
    systemPrompt: process.env.SYS_PROMPT_MODE === 'lean'
      ? { type: 'text', text: systemText }
      // excludeDynamicSections moves the preset's per-session env (cwd, git flag,
      // platform, shell, OS, memory paths) OUT of the system prompt and into the
      // first user message. Our cwd is a fresh workspace per run, so those dynamic
      // lines otherwise differ every run and bust the cross-run prompt cache on the
      // system-prompt prefix. Excluding them makes the prefix byte-identical across
      // all runs/users → shared cache → lower input cost. The agentic priming that
      // drives the build→run→save_to_vault loop lives in STATIC sections, so doc
      // quality is unaffected (verify with scripts/verify-prompt.mjs).
      // snapshot: true records the rendered system prompt on the session's first
      // request and replays it verbatim on every later request / resume, so a
      // CLI upgrade or append change mid-conversation can't bust the prompt
      // cache (or discard earlier thinking) — see the SDK's systemPrompt docs.
      : ({ type: 'preset', preset: 'claude_code', append: systemText, excludeDynamicSections: true, snapshot: true } as any),
    // Automatic failover: on a 529/overload or unavailable primary, the SDK retries
    // the turn on this model rather than erroring the run. Empty config disables it.
    ...(config.fallbackModel ? { fallbackModel: config.fallbackModel } : {}),
    // Reasoning effort: decided per run by the router (mode × intent), else the
    // optional AGENT_EFFORT override, else unset → SDK/model default.
    ...((params.effort ?? config.agentEffort) ? { effort: params.effort ?? config.agentEffort } : {}),
    mcpServers,
    allowedTools,
    // Bound a single segment so a runaway tool loop can't burn unbounded cost. A
    // truncated segment (error_max_turns) is resumed below, so this is a safety
    // bound rather than a hard task ceiling.
    maxTurns: params.maxTurns ?? config.agentMaxTurns,
    // Headless: 'dontAsk' auto-runs anything in allowedTools and denies the
    // rest without prompting — the safe non-interactive mode. (bypassPermissions
    // would additionally require allowDangerouslySkipPermissions.)
    permissionMode: 'dontAsk',
    abortController,
    // Stream the main agent's answer token-by-token (SDKPartialAssistantMessage)
    // for a smooth live tail instead of whole-message chunks. Handled below with a
    // separate in-flight buffer so the deltas preview the text without being
    // re-appended when the full assistant message lands.
    includePartialMessages: true,
    // Defense-in-depth guardrails + per-call audit log (omitted when both off).
    ...(hooks ? { hooks } : {}),
    // Conversation continuity: dual-write the transcript to PocketBase so the
    // chat's next turn can resume this session (see session-store.ts).
    ...(params.sessionStore ? { sessionStore: params.sessionStore, sessionStoreFlush: 'batched' } : {}),
    // Native hard per-run spend ceiling (backstop under the per-user monthly cap).
    // Only bites on metered providers — under subscription total_cost_usd is 0.
    ...(config.agentMaxBudgetUsd > 0 ? { maxBudgetUsd: config.agentMaxBudgetUsd } : {}),
    // Programmatic research subagents. Each runs in its own context and returns
    // only its final briefing to the main agent (see buildResearchAgents).
    // agentProgressSummaries surfaces a present-tense status for each delegated
    // researcher; forwardSubagentText stays OFF so the subagent's full reasoning
    // never leaks into the main context (we only want the heartbeat + summary).
    ...(researchAgents
      ? { agents: researchAgents, ...(config.agentProgressSummaries ? { agentProgressSummaries: true } : {}) }
      : {}),
  };

  // Build a single streaming-input user message carrying native document/image
  // blocks alongside the text prompt. Used for the FIRST segment when the user
  // attached files, so the agent reads the real documents (like Claude Code's Read
  // of a PDF) instead of a flattened text dump. The generator yields once and
  // returns, which closes the input stream and triggers the agent turn.
  async function* userMessageStream(text: string, blocks: any[]): AsyncGenerator<any> {
    yield {
      type: 'user',
      message: { role: 'user', content: [{ type: 'text', text }, ...blocks] },
      parent_tool_use_id: null,
    };
  }

  /** Run one query() to its terminal `result`, streaming events into the shared callbacks. */
  async function runSegment(prompt: string | AsyncIterable<any>, resume?: string): Promise<SegmentResult> {
    let finalText = '';
    let subtype = '';
    let sessionId: string | undefined;
    let sawTool = false;
    let plan: PlanData | undefined;
    let connectorConfirmationRequested = false;
    let usage: RawUsage | undefined;
    let modelUsage: Record<string, ModelUsageLite> | undefined;
    let segError: string | undefined;
    let sdkCostUsd: number | undefined;
    let peakContextTokens = 0;
    // Per-model usage summed from EVERY assistant message (main AND subagent).
    // The terminal `result` message carries the authoritative modelUsage and is
    // preferred when it arrives — but on an abort (user cancel / run deadline) or
    // a mid-run error NO result is emitted, and this is then the only record of
    // the tokens already spent, so the run can still be billed for them.
    const fallbackModelUsage: Record<string, ModelUsageLite> = {};
    // In-flight text streamed from partial-message deltas for the CURRENT assistant
    // message. Previewed via onPartial as it grows; cleared and superseded by the
    // committed text when the full assistant message lands (so nothing double-counts
    // into `accumulated`). Main agent only — subagent partials never reach the tail.
    let streamingText = '';
    // Parallel tool calls emit MULTIPLE assistant messages that share one
    // `message.id` and carry IDENTICAL usage (the SDK reports the turn's usage on
    // each). Summing them all double-counts and, because the run bills
    // max(result, fallback), would OVERbill. Track which ids we've already counted
    // and tally each turn's usage exactly once. (The mirror of the subagent
    // UNDER-count fix: both are about counting every API call once and only once.)
    const seenUsageIds = new Set<string>();

    const iterator = query({
      prompt,
      options: { ...baseOptions, ...(resume ? { resume } : {}) } as any,
    });

    try {
      for await (const message of iterator as AsyncIterable<any>) {
        if (params.signal?.aborted) break;

        // Messages with parent_tool_use_id come from INSIDE a research subagent.
        // Two channels, handled differently:
        //   • Model context — isolated automatically by the SDK; the subagent's
        //     tool dumps never re-enter the main conversation. (The whole point.)
        //   • UI trace — we DO surface the subagent's tool STEPS as chips so the
        //     lawyer sees the research trail ("Searched case law… Read a court
        //     opinion… Verified citations") — a core trust/verifiability signal.
        // What we never do with a subagent message: add its text to the final
        // answer, or capture its session_id/usage (not ours to resume or bill).
        const fromSubagent = Boolean(message?.parent_tool_use_id);

        if (message?.type === 'stream_event') {
          // Token-level streaming of the main agent's answer. Preview text deltas as
          // they arrive (skip thinking_delta and subagent partials); the committed
          // text is added to `accumulated` when the full assistant message lands.
          if (!fromSubagent) {
            const ev = message.event;
            if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && typeof ev.delta.text === 'string') {
              streamingText += ev.delta.text;
              params.onPartial?.(accumulated + streamingText);
            }
          }
        } else if (message?.type === 'system' && message.subtype === 'init' && message.session_id) {
          // Only the MAIN session id is ours to resume; ignore subagent inits.
          if (!fromSubagent) sessionId = message.session_id;
        } else if (message?.type === 'system' && message.subtype === 'task_progress') {
          // A research subagent's present-tense status (agentProgressSummaries).
          // Surface the summary as a reasoning line so the lawyer sees the live
          // research trail ("Searching case law for…") between tool-step chips.
          const summary = typeof message.summary === 'string' ? message.summary : message.description;
          if (summary) params.onEvent?.({ kind: 'reasoning', text: summary });
        } else if (message?.type === 'assistant') {
          // Per-call usage rides on each assistant message. Parallel tool calls
          // repeat the same `message.id` with identical usage — count each id once.
          const msgId = message?.message?.id as string | undefined;
          const mu = msgId && seenUsageIds.has(msgId) ? undefined : message?.message?.usage;
          if (msgId) seenUsageIds.add(msgId);
          if (mu) {
            // Accumulate per-model usage for the partial-cost fallback (see above).
            // Count BOTH main and subagent calls — all of it hit the API bill.
            const mdl = (message?.message?.model as string) || model;
            const acc = (fallbackModelUsage[mdl] ??= {
              inputTokens: 0,
              outputTokens: 0,
              cacheReadInputTokens: 0,
              cacheCreationInputTokens: 0,
            });
            acc.inputTokens! += mu.input_tokens ?? 0;
            acc.outputTokens! += mu.output_tokens ?? 0;
            acc.cacheReadInputTokens! += mu.cache_read_input_tokens ?? 0;
            acc.cacheCreationInputTokens! += mu.cache_creation_input_tokens ?? 0;
            // (input + cache_read + cache_creation) is THIS one model call's full
            // prompt size; the peak across the segment is the true context-window
            // high-water mark (vs. the aggregate `usage` which sums these across
            // every step). Main agent only — subagent prompts aren't our window.
            if (!fromSubagent) {
              const ctx =
                (mu.input_tokens ?? 0) +
                (mu.cache_read_input_tokens ?? 0) +
                (mu.cache_creation_input_tokens ?? 0);
              if (ctx > peakContextTokens) peakContextTokens = ctx;
            }
          }
          const blocks = message?.message?.content ?? [];
          for (const block of Array.isArray(blocks) ? blocks : []) {
            if (block?.type === 'text' && typeof block.text === 'string' && block.text) {
              // Subagent text is internal reasoning, not the user's answer — never
              // let it into the streamed/persisted final answer.
              if (fromSubagent) continue;
              accumulated += block.text;
              // This message's text is now committed; drop the in-flight preview so
              // the next message's deltas start clean (and we never re-add it).
              streamingText = '';
              params.onPartial?.(accumulated);
            } else if (block?.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) {
              // Surface only the main agent's reasoning; subagent thinking is noise.
              if (!fromSubagent) params.onEvent?.({ kind: 'reasoning', text: block.thinking });
            } else if (block?.type === 'tool_use') {
              // The Agent/Task tool is a subagent delegation; label it from the
              // subagent_type so the UI renders a "Consulted … Researcher" chip.
              // Tools called inside a subagent are the nested research steps.
              const delegated = block.name === 'Agent' || block.name === 'Task';
              const name = delegated ? delegationToolName(block.input?.subagent_type) : mapToolName(block.name);
              if (!fromSubagent) sawTool = true;
              // present_plan (mapped to 'present_plan') means the agent proposed a
              // plan and is stopping for approval. Capture it so the run can flag
              // itself as a plan proposal; the plan also rides to the UI as the
              // tool's input/output (rendered as the approval card), like a doc card.
              if (!fromSubagent && (name === 'present_plan' || block.name === PLAN_TOOL_NAME) && block.input && typeof block.input === 'object') {
                plan = block.input as PlanData;
              }
              if (!fromSubagent && name === 'request_connected_service_action') {
                connectorConfirmationRequested = true;
              }
              params.onEvent?.({ kind: 'tool_start', id: block.id, name, input: block.input ?? {} });
            }
          }
        } else if (message?.type === 'user') {
          const blocks = message?.message?.content ?? [];
          for (const block of Array.isArray(blocks) ? blocks : []) {
            if (block?.type === 'tool_result') {
              // Nested research-step results get a small preview (NESTED cap); the
              // top-level delegation result keeps the full briefing (with citations).
              const max = fromSubagent ? NESTED_TOOL_OUTPUT_MAX : TOOL_OUTPUT_MAX;
              params.onEvent?.({ kind: 'tool_end', id: block.tool_use_id, output: summarizeToolResult(block.content, max) });
            }
          }
        } else if (message?.type === 'result') {
          // Only the main run emits a top-level result, but guard anyway.
          if (fromSubagent) continue;
          subtype = message.subtype ?? '';
          if (message.subtype === 'success' && typeof message.result === 'string') {
            finalText = message.result;
          }
          if (message.session_id) sessionId = message.session_id;
          usage = (message.usage as RawUsage) ?? usage;
          modelUsage = (message.modelUsage as Record<string, ModelUsageLite>) ?? modelUsage;
          if (typeof message.total_cost_usd === 'number') sdkCostUsd = message.total_cost_usd;
        }
      }
    } catch (err) {
      // This SDK version (0.3.185) THROWS when the turn limit is reached instead
      // of emitting a `result` message with subtype 'error_max_turns'. Convert a
      // turn-limit throw into a truncated segment so the outer loop resumes the
      // session and finishes the task; re-throw anything else as a real failure.
      const msg = (err as Error)?.message ?? String(err);
      if (params.signal?.aborted) {
        // Cancelled by the user or aborted at the run deadline. The SDK throws an
        // abort error and emits no `result`, so stop cleanly and surface the
        // partial segment — fallbackModelUsage carries the tokens already spent so
        // the caller can still bill them (rather than charging $0 for real usage).
        subtype = 'aborted';
      } else if (/maximum number of turns/i.test(msg)) {
        // Turn-limit hit (the main run, or a subagent that throws mid-run before
        // the main `result` set sessionId). Treat as a truncated segment: if we
        // have a sessionId the outer loop resumes to finish; if not, it surfaces
        // the partial answer or a graceful note — never a hard FAILED run.
        subtype = 'error_max_turns';
      } else {
        // A genuine failure (API/network/tool error). DON'T rethrow and lose the
        // tokens already spent this segment — capture the error and fall through to
        // the normal return so `fallbackModelUsage` carries the partial usage. The
        // outer loop bills it, then surfaces the error so the run is marked failed.
        subtype = 'failed';
        segError = msg;
      }
    }

    // Prefer the result's authoritative modelUsage; if none arrived (abort / error
    // before the terminal result), fall back to the per-message accumulation so the
    // tokens spent are still priceable.
    const resolvedModelUsage =
      modelUsage ?? (Object.keys(fallbackModelUsage).length ? fallbackModelUsage : undefined);
    // Always hand back the per-message accumulation too. It counts EVERY assistant
    // call (main + subagent) and is therefore a complete lower bound on the spend —
    // the caller bills max(result-based, this) so a missing/partial result
    // `modelUsage` (e.g. the local subscription provider returns none) never
    // silently undercounts the run.
    const fallback = Object.keys(fallbackModelUsage).length ? fallbackModelUsage : undefined;

    return { finalText, subtype, sessionId, sawTool, plan, connectorConfirmationRequested, usage, modelUsage: resolvedModelUsage, fallbackModelUsage: fallback, error: segError, sdkCostUsd, peakContextTokens };
  }

  // Run the initial segment, then resume our OWN session as many times as needed
  // to reach a clean final answer. This keeps "continue" inside the worker (one
  // billed run) instead of returning an empty answer to the client, which used to
  // react by sending a literal "continue" message — a whole new billed run.
  let finalText = '';
  // Conversation continuity: start from the chat's stored session when the
  // worker decided to resume; every segment (initial + continuations) then
  // passes `resume`, so the SDK loads the transcript via sessionStore.load().
  let sessionId: string | undefined = params.resumeSessionId || undefined;
  const resumed = Boolean(params.resumeSessionId);
  let aggUsage: RawUsage | undefined;
  let aggModelUsage: Record<string, ModelUsageLite> | undefined;
  let computedCostTotal = 0;
  let anyComputedCost = false;
  let sdkCostTotal = 0;
  let runError: string | undefined;
  let lastSubtype = '';
  let presentedPlan: PlanData | undefined;
  let connectorConfirmationRequested = false;
  let peakContextTokens = 0;

  // The first segment's prompt: executing an approved plan injects the plan + an
  // "execute it now" instruction; a plan-first turn wraps the request in a "plan
  // this, don't execute" directive; otherwise the user's prompt as-is.
  const initialPrompt = params.executePlan
    ? buildExecutionPrompt(params.executePlan, params.prompt)
    : planningCapable
      ? buildPlanningPrompt(params.prompt)
      : params.prompt;

  // When the user attached files, the first segment is a streaming-input message
  // that carries the native document/image blocks with the text; otherwise it's a
  // plain string. Continuations are always plain strings (they resume the session).
  const hasAttachments = Array.isArray(params.attachments) && params.attachments.length > 0;
  const firstInput: string | AsyncIterable<any> = hasAttachments
    ? userMessageStream(initialPrompt, params.attachments as any[])
    : initialPrompt;

  for (let attempt = 0; attempt <= config.agentMaxContinuations; attempt++) {
    if (params.signal?.aborted) break;

    const isFirst = attempt === 0;
    const continuePrompt = planningCapable ? PLAN_CONTINUE_PROMPT : CONTINUE_PROMPT;
    const seg = await runSegment(isFirst ? firstInput : continuePrompt, isFirst ? params.resumeSessionId : sessionId);

    sessionId = seg.sessionId ?? sessionId;
    lastSubtype = seg.subtype;
    if (seg.finalText) finalText = seg.finalText;
    if (seg.plan) presentedPlan = seg.plan;
    if (seg.connectorConfirmationRequested) connectorConfirmationRequested = true;
    if (seg.peakContextTokens && seg.peakContextTokens > peakContextTokens) peakContextTokens = seg.peakContextTokens;

    // Accumulate cost per segment (each carries its own cache-aware token split).
    // Bill the LARGER of the SDK result's per-model usage and our per-message
    // accumulation. The result aggregate is preferred when complete, but it can be
    // absent (local subscription provider) or, on some SDK versions, exclude
    // subagent tokens — in which case the per-message tally (which counts every
    // main + subagent call) is the truthful figure. max() guarantees we never
    // undercount while never double-counting (both measure the same calls).
    const costFromResult = computeRunCostUsd({ usage: seg.usage, modelUsage: seg.modelUsage, model });
    const costFromFallback = computeRunCostUsd({ usage: seg.usage, modelUsage: seg.fallbackModelUsage, model });
    const segCost =
      costFromResult != null || costFromFallback != null
        ? Math.max(costFromResult ?? 0, costFromFallback ?? 0)
        : undefined;
    if (segCost != null) {
      computedCostTotal += segCost;
      anyComputedCost = true;
    }
    // Reconciliation: which basis won, and by how much. When fallback > result the
    // result aggregate was missing subagent (or other) tokens — the gap is exactly
    // the spend we'd have dropped before this fix.
    console.log(
      `[cost] seg ${attempt}: result=$${(costFromResult ?? 0).toFixed(6)} fallback=$${(costFromFallback ?? 0).toFixed(6)} ` +
        `→ billed $${(segCost ?? 0).toFixed(6)} (${(costFromFallback ?? 0) > (costFromResult ?? 0) + 1e-9 ? 'FALLBACK higher — subagent/extra tokens recovered' : 'result aggregate complete'})`,
    );
    if (typeof seg.sdkCostUsd === 'number') sdkCostTotal += seg.sdkCostUsd;
    aggUsage = mergeUsage(aggUsage, seg.usage);
    aggModelUsage = aggModelUsage ?? seg.modelUsage; // cost is summed per-segment; keep first for shape

    // Aborted (user cancel / deadline): stop now. The segment's partial cost is
    // already accumulated above; don't try to resume a cancelled run.
    if (seg.subtype === 'aborted' || params.signal?.aborted) break;

    // Hard failure this segment (API/network/tool error). Its partial cost is
    // already accumulated above; stop and surface the error so the caller marks
    // the run failed AND bills the tokens it burned (instead of charging $0).
    if (seg.error) {
      runError = seg.error;
      break;
    }

    // Native spend ceiling (maxBudgetUsd) reached — terminal by design. Resuming
    // would just re-hit the cap; stop here (the partial cost is already billed).
    if (seg.subtype === 'error_max_budget_usd') {
      console.warn(`[agent] run hit maxBudgetUsd ceiling ($${config.agentMaxBudgetUsd}) — stopping`);
      break;
    }

    // A clean success with real text is done — the common case, breaks on attempt 0.
    if (seg.subtype === 'success' && finalText.trim()) break;

    // The agent presented a plan and stopped for approval — do NOT resume to
    // "finish", even if it left no closing text (we synthesize an intro below).
    // Approval dispatches a separate execution run.
    if (presentedPlan) break;

    // Connector request runs stop for a human confirmation just like plan-first
    // runs. Never auto-resume and accidentally create another pending action.
    if (connectorConfirmationRequested) break;

    // Otherwise the segment ended without a usable answer: truncated
    // (error_max_turns) or it stopped right after a tool with no closing text.
    // Resume the same session to finish — but only if we can and have budget left.
    if (!sessionId || attempt >= config.agentMaxContinuations) break;
    console.warn(
      `[agent] segment ${attempt} ended without a final answer (subtype=${seg.subtype || 'none'}, ` +
        `text=${finalText.trim().length} chars) — resuming session to continue`,
    );
  }

  // Never surface an empty answer. Prefer the SDK's clean result; fall back to the
  // streamed text; last resort, a short note so the run reads as completed (the
  // client no longer needs to retry it with another billed run).
  let resolvedText = finalText.trim() || accumulated.trim();
  if (!resolvedText) {
    // A plan run that stopped without a closing sentence: synthesize a short intro
    // (the plan itself is shown by the approval card, so this only frames it).
    resolvedText = presentedPlan
      ? "I've put together a plan for this — review the steps and approve it to proceed."
      : connectorConfirmationRequested
        ? 'Review the connected-service action and confirm it to continue.'
      : lastSubtype && lastSubtype !== 'success'
        ? `I couldn't finish this request (the run stopped: ${lastSubtype}). Please try again or rephrase.`
        : 'I completed the steps but produced no text to display. Please try again.';
  }

  // Price the run from the cache-aware token breakdown (see pricing.ts). Fall back
  // to the summed SDK total_cost_usd only if our table can't price the model.
  const costUsd = anyComputedCost ? Math.round(computedCostTotal * 1e8) / 1e8 : sdkCostTotal || undefined;

  // Stamp the true context-window high-water mark onto the usage so the UI meter
  // shows real occupancy (~peak single prompt) instead of the cumulative cache-read
  // total, which balloons with the number of agentic steps and reads as >100%.
  const usageOut =
    aggUsage && peakContextTokens > 0 ? { ...aggUsage, context_tokens: peakContextTokens } : aggUsage;

  // Cost reconciliation log: our bill vs the SDK's own total_cost_usd (0 under the
  // subscription provider) and the token breakdown. Lets us verify our measurement
  // matches actual Anthropic usage on real runs.
  const sumTok = (k: keyof ModelUsageLite) =>
    aggModelUsage ? Object.values(aggModelUsage).reduce((s, u) => s + (u[k] ?? 0), 0) : 0;
  console.log(
    `[cost] run priced $${(costUsd ?? 0).toFixed(6)} (sdk total_cost_usd=$${sdkCostTotal.toFixed(6)}) | ` +
      `models=[${aggModelUsage ? Object.keys(aggModelUsage).join(',') : ''}] ` +
      `in=${sumTok('inputTokens')} out=${sumTok('outputTokens')} ` +
      `cacheRead=${sumTok('cacheReadInputTokens')} cacheWrite=${sumTok('cacheCreationInputTokens')}`,
  );

  return {
    finalText: resolvedText,
    usage: usageOut,
    modelUsage: aggModelUsage,
    costUsd,
    plan: presentedPlan,
    connectorConfirmationRequested,
    error: runError,
    sessionId,
    resumed,
  };
}

/** Bridges a standard AbortSignal to the SDK's expected AbortController option. */
function abortFromSignal(signal: AbortSignal): AbortController {
  const ctrl = new AbortController();
  if (signal.aborted) ctrl.abort();
  else signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  return ctrl;
}
