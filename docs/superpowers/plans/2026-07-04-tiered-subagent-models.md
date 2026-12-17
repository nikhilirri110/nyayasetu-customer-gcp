# Tiered Subagent Models Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run cheap subagents on Haiku, case-law research on Sonnet, and a rare Opus escalation researcher — all switchable via `.env` — per `docs/superpowers/specs/2026-07-04-tiered-subagent-models-design.md`.

**Architecture:** Add four model-tier entries to the existing `config.ts` singleton. Extract the research-subagent definitions from `agent.ts` into a new focused `src/research-agents.ts` module (testable without agent.ts's heavy imports), wiring per-agent `model` fields and a new `deep-researcher` escalation agent. Compaction gets its model from config via a small exported resolver.

**Tech Stack:** TypeScript (ESM, NodeNext), `@anthropic-ai/claude-agent-sdk` 0.3.185, vitest (tests live in `agent-worker/__tests__/*.test.ts`).

## Global Constraints

- All work under `agent-worker/`; run commands from that directory.
- Model env vars accept SDK aliases (`haiku`, `sonnet`, `opus`, `inherit`) or full model IDs. Defaults: `SUBAGENT_MODEL=haiku`, `CASELAW_SUBAGENT_MODEL=sonnet`, `COMPACTION_MODEL=haiku`, `ESCALATION_MODEL=opus`.
- Empty string = unset (fall back to default) for the first three vars; `ESCALATION_MODEL=''` DISABLES the deep-researcher.
- `COMPACTION_MODEL=inherit` must resolve to the run's model in our code (compaction is a top-level `query()`, not an agent definition, so the SDK alias doesn't apply there).
- Delegation guidance text is part of the cached prompt prefix — it must stay run-invariant (no per-run data).
- Test command: `npx vitest run __tests__/<file>` ; typecheck: `npm run typecheck`.

---

### Task 1: Config entries + .env.example

**Files:**
- Modify: `agent-worker/src/config.ts` (insert after `fallbackModel`, line ~47)
- Modify: `agent-worker/.env.example` (after the `ORCHESTRATOR_MODEL` block, line ~24)
- Test: `agent-worker/__tests__/config-models.test.ts`

**Interfaces:**
- Produces: `config.subagentModel: string`, `config.caselawSubagentModel: string`, `config.compactionModel: string`, `config.escalationModel: string` (empty string = escalation disabled).

- [ ] **Step 1: Write the failing test** — `__tests__/config-models.test.ts`:

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';

const KEYS = ['SUBAGENT_MODEL', 'CASELAW_SUBAGENT_MODEL', 'COMPACTION_MODEL', 'ESCALATION_MODEL'];
const saved = KEYS.map((k) => [k, process.env[k]] as const);

async function loadConfig(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  const { config } = await import('../src/config.js');
  return config;
}

afterEach(() => {
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('model tier config', () => {
  it('defaults to the haiku/sonnet/opus ladder when unset', async () => {
    const config = await loadConfig();
    expect(config.subagentModel).toBe('haiku');
    expect(config.caselawSubagentModel).toBe('sonnet');
    expect(config.compactionModel).toBe('haiku');
    expect(config.escalationModel).toBe('opus');
  });
  it('respects explicit overrides (full ids and aliases)', async () => {
    const config = await loadConfig({
      SUBAGENT_MODEL: 'claude-haiku-4-5-20251001',
      CASELAW_SUBAGENT_MODEL: 'inherit',
      COMPACTION_MODEL: 'sonnet',
      ESCALATION_MODEL: 'claude-opus-4-8',
    });
    expect(config.subagentModel).toBe('claude-haiku-4-5-20251001');
    expect(config.caselawSubagentModel).toBe('inherit');
    expect(config.compactionModel).toBe('sonnet');
    expect(config.escalationModel).toBe('claude-opus-4-8');
  });
  it('treats empty as unset, except ESCALATION_MODEL="" which disables', async () => {
    const config = await loadConfig({
      SUBAGENT_MODEL: '',
      CASELAW_SUBAGENT_MODEL: ' ',
      COMPACTION_MODEL: '',
      ESCALATION_MODEL: '',
    });
    expect(config.subagentModel).toBe('haiku');
    expect(config.caselawSubagentModel).toBe('sonnet');
    expect(config.compactionModel).toBe('haiku');
    expect(config.escalationModel).toBe('');
  });
});
```

- [ ] **Step 2: Run it — expect FAIL** (`config.subagentModel` undefined): `npx vitest run __tests__/config-models.test.ts`

- [ ] **Step 3: Implement** — in `src/config.ts`, insert directly after the `fallbackModel` entry:

```ts
  // ---- Subagent / auxiliary model tiers ----
  // The model ladder (docs/superpowers/specs/2026-07-04-tiered-subagent-models-design.md):
  //   haiku  — simple research subagents (vault/web) and history compaction
  //   sonnet — case-law researcher (the main orchestrator is set above)
  //   opus   — deep-researcher, the RARE escalation tier for hard legal questions
  // Values are SDK model aliases (which auto-track the newest version of each
  // family) or full model ids to pin. Set any to 'inherit' to run that piece on
  // the main orchestrator model instead (one-line rollback, no code change).
  subagentModel: (process.env.SUBAGENT_MODEL ?? '').trim() || 'haiku',
  caselawSubagentModel: (process.env.CASELAW_SUBAGENT_MODEL ?? '').trim() || 'sonnet',
  compactionModel: (process.env.COMPACTION_MODEL ?? '').trim() || 'haiku',
  // Escalation tier. ESCALATION_MODEL='' (empty) disables the deep-researcher
  // subagent entirely; unset defaults to opus.
  escalationModel: (process.env.ESCALATION_MODEL ?? 'opus').trim(),
```

And in `.env.example`, after the `ORCHESTRATOR_MODEL` line:

```bash
# --- Subagent / auxiliary model tiers (aliases auto-track newest versions) ---
# haiku -> simple vault/web researchers + history compaction
# sonnet -> case-law researcher   opus -> rare deep-researcher escalation
# Any accepts a full model id to pin, or 'inherit' to use the orchestrator model.
# SUBAGENT_MODEL=haiku
# CASELAW_SUBAGENT_MODEL=sonnet
# COMPACTION_MODEL=haiku
# Set ESCALATION_MODEL= (empty) to disable the deep-researcher entirely.
# ESCALATION_MODEL=opus
```

- [ ] **Step 4: Run test — expect PASS**, then `npm run typecheck`.
- [ ] **Step 5: Commit** — `feat(worker): model-tier config (SUBAGENT/CASELAW/COMPACTION/ESCALATION_MODEL)`

---

### Task 2: Extract research-agents.ts, wire models, add deep-researcher

**Files:**
- Create: `agent-worker/src/research-agents.ts`
- Modify: `agent-worker/src/agent.ts` (remove moved block, add import)
- Test: `agent-worker/__tests__/research-agents.test.ts`

**Interfaces:**
- Consumes: Task 1's config fields.
- Produces: `export function buildResearchAgents(courtListenerEnabled: boolean): Record<string, unknown>` and `export function buildDelegationGuidance(courtListenerEnabled: boolean): string` from `src/research-agents.ts` — same signatures `agent.ts` already calls.

- [ ] **Step 1: Write the failing test** — `__tests__/research-agents.test.ts`:

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';

const KEYS = ['SUBAGENT_MODEL', 'CASELAW_SUBAGENT_MODEL', 'ESCALATION_MODEL'];
const saved = KEYS.map((k) => [k, process.env[k]] as const);

async function load(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  return await import('../src/research-agents.js');
}

afterEach(() => {
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

type AgentDef = { model?: string; tools?: string[]; maxTurns?: number };

describe('buildResearchAgents model tiers', () => {
  it('puts simple researchers on subagentModel, case-law on caselawSubagentModel', async () => {
    const { buildResearchAgents } = await load();
    const agents = buildResearchAgents(true) as Record<string, AgentDef>;
    expect(agents['case-file-researcher'].model).toBe('haiku');
    expect(agents['web-researcher'].model).toBe('haiku');
    expect(agents['case-law-researcher'].model).toBe('sonnet');
  });
  it('defines deep-researcher on the escalation model with the union of research tools', async () => {
    const { buildResearchAgents } = await load();
    const agents = buildResearchAgents(true) as Record<string, AgentDef>;
    const deep = agents['deep-researcher'];
    expect(deep.model).toBe('opus');
    expect(deep.tools).toEqual(expect.arrayContaining([
      'mcp__councilgpt__fetch_file_content', 'WebSearch', 'WebFetch',
    ]));
    expect(deep.tools!.some((t) => t.startsWith('mcp__courtlistener'))).toBe(true);
  });
  it('omits CourtListener pieces when disabled', async () => {
    const { buildResearchAgents } = await load();
    const agents = buildResearchAgents(false) as Record<string, AgentDef>;
    expect(agents['case-law-researcher']).toBeUndefined();
    expect(agents['deep-researcher'].tools!.some((t) => t.startsWith('mcp__courtlistener'))).toBe(false);
  });
  it('ESCALATION_MODEL="" disables deep-researcher and its guidance', async () => {
    const { buildResearchAgents, buildDelegationGuidance } = await load({ ESCALATION_MODEL: '' });
    expect((buildResearchAgents(true) as Record<string, AgentDef>)['deep-researcher']).toBeUndefined();
    expect(buildDelegationGuidance(true)).not.toContain('deep-researcher');
  });
  it('mentions deep-researcher escalation rules in guidance when enabled', async () => {
    const { buildDelegationGuidance } = await load();
    const guidance = buildDelegationGuidance(true);
    expect(guidance).toContain('deep-researcher');
    expect(guidance).toContain('ESCALATION ONLY');
  });
});
```

(Verify the CourtListener MCP tool-name prefix in `src/tools/courtlistener-tools.ts:527` — adjust the `mcp__courtlistener` literal if the exported names use a different server name.)

- [ ] **Step 2: Run it — expect FAIL** (module not found).

- [ ] **Step 3: Create `src/research-agents.ts`** — move VERBATIM from `agent.ts` the whole researcher block: the `// ---` comment banner ending "…stay in the main agent." (starts ~line 20), `CASE_FILE_RESEARCH_TOOLS`, `WEB_RESEARCH_TOOLS`, `RESEARCHER_PREAMBLE`, `buildResearchAgents` (lines 66–163), and `buildDelegationGuidance` (lines 170–200). File header + imports:

```ts
/**
 * Research subagents (context isolation) and the delegation guidance that
 * advertises them to the main agent. Extracted from agent.ts so the model-tier
 * wiring is unit-testable without agent.ts's heavy imports.
 */
import { config } from './config.js';
import { COURTLISTENER_TOOL_NAMES } from './tools/courtlistener-tools.js';
```

Then apply these changes to the moved code:

1. `export function buildResearchAgents(...)` and `export function buildDelegationGuidance(...)`.
2. Replace the stale part of the doc comment above `buildResearchAgents` (the "model is omitted…" sentences) with:

```ts
/**
 * Build the `agents` map for query(). Only advertises subagents whose tools are
 * actually wired up (case-law only when CourtListener is enabled). Each agent
 * carries its own model tier (see config.ts): simple researchers run on
 * config.subagentModel (haiku), case-law on config.caselawSubagentModel
 * (sonnet), and the rare deep-researcher escalation on config.escalationModel
 * (opus). Context isolation still does the heavy lifting; the tiers trade
 * per-briefing cost against the legal weight of each task.
 */
```

3. Add to `case-file-researcher` and `web-researcher`: `model: config.subagentModel,` (after `maxTurns`).
4. Add to `case-law-researcher`: `model: config.caselawSubagentModel,`.
5. After the `case-law-researcher` block (still inside `buildResearchAgents`, before `return agents;`), add:

```ts
  // Escalation tier: a stronger-model researcher for the rare case where a
  // first-pass briefing wasn't good enough or the answer is legally decisive.
  // Gets the UNION of research tools so one escalation can cross-check vault,
  // web, and (when wired) case law in a single isolated context.
  if (config.escalationModel) {
    agents['deep-researcher'] = {
      description:
        'Escalation researcher on a stronger model. Use ONLY after a standard ' +
        "researcher's briefing was insufficient, conflicting, or low-confidence, or " +
        'when the answer is legally decisive. Cross-checks vault, web, and case law.',
      prompt: `${RESEARCHER_PREAMBLE}

You are the ESCALATION researcher: you run on a stronger model and are invoked only when a
first-pass briefing was not good enough or the question is decisive for the work product.
Be rigorous:
- Cross-check across sources: the case vault (list_vault / search_case_files /
  fetch_file_content), the public web (WebSearch / WebFetch), and — when available — the
  CourtListener case-law tools.
- Verify before asserting. When citing authority, follow the case-law discipline: confirm
  the holding via get_case_law_opinion and/or lookup_citations, fetch each opinion at most
  once, and NEVER state a reporter citation you did not get from a tool result.
- End the briefing with your confidence and an explicit list of anything you could NOT
  resolve, so the main agent knows the limits instead of papering over them.`,
      tools: [
        ...CASE_FILE_RESEARCH_TOOLS,
        ...WEB_RESEARCH_TOOLS,
        ...(courtListenerEnabled ? COURTLISTENER_TOOL_NAMES : []),
      ],
      maxTurns: config.agentSubagentMaxTurns,
      model: config.escalationModel,
    };
  }
```

6. In `buildDelegationGuidance`, add after the `caseLawBullet` const:

```ts
  const escalationBullet = config.escalationModel
    ? `\n- deep-researcher — ESCALATION ONLY (it runs on a much more expensive model). Never your
  first choice: always try the matching researcher above first. Escalate only when (a) a
  researcher's briefing came back insufficient, conflicting, or low-confidence on a point you
  must get right, or (b) the question is legally decisive for the work product (e.g. the
  controlling authority an argument rests on). It cross-checks the vault, the web, and case
  law in one pass. ONE escalation per question — never re-escalate the same question, and
  never use it for routine lookups.`
    : '';
```

and change the template so the bullet renders after the case-law bullet: `...source URLs.${caseLawBullet}${escalationBullet}` .

- [ ] **Step 4: Slim `agent.ts`** — delete the moved block; add `import { buildResearchAgents, buildDelegationGuidance } from './research-agents.js';`. If `COURTLISTENER_TOOL_NAMES` is still used elsewhere in agent.ts (line ~571 allowedTools), KEEP its existing import.

- [ ] **Step 5: Run tests — expect PASS**: `npx vitest run __tests__/research-agents.test.ts`, then `npm run typecheck` (catches any symbol left behind in agent.ts).

- [ ] **Step 6: Commit** — `feat(worker): tiered subagent models + opus deep-researcher escalation`

---

### Task 3: Compaction model

**Files:**
- Modify: `agent-worker/src/compaction.ts` (add exported resolver)
- Modify: `agent-worker/src/server.ts:166-172` (pass resolved model)
- Test: `agent-worker/__tests__/compaction-model.test.ts`

**Interfaces:**
- Consumes: `config.compactionModel` (Task 1).
- Produces: `export function resolveCompactionModel(runModel: string): string` in `compaction.ts`.

- [ ] **Step 1: Write the failing test** — `__tests__/compaction-model.test.ts`:

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';

const saved = process.env.COMPACTION_MODEL;

async function load(value?: string) {
  vi.resetModules();
  if (value === undefined) delete process.env.COMPACTION_MODEL;
  else process.env.COMPACTION_MODEL = value;
  return await import('../src/compaction.js');
}

afterEach(() => {
  if (saved === undefined) delete process.env.COMPACTION_MODEL;
  else process.env.COMPACTION_MODEL = saved;
});

describe('resolveCompactionModel', () => {
  it('defaults to haiku regardless of the run model', async () => {
    const { resolveCompactionModel } = await load();
    expect(resolveCompactionModel('claude-sonnet-5')).toBe('haiku');
  });
  it('inherit resolves to the run model (top-level query has no SDK inherit)', async () => {
    const { resolveCompactionModel } = await load('inherit');
    expect(resolveCompactionModel('claude-sonnet-5')).toBe('claude-sonnet-5');
  });
  it('a pinned id passes through', async () => {
    const { resolveCompactionModel } = await load('claude-haiku-4-5-20251001');
    expect(resolveCompactionModel('claude-sonnet-5')).toBe('claude-haiku-4-5-20251001');
  });
});
```

- [ ] **Step 2: Run it — expect FAIL** (not exported).

- [ ] **Step 3: Implement** — in `compaction.ts` (config is already imported):

```ts
/**
 * Model for the compaction summarizer. Compaction is a top-level query(), so the
 * SDK's agent-level 'inherit' alias does not apply — COMPACTION_MODEL=inherit is
 * resolved here to the run's own model instead, keeping 'inherit' meaning the
 * same thing across all four model-tier vars.
 */
export function resolveCompactionModel(runModel: string): string {
  const m = config.compactionModel;
  return !m || m === 'inherit' ? runModel : m;
}
```

In `server.ts`, extend the compaction import (`import { compactHistory, resolveCompactionModel } from './compaction.js';`) and change the `compactHistory` call's `model,` argument (line ~170) to `resolveCompactionModel(model),`.

- [ ] **Step 4: Run test — expect PASS**, then `npm run typecheck`.
- [ ] **Step 5: Commit** — `feat(worker): compaction summarizer on COMPACTION_MODEL (default haiku)`

---

### Task 4: Full verification

- [ ] **Step 1:** `npm run typecheck` and `npx vitest run` (all suites) — expect all green.
- [ ] **Step 2 (spec smoke — environment-dependent):** with the local `.env` (`LLM_PROVIDER=subscription`), start the worker (`npm run dev`) and trigger a delegation-inducing run; confirm in the run's usage events / `modelUsage` that the subagent turn billed to a haiku model and compaction (on a long chat) reports haiku. If local credentials/PB aren't available, report this as the remaining manual step instead of claiming it done. Per the spec: if the subscription provider ignores per-agent model overrides, STOP and reassess — do not ship.
- [ ] **Step 3:** Final commit of any stragglers; report results.
