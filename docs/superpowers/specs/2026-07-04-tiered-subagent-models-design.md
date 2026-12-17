# Tiered Subagent Models (haiku → sonnet → opus), Configurable via .env

**Date:** 2026-07-04
**Status:** Approved (pending spec review)
**Scope:** `agent-worker` only. No UI, schema, or job-pipeline changes.

## Problem

The agent-worker already uses the Claude Agent SDK's programmatic subagents
(`buildResearchAgents()` in `agent-worker/src/agent.ts`) for context isolation and
parallel research, but every subagent omits `model` and therefore inherits the main
orchestrator model (Sonnet). The history-compaction summarizer (`compaction.ts`) also
runs on the full run model despite being a single-turn, zero-tool summarization task.
There is no env knob to change any of this, and no path to escalate a hard legal
question to a stronger model without raising cost on every run.

Per the SDK docs (code.claude.com/docs/en/agent-sdk/subagents), `AgentDefinition.model`
accepts an alias (`'haiku'`, `'sonnet'`, `'opus'`, `'inherit'`) or a full model ID.
Aliases track the newest model version automatically; a full ID pins.

## Design

### Model ladder

| Tier | Model (default) | Used for |
|---|---|---|
| Cheap | `haiku` | Simple vault/web lookups, history compaction |
| Standard | `sonnet` | Case-law research; main orchestrator (unchanged) |
| Escalation | `opus` | Rare deep re-research when a first pass fails or the question is legally decisive |

### New env vars / config entries (`config.ts`, `.env.example`)

| Env var | Config field | Default | Applies to |
|---|---|---|---|
| `SUBAGENT_MODEL` | `subagentModel` | `haiku` | `case-file-researcher`, `web-researcher` |
| `CASELAW_SUBAGENT_MODEL` | `caselawSubagentModel` | `sonnet` | `case-law-researcher` |
| `COMPACTION_MODEL` | `compactionModel` | `haiku` | `compactHistory` / `summarizeChunk` |
| `ESCALATION_MODEL` | `escalationModel` | `opus` | new `deep-researcher` subagent |

Semantics: any value the SDK accepts (alias or full model ID). Setting a var to
`inherit` makes that agent run on the main orchestrator model (SDK-native), giving a
one-line rollback. Setting `ESCALATION_MODEL=''` (empty) disables the escalation
subagent entirely — it is not defined and not mentioned in delegation guidance.

### Changes

1. **`agent.ts` — `buildResearchAgents()`**: add `model: config.subagentModel` to
   `case-file-researcher` and `web-researcher`; `model: config.caselawSubagentModel`
   to `case-law-researcher`. Update the doc comment at lines 59–64 (which currently
   documents the omit-model behavior and names this exact extension point).

2. **`agent.ts` — new `deep-researcher` subagent** (defined in `buildResearchAgents()`,
   only when `config.escalationModel` is non-empty):
   - `model: config.escalationModel`, `maxTurns: config.agentSubagentMaxTurns`.
   - Tools: the union of the research toolsets — `CASE_FILE_RESEARCH_TOOLS` +
     `WEB_RESEARCH_TOOLS` + CourtListener tools when enabled — so one escalation can
     cross-check vault, web, and authority in a single isolated context.
   - Prompt: `RESEARCHER_PREAMBLE` + instructions that it is the escalation tier: be
     rigorous, verify against primary sources, state confidence and what could not be
     resolved. It inherits the same verified-citation discipline as the case-law
     researcher when citing authority.

3. **`agent.ts` — `buildDelegationGuidance()`**: add a `deep-researcher` bullet with
   explicit anti-overuse rules (kept in the stable/cached prompt prefix):
   - NEVER as first choice — always try the matching standard researcher first.
   - Escalate only when (a) the first pass returned an insufficient, conflicting, or
     low-confidence briefing, or (b) the question is legally decisive for the work
     product (e.g., the controlling authority an argument rests on).
   - It is expensive; one escalation per question, not per document.

4. **Compaction model**: `server.ts` passes `config.compactionModel` to
   `compactHistory(...)` instead of the run model (`compaction.ts` signatures
   unchanged — it already takes `model` as a parameter). Because compaction is a
   top-level `query()` (not an agent definition), the SDK's `inherit` alias does not
   apply there — `server.ts` maps `COMPACTION_MODEL=inherit` to the run's model
   itself, so `inherit` means the same thing across all four vars. Cost attribution
   keeps working because `computeRunCostUsd` receives the model string it actually
   used.

5. **`.env.example`**: document the four new vars with the ladder table above in
   comment form. Deploy yamls (`apphosting*.yaml`) are NOT changed — defaults are
   the desired production behavior; ops can override per environment later.

### What deliberately does not change

- The main orchestrator model, effort, fallback (`FALLBACK_MODEL`, already Opus 4.8
  for API-failure failover — distinct from quality escalation), and the doc-build loop.
- Existing context-isolation caps (`NESTED_TOOL_OUTPUT_MAX = 4000` etc.) — these
  already keep subagent tool dumps out of the main context.
- Intake/review background jobs (already on `gpt-5.4-mini` / `gemini-3.5-flash`).
- Pricing tables — `pricing.ts` already normalizes haiku/sonnet/opus model IDs.

## Error handling

- Invalid/unavailable model value: the SDK surfaces a model-resolution error on the
  subagent call; the main agent sees the Agent tool error and continues (its existing
  behavior for failed tool calls). `FALLBACK_MODEL` failover continues to cover
  overloads on the main thread.
- Empty-string values for the three researcher/compaction vars are treated as unset
  (fall back to defaults), matching existing config style; only `ESCALATION_MODEL=''`
  has disable semantics (documented in `.env.example`).

## Testing & verification

1. **Unit**: `buildResearchAgents()` emits the configured `model` per agent; the
   `deep-researcher` appears only when `escalationModel` is non-empty; CourtListener
   tool inclusion in `deep-researcher` follows the flag. Config defaults resolve as
   specified when env vars are unset/empty.
2. **Smoke (the one real unknown)**: run a delegation-triggering prompt under
   `LLM_PROVIDER=subscription` and confirm from the run's usage/billing events
   (`modelUsage`) that the subagent turn was billed to a haiku model — verifying
   per-agent model overrides are honored under the subscription provider, not just
   the native Anthropic path. If they are not honored, stop and reassess (do not
   ship silent same-model "savings").
3. **Compaction smoke**: a long-history run compacts successfully and its compaction
   cost line reports the haiku model.

## Rollback

Set all four vars to `inherit` (and `ESCALATION_MODEL=''`) in the environment — no
code change required.
