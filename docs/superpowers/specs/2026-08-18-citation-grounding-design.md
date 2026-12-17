# Inline Citation & Grounding System — Design

**Date:** 2026-08-18
**Repo:** `lisa` (frontend + `agent-worker`)
**Status:** Shipped

## Goal

When the agent researches (CourtListener / Indian Kanoon / India Code / WebSearch / WebFetch),
every claim it backs with a source shows a **numbered citation chip** inline next to that claim,
labeled with a clean source name ("CourtListener ·1", "Indian Kanoon ·2", "ny.gov"), and the
bottom shows "Used N sources" with a matching count. Clicking a chip opens the exact source
directly. No raw long URLs in the answer text.

**Extended goal:** no citation may ever be fabricated, and every citation must be genuinely
grounded in the content it's attached to — enforced architecturally, not just requested in a
prompt.

## What was wrong (chronological, each one fixed)

1. **Citations rendered as `<text> [blocked]`, not chips.** Root cause: `CITATION_ALLOWED_TAGS =
   { a: ["dataCitation"] }` passed to Streamdown *replaced* rehype-sanitize's default `<a>`
   attribute allowlist instead of extending it, silently stripping `href` off every link before
   `rehype-harden`'s link-safety pass ran — harden then saw no href and rendered a "blocked" span.
   Fixed in `lib/citations/streamdown-citations.tsx` (`CITATION_ALLOWED_TAGS` now includes the
   real default schema attrs + `dataCitation`).
2. **Citation showed as a permanently-visible box, not a hover chip.** `InlineCitationCard`'s
   body was a plain `<div>` instead of Radix's portaled `HoverCardContent`. Fixed by using
   `InlineCitationCardBody` in `CitationChip` (`streamdown-citations.tsx`). Also fixed
   `InlineCitationCardTrigger` (`components/ai-elements/inline-citation.tsx`) silently discarding
   the custom `{label} ·{n}` children and always showing the raw hostname instead.
3. **Two-click link open.** The hover card's "Open source" button routed through the generic
   link-safety modal on top of the hover card already disclosing the URL. Removed the extra
   modal for citation chips specifically.
4. **Fabricated citation URL** (`https://indiankanoon.org/doc/140-motor-vehicles-act-1988/` — a
   plausible-looking slug that was never a real document). Root cause: when
   `verify_indian_statute_section` came back "not available," the prompt said to still state the
   section but didn't say "and attach no url" — the model filled the gap by inventing one.
5. **"Used N sources" inflated to 40+.** `components/assistant-chat.tsx`'s `citationSources`
   unconditionally unioned every worker-tracked source-url (every doc/section touched anywhere
   during the run) on top of the real inline `[[@url]]` markers. Fixed — the union now only
   applies when there are no inline markers at all.

## The grounding architecture (three layers, prevention-first)

### Layer A — Orchestration & prompt discipline (primary defense)
- **`agent-worker/src/research-agents.ts`** (`indiaCodeStepIn`, the `case-law-researcher-in`
  subagent prompt) — this is the **actually active** path (`config.agentSubagents` defaults to
  `true`); an earlier direct-path-only fix in `agent.ts` never reached the model here. Now
  explicit: an unverified section gets tagged `[Unverified: Indian Kanoon only, no url]` in the
  subagent's briefing, with an explicit instruction not to invent a url for it.
- **`agent-worker/src/agent.ts`** (`BASE_INSTRUCTIONS`, `# CITATION DISCIPLINE` / `# INLINE
  CITATIONS`) — names the fact-categories that always need a real retrieved source (statute
  numbers, holdings, dollar amounts, dates, deadlines, WebFetch/WebSearch facts, quoted text) vs.
  what doesn't (general knowledge, synthesis, practice tips), and makes "verify first, write
  second" explicit.
- **`research-agents.ts`** (`RESEARCHER_PREAMBLE`, shared by all 5 subagents) — only put a
  url/citation/date/amount in a briefing if a tool call actually returned it; say explicitly when
  something wasn't verified rather than stating it as settled.

### Layer B — Universal deterministic backstop (safety net #1)
- **`agent-worker/src/chat.ts`**:
  - `extractWebToolUrls()` — tracks WebFetch (the exact url requested, from the tool call's own
    input) and WebSearch (urls mined from the tool's own returned result text), the same way the
    four legal-research tools were already tracked. Distinguished by input shape (`{url}` vs
    `{query}`), not by name, since WebSearch/WebFetch both display as `'web_search'` upstream.
  - `collectVerifiedSourceUrls(events)` — one shared function (used by both `saveAssistantTurn`
    and `server.ts`) that pairs every tool_start/tool_end in the run (including inside
    subagents) and returns every url any tool actually returned, on any domain.
  - `stripUnverifiedCitations(text, verifiedUrls)` — removes any `[[@url]]` marker **or bare
    (non-marker) legal-domain url** not in the verified set (the model sometimes writes
    `"- **URL:** https://indiankanoon.org/doc/.../"` in prose instead of the marker form).
- **`agent-worker/src/server.ts`** — calls the strip once, right after `runAgent()` resolves,
  before either `completeRun` or `saveAssistantTurn` — one enforcement point, authoritative for
  every consumer (web, export, mobile). (Caveat: the answer was already streamed live via
  `onPartial` before this point — this guarantees the *persisted/reloaded* copy is clean; it
  can't retroactively un-stream something already shown live in that one session.)
- **`components/assistant-chat.tsx` / `lib/citations/remark-inline-citations.ts`** — the
  frontend render-time check is domain-unrestricted too (previously only checked
  CourtListener/Indian Kanoon/India Code). Kept as defense-in-depth for older messages.

### Layer C — Semantic grounding verification (safety net #2)
- **`agent-worker/src/citation-grounding.ts`** — a real, tool-fetched url can still be attached
  to the *wrong* claim (misattribution). An isolated `query()` call (same pattern as
  `compaction.ts`'s `summarizeChunk()`) checks each surviving citation's actual retrieved source
  text against the specific claim next to it. Anything flagged unsupported is stripped via the
  same `stripUnverifiedCitations` mechanism. **Fails open** — any error here never blocks the run
  or removes something Layer B already confirmed exists. Wired into `server.ts` right after
  Layer B's strip.
- Config in `agent-worker/src/config.ts`: `citationVerifierModel` (default `sonnet`),
  `citationGroundingEnabled` (master switch, default on), `citationGroundingMaxChecks` (cap per
  answer, default 20).

## Known residual gaps

- **Secondary citation surfaces** (`components/ai-elements/reasoning.tsx`, `message.tsx`,
  `components/editor/doc-chat-panel.tsx`) use `SECONDARY_CITATION_COMPONENTS`, which has no
  verification check (renders any `dataCitation`-flagged link unconditionally). The main answer
  path is fully covered; these aren't.
- **Per-occurrence vs per-URL stripping**: if the same url is cited twice for two different
  claims and Layer C flags only one occurrence as unsupported, the implementation strips both
  occurrences (verification is by URL, not text position) — conservative by design.
- **Connector tools** (Gmail/Calendar/Drive/Outlook) are explicitly deferred — same class of
  untracked external fact, but private data needing its own UX, not a copy of the public-source
  citation chip.
- **Case vault** is explicitly out of scope — cites by document name + quoted passages, not
  URL-based, and doesn't need this system.

## How to test

- Frontend: `npx vitest run __tests__/citations.test.ts`.
- Worker: `cd agent-worker && npx vitest run` (includes `chat-citations.test.ts`,
  `citation-grounding.test.ts`, `config-models.test.ts`).
- Live reproduction: `agent-worker/scripts/test-inline-citations.mjs` with subagents on (the
  default) — prints the raw answer plus a marker check; confirm every `[[@url]]` is real.
