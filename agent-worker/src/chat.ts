/**
 * Chat history bridge: lets a background run participate in the SAME assistant
 * conversation. We load prior turns from `chat_messages`, build a transcript for
 * the agent, and persist the user + assistant turns back on completion — using
 * the exact shape the app's loadChatMessages/assistant-chat.tsx expect.
 */
import type PocketBase from 'pocketbase';
import { COURTLISTENER_TOOL_NAMES } from './tools/courtlistener-tools.js';
import { INDIANKANOON_TOOL_NAMES } from './tools/indiankanoon-tools.js';
import { INDIACODE_TOOL_NAMES } from './tools/indiacode-tools.js';

// ---- Source-link extraction (citations) ----
// A citation = a source the agent actually OPENED and read, not one it merely
// listed as a candidate. So we only mine tool output for URLs from the tools
// that fetch/verify a specific document or section:
//   get_case_law_opinion / get_indian_case_law_document / verify_indian_statute_section / lookup_citations
// Search tools (search_case_law, search_indian_case_law) return candidate LISTS
// — pages the agent has NOT yet read. Mining those would inflate "Used N
// sources" with hits the agent never verified (e.g. 7 cases read + 7 search
// candidates showing as 14). The lawyer trusts the count only if every entry is
// something the agent actually opened.
const CITATION_TOOL_NAMES = new Set(
  [
    'mcp__courtlistener__get_case_law_opinion',
    'mcp__courtlistener__lookup_citations',
    'mcp__indiankanoon__get_indian_case_law_document',
    'mcp__indiacode__verify_indian_statute_section',
  ].map((n) => n.replace(/^mcp__[a-z0-9_]+__/i, '')),
);

// Restrict extraction to known legal-research domains — not just any URL that
// happens to appear in a tool's output.
const CITABLE_URL = /https:\/\/(?:[\w-]+\.)?(?:indiacode\.nic\.in|indiankanoon\.org|courtlistener\.com)\/[^\s)"'>\]]+/g;

/**
 * Distinct citable source URLs found in one research tool's text output — but
 * ONLY for tools that open/verify a specific source (see CITATION_TOOL_NAMES).
 * Search-tool candidate lists are deliberately excluded. Exported for testing.
 */
export function extractSourceUrls(toolName: string | undefined, output: unknown): string[] {
  if (!toolName || !CITATION_TOOL_NAMES.has(toolName) || typeof output !== 'string') return [];
  const found = output.match(CITABLE_URL) ?? [];
  return [...new Set(found.map((u) => u.replace(/[.,;:]+$/, '')))]; // trim trailing prose punctuation
}

// A generic https url — deliberately domain-unrestricted, unlike CITABLE_URL —
// because WebFetch/WebSearch can legitimately touch any domain.
const ANY_URL = /https?:\/\/[^\s)"'>\]]+/g;

/** Loose "this call clearly failed" check, so a failed WebFetch's requested url
 * (nothing was actually retrieved) doesn't get treated as a verified source. */
function looksLikeToolFailure(output: unknown): boolean {
  return typeof output === 'string' && /^(error|failed|could not|network error)/i.test(output.trim());
}

/**
 * Distinct urls the run actually fetched/searched via WebFetch or WebSearch —
 * tracked separately from CITATION_TOOL_NAMES because both are collapsed to
 * the single display name 'web_search' before reaching this module (see
 * agent.ts's mapToolName), so they're told apart by their INPUT shape instead:
 * WebFetch's input is {url, prompt} (the exact url requested — 100% reliable,
 * no need to parse output at all), WebSearch's is {query} (no url — its
 * result urls have to be mined from its own returned text). Either way the
 * url comes from something the TOOL produced, never something the model
 * wrote, so this carries the same anti-fabrication guarantee as
 * extractSourceUrls. Exported for testing.
 */
export function extractWebToolUrls(toolName: string | undefined, input: unknown, output: unknown): string[] {
  if (toolName !== 'web_search' || looksLikeToolFailure(output)) return [];
  const inputUrl = (input as { url?: unknown } | undefined)?.url;
  if (typeof inputUrl === 'string' && /^https?:\/\//.test(inputUrl)) {
    return [inputUrl.replace(/[.,;:]+$/, '')]; // WebFetch — the exact url requested
  }
  if (typeof output !== 'string') return [];
  const found = output.match(ANY_URL) ?? []; // WebSearch — urls the tool's own result list returned
  return [...new Set(found.map((u) => u.replace(/[.,;:]+$/, '')))];
}

/** Same [[@url]] marker grammar as lib/citations/remark-inline-citations.ts's CITATION_MARKER. */
const CITATION_MARKER = /\[\[@(https?:\/\/[^\s\]]+)\]\]/g;

/**
 * A bare (non-marker) url on a known legal-research domain. Mirrors
 * lib/citations/remark-inline-citations.ts's BARE_SOURCE_URL fallback, which
 * the frontend already treats as a citation even without [[@ ]] brackets —
 * observed live, the model sometimes writes a case url this way ("- **URL:**
 * https://indiankanoon.org/doc/.../") instead of the marker form the prompt
 * asks for. Without also stripping this form, a fabricated bare url on these
 * domains would bypass the marker-only check below entirely at the worker
 * layer. Deliberately NOT extended to arbitrary WebFetch/WebSearch domains,
 * where an incidental bare mention is normal prose, not a citation claim.
 */
const BARE_CITABLE_URL = /https:\/\/(?:[\w-]+\.)?(?:indiacode\.nic\.in|indiankanoon\.org|courtlistener\.com)\/[^\s)"'>\]]+/g;

/**
 * Remove any [[@url]] marker OR bare legal-research-domain url whose url is
 * not in `verifiedUrls` — the authoritative, worker-side enforcement point
 * for the anti-fabrication backstop. Call this ONCE, on the final answer
 * text, before it is persisted to EITHER agent_runs.content_json or
 * chat_messages.content_json, so a fabricated citation (a url no tool this
 * run actually returned) can never reach any consumer of the persisted
 * record — not just be hidden by one frontend component. The frontend's own
 * render-time check (lib/citations) stays in place as defense-in-depth for
 * messages persisted before this existed, and as a second line of defense
 * generally.
 *
 * `verifiedUrls` should be the union of extractSourceUrls (CourtListener/
 * Indian Kanoon/India Code) and extractWebToolUrls (WebFetch/WebSearch)
 * results for this run — i.e. every url some tool actually returned, on any
 * domain. A marker's url must match one of those, exactly. Exported for
 * testing.
 */
export function stripUnverifiedCitations(text: string, verifiedUrls: Set<string>): string {
  if (!text) return text;
  let out = text;
  if (out.includes('[[@')) {
    out = out.replace(CITATION_MARKER, (full, url) => (verifiedUrls.has(url) ? full : ''));
  }
  out = out.replace(BARE_CITABLE_URL, (full) => (verifiedUrls.has(full.replace(/[.,;:]+$/, '')) ? full : ''));
  return out;
}

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
  /** PocketBase `created` timestamp — used as the compaction watermark. */
  created?: string;
}

function textFromRecord(r: any): string {
  const cj = r.content_json;
  const parts = (typeof cj === 'string' ? safeParse(cj) : cj)?.parts;
  if (Array.isArray(parts)) {
    const t = parts.filter((p: any) => p?.type === 'text' && p.text).map((p: any) => p.text).join('');
    if (t) return t;
  }
  return r.content || '';
}

function safeParse(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/**
 * Prior conversation turns for a chat (oldest first). The default cap is large
 * because compaction (see compaction.ts) keeps the *verbatim* tail bounded; this
 * only needs to comfortably exceed compactMaxRecentTurns so no un-summarized turn
 * is ever dropped before compaction sees it.
 */
export async function loadHistory(pb: PocketBase, chatId: string, limit = 400): Promise<Turn[]> {
  try {
    const list = await pb.collection('chat_messages').getList(1, limit, {
      filter: `chat_id = "${chatId}"`,
      sort: '-created',
    });
    return list.items
      .reverse()
      .map(
        (r: any): Turn => ({
          role: r.role === 'assistant' ? 'assistant' : 'user',
          text: textFromRecord(r),
          created: r.created,
        }),
      )
      .filter((t) => t.text);
  } catch {
    return [];
  }
}

/**
 * Render the conversation into a prompt. `history` already ends with the current
 * user message (the producer persists it before the run starts), so the agent
 * just continues from there. When older turns have been compacted, `summary`
 * carries their distilled context and is prepended as authoritative background.
 */
export function buildPrompt(history: Turn[], summary?: string): string {
  if (!history.length) return '';
  const current = history[history.length - 1].text;
  const prior = history.slice(0, -1);

  const sections: string[] = [];
  if (summary && summary.trim()) {
    sections.push(
      `Summary of earlier conversation (older messages were compacted to save ` +
        `space — treat this as authoritative context that already happened):\n\n${summary.trim()}`,
    );
  }
  if (prior.length) {
    const transcript = prior
      .map((t) => `${t.role === 'assistant' ? 'Assistant' : 'User'}: ${t.text}`)
      .join('\n\n');
    sections.push(`${summary ? 'More recent messages' : 'Earlier in this conversation'}:\n\n${transcript}`);
  }
  if (!sections.length) return current;
  return `${sections.join('\n\n')}\n\n---\n\nCurrent user message:\n${current}`;
}

/**
 * Pair tool_start/tool_end events across the WHOLE run and collect every
 * source url a tool actually returned — CourtListener/Indian Kanoon/India
 * Code (extractSourceUrls) plus WebFetch/WebSearch (extractWebToolUrls).
 * `events` is one flat stream covering the whole run including nested
 * (subagent) tool calls (see agent.ts), so a subagent's verified urls surface
 * here identically to a top-level call — no separate nesting needed.
 *
 * Exported so BOTH saveAssistantTurn (for its "Used N sources" source-url
 * parts) and server.ts (for stripUnverifiedCitations, run on the final answer
 * text BEFORE it is persisted anywhere) compute the exact same verified set —
 * one definition of "verified," not two that could drift apart.
 */
export function collectVerifiedSourceUrls(events: Array<any>): Set<string> {
  const sourceUrls = new Set<string>();
  const started = new Map<string, any>();
  for (const ev of events) {
    if (ev?.kind === 'tool_start') {
      started.set(ev.id, ev);
    } else if (ev?.kind === 'tool_end') {
      const s = started.get(ev.id);
      for (const url of extractSourceUrls(s?.name, ev.output)) sourceUrls.add(url);
      for (const url of extractWebToolUrls(s?.name, s?.input, ev.output)) sourceUrls.add(url);
      started.delete(ev.id);
    }
  }
  return sourceUrls;
}

/**
 * Persist the ASSISTANT turn into chat_messages with the FULL turn — reasoning,
 * tool steps, then the answer — using the same part shapes the app's
 * loadChatMessages hydrates (reasoning, tool-persist, text). So a refresh shows
 * the complete turn (collapsed thinking + tool chips + answer), Claude-web style.
 * (The user message is persisted by the producer when the run is created.)
 *
 * `assistantText` should already have had stripUnverifiedCitations applied by
 * the caller (server.ts) — this function does not re-strip it, it only uses
 * the SAME verified set (via collectVerifiedSourceUrls) to build the "Used N
 * sources" list so the two stay consistent.
 */
export async function saveAssistantTurn(
  pb: PocketBase,
  chatId: string,
  events: Array<any>,
  assistantText: string,
  meta: { usage?: any; model?: string; cost?: number; routing?: Record<string, unknown> },
): Promise<void> {
  const parts: any[] = [];
  const started = new Map<string, any>();
  for (const ev of events) {
    if (ev?.kind === 'reasoning' && ev.text) {
      parts.push({ type: 'reasoning', text: ev.text });
    } else if (ev?.kind === 'tool_start') {
      started.set(ev.id, ev);
    } else if (ev?.kind === 'tool_end') {
      const s = started.get(ev.id);
      parts.push({
        type: 'tool-persist',
        toolType: `tool-${s?.name || 'tool'}`,
        toolName: s?.name,
        toolCallId: ev.id,
        state: 'output-available',
        input: s?.input,
        output: ev.output,
      });
      started.delete(ev.id);
    }
  }
  // Tools that never reported a result.
  for (const [id, s] of started) {
    parts.push({
      type: 'tool-persist',
      toolType: `tool-${s.name || 'tool'}`,
      toolName: s.name,
      toolCallId: id,
      state: 'output-available',
      input: s.input,
      output: 'Completed',
    });
  }
  // Citations gathered from research-tool results — renders as the "Used N
  // sources" list under the answer (components/ai-elements/sources.tsx).
  for (const url of collectVerifiedSourceUrls(events)) parts.push({ type: 'source-url', sourceId: url, url });
  parts.push({ type: 'text', text: assistantText });

  await pb.collection('chat_messages').create({
    chat_id: chatId,
    role: 'assistant',
    content: assistantText,
    content_json: { parts },
    usage: meta.usage
      ? { ...meta.usage, model: meta.model, cost: meta.cost ?? 0, ...(meta.routing ? { routing: meta.routing } : {}) }
      : undefined,
  });
}
