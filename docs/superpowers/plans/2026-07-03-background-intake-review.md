# Durable Background Intake & Table Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move intake processing and table-review extraction off the Next.js request lifecycle onto the existing `lisa-agent-worker` Cloud Run service, so runs survive the browser closing.

**Architecture:** Extend the `agent_runs` collection with `kind`/`ref_id`/`payload`/`progress`; the existing Cloud Tasks → `POST /tasks/run` pipeline dispatches non-assistant kinds to new job handlers inside the worker. Thin Next.js routes create+enqueue runs and return immediately. Results land in the existing `intakeSessions`/`tableReview` records; the UI tracks them via PocketBase realtime.

**Tech Stack:** TypeScript, Next.js 16 (app router), PocketBase, Express worker (`agent-worker/`), Cloud Tasks, AI SDK (`ai` v6, `@ai-sdk/openai`, `@ai-sdk/google`), vitest.

**Spec:** `docs/superpowers/specs/2026-07-03-background-intake-review-design.md`

## Global Constraints

- Worker code (`agent-worker/src`) is ESM — **relative imports MUST use the `.js` suffix** (e.g. `import { config } from './config.js'`), matching every existing file there.
- App code uses the `@/` path alias; worker code must NOT import from the app (`lib/`, `app/`) and vice versa — the worker is an independently-built package.
- Worker uses zod `^3.25`; the app uses zod `^4.3.6`. Ported schemas in the worker use the worker's zod. Do not try to share schema modules across the boundary.
- The Claude-only model guard (`claudeOnly()` in `lib/agent-runs-server.ts`) applies ONLY to assistant runs. Job runs stamp their own model (`gpt-5.4-mini` etc.) — do NOT route job model names through `claudeOnly`.
- Package managers: repo root uses **bun** (`bun install`, `bunx vitest run`); `agent-worker/` uses **npm** with `--legacy-peer-deps` (matches its Dockerfile).
- Never log or persist `auth_token` values anywhere new.
- Commit after every task with the trailer: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`
- All commands below run from the repo root `/Users/hemanthkumar/Documents/GitHub/councilgpt/lisa` unless a `cd` is shown.

## File Structure

| File | Responsibility |
|---|---|
| `agent-worker/scripts/setup-pocketbase.mjs` (modify) | add `kind`/`ref_id`/`payload`/`progress` to `agent_runs`; add `documents` file field to `intakeSessions` |
| `agent-worker/src/config.ts` (modify) | job-related env: API keys, models, deadline, concurrency |
| `agent-worker/src/runs.ts` (modify) | extend `AgentRun` type |
| `agent-worker/src/billing.ts` (create) | `billRunCost` moved out of `server.ts` (shared with jobs) |
| `agent-worker/src/notify.ts` (modify) | add `notifyJobComplete` (no chat-presence gating, custom link) |
| `agent-worker/src/jobs/llm.ts` (create) | AI SDK models for jobs + cost estimation |
| `agent-worker/src/jobs/documents.ts` (create) | fetch + extract text from a `documents` record (port of `lib/extract-document-text.ts`) |
| `agent-worker/src/jobs/intake-content.ts` (create) | intake zod schemas, prompts, summary builders, transcript parsing (port of app intake routes) |
| `agent-worker/src/jobs/intake.ts` (create) | `runIntakeJob` — transcribe/extract → summarize → merge case summary |
| `agent-worker/src/jobs/review-cells.ts` (create) | pure work-list builder + cell-merge (unit-tested) |
| `agent-worker/src/jobs/review.ts` (create) | `runReviewJob` — bounded-concurrency extraction + read-merge-write flush |
| `agent-worker/src/jobs/dispatch.ts` (create) | generic job lifecycle: claim, quota, cancel poll, deadline, billing, terminal status, push |
| `agent-worker/src/server.ts` (modify) | route non-assistant kinds to `runJob` |
| `agent-worker/__tests__/*.test.ts` (create) | vitest unit tests for the pure modules |
| `lib/agent-runs-server.ts` (modify) | `createJobRun`, `findActiveJobRun` (with stale-reap) |
| `app/api/intake/process/route.ts` (create) | thin producer route for intake jobs |
| `app/api/review/run/route.ts` (create) | thin producer route for review jobs (dedups active runs) |
| `app/dashboard/[caseId]/intake/page.tsx` (modify) | create-session flows call `/api/intake/process` |
| `app/dashboard/[caseId]/intake/[id]/page.tsx` (modify) | realtime instead of polling; process-based summary; retry |
| `app/dashboard/[caseId]/review/[id]/page.tsx` (modify) | active-run state, start/cancel, realtime merge fix |
| `components/table-review-data-table.tsx` (modify) | run buttons start server runs; spinner derived from active run; progress + cancel UI |
| `app/api/intake/{summary,transcribe,extract}/route.ts`, `app/api/review/extract/route.ts` (delete) | superseded by worker handlers |
| `docs/INFRASTRUCTURE.md` (modify) | new worker env/secrets, deploy notes |

---

### Task 1: PocketBase schema — job fields

**Files:**
- Modify: `agent-worker/scripts/setup-pocketbase.mjs`

**Interfaces:**
- Produces: `agent_runs.kind` (select `assistant|intake|review`), `agent_runs.ref_id` (text), `agent_runs.payload` (json), `agent_runs.progress` (json); `intakeSessions.documents` (file, multi). Later tasks read/write these exact field names.

- [ ] **Step 1: Add the new fields to the `agent_runs` definition**

In the `collections` array, inside the `agent_runs` entry's `fields` array, add after the `text('case_id'),` line:

```js
      // Job routing: which handler runs this row. Absent/'' (all historical
      // rows) means the assistant agent — fully backward compatible.
      { name: 'kind', type: 'select', maxSelect: 1, values: ['assistant', 'intake', 'review'] },
      // The domain record this job operates on (intakeSessions id / tableReview
      // id). Plain text so the app can filter active runs per record cheaply.
      text('ref_id'),
      json('payload'), // kind-specific job input, e.g. { sessionId } / { tableId, columnIds }
      json('progress'), // kind-specific live progress, e.g. { total, completed, failed }
```

- [ ] **Step 2: Add the `intakeSessions` field-add entry**

Append to the `collections` array (before the closing `];`):

```js
  {
    // EXISTS in every real deployment (created by the app long ago) — this
    // entry only ADDS the `documents` field used by the background intake
    // worker (uploaded PDFs/DOCX/TXT ride on the session record so the worker
    // can download them). The create-if-missing branch would produce an
    // incomplete collection on a blank PB; that's fine for local throwaways.
    name: 'intakeSessions',
    type: 'base',
    fields: [
      { name: 'documents', type: 'file', maxSelect: 20, maxSize: 52428800 },
    ],
  },
```

- [ ] **Step 3: Run the setup script against the target PocketBase**

```bash
cd agent-worker
PB_ADMIN_EMAIL=<superuser email> PB_ADMIN_PASSWORD=<password> npm run setup:pb
```

Expected output includes:
```
✓ agent_runs: added fields kind, ref_id, payload, progress
✓ intakeSessions: added fields documents
```
(If the credentials aren't available in this session, verify the script instead with a dry read: `node --check scripts/setup-pocketbase.mjs` — and flag the pending `setup:pb` run in the final report.)

- [ ] **Step 4: Commit**

```bash
git add agent-worker/scripts/setup-pocketbase.mjs
git commit -m "feat(schema): job fields on agent_runs + intake documents field"
```

---

### Task 2: Worker deps, config, and test harness

**Files:**
- Modify: `agent-worker/package.json`
- Modify: `agent-worker/src/config.ts`

**Interfaces:**
- Produces: `config.openaiApiKey`, `config.geminiApiKey`, `config.jobAiModel` (default `gpt-5.4-mini`), `config.transcribeModel` (default `gemini-3.5-flash`), `config.jobMaxMs` (default 15 min), `config.jobConcurrency` (default 6). `npm test` runs vitest on `agent-worker/__tests__`.

- [ ] **Step 1: Install runtime deps (versions match the repo root) and vitest**

```bash
cd agent-worker
npm install ai@^6.0.149 @ai-sdk/openai@^3.0.51 @ai-sdk/google@^3.0.59 --legacy-peer-deps
npm install -D vitest@^3 --legacy-peer-deps
```

- [ ] **Step 2: Add the test script**

In `agent-worker/package.json` `scripts`, add:

```json
    "test": "vitest run",
```

Tests will live in `agent-worker/__tests__/` — outside `src/`, so `tsc` (whose include is `src`) never compiles them into `dist/`.

- [ ] **Step 3: Add job config to `agent-worker/src/config.ts`**

Inside the `config` object, after the `courtlistenerBaseUrl` entry, add:

```ts
  // ---- Background jobs (intake / table-review extraction) ----
  // These reuse the app's lightweight-model setup: OpenAI for extraction and
  // structured summaries (AI_MODEL), Gemini for audio transcription. Keys are
  // optional at boot — a job whose key is missing fails THAT run with a clear
  // error instead of blocking assistant runs.
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  jobAiModel: process.env.AI_MODEL ?? 'gpt-5.4-mini',
  transcribeModel: process.env.TRANSCRIBE_MODEL ?? 'gemini-3.5-flash',
  // Wall-clock deadline for a single job run (well under the assistant's
  // MAX_RUN_MS — jobs are lighter). On expiry the job is aborted and the cells
  // finished so far are kept; a retry naturally resumes the remainder.
  jobMaxMs: Number(process.env.JOB_MAX_MS ?? 15 * 60_000),
  // Parallel cell extractions per review run.
  jobConcurrency: Number(process.env.JOB_CONCURRENCY ?? 6),
```

- [ ] **Step 4: Typecheck**

```bash
cd agent-worker && npm run typecheck
```
Expected: exits 0.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/package.json agent-worker/package-lock.json agent-worker/src/config.ts
git commit -m "feat(worker): job config + AI SDK deps + vitest harness"
```

---

### Task 3: Worker `AgentRun` type + job LLM module

**Files:**
- Modify: `agent-worker/src/runs.ts`
- Create: `agent-worker/src/jobs/llm.ts`
- Test: `agent-worker/__tests__/llm.test.ts`

**Interfaces:**
- Produces: `AgentRun.kind?/ref_id?/payload?/progress?`; `jobModel(modelId?): LanguageModel`; `transcriptionModel(): LanguageModel`; `estimateJobCost(modelId: string, usage: JobUsage | undefined): number` where `JobUsage = { inputTokens?, outputTokens?, promptTokens?, completionTokens? }`.

- [ ] **Step 1: Write the failing test**

Create `agent-worker/__tests__/llm.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { estimateJobCost } from '../src/jobs/llm.js';

describe('estimateJobCost', () => {
  it('prices gpt-5.4-mini usage (AI SDK v6 field names)', () => {
    // 1M input @ $0.75 + 1M output @ $4.50
    expect(estimateJobCost('gpt-5.4-mini', { inputTokens: 1_000_000, outputTokens: 1_000_000 })).toBeCloseTo(5.25, 6);
  });
  it('falls back to legacy prompt/completion field names', () => {
    expect(estimateJobCost('gpt-5.4-mini', { promptTokens: 2_000_000, completionTokens: 0 })).toBeCloseTo(1.5, 6);
  });
  it('returns 0 for unknown models and missing usage', () => {
    expect(estimateJobCost('some-model', { inputTokens: 500 })).toBe(0);
    expect(estimateJobCost('gpt-5.4-mini', undefined)).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
cd agent-worker && npm test
```
Expected: FAIL — cannot resolve `../src/jobs/llm.js`.

- [ ] **Step 3: Implement `agent-worker/src/jobs/llm.ts`**

```ts
/**
 * LLM providers for background jobs (intake summaries, review-cell extraction,
 * audio transcription). These mirror the app's lightweight-route setup —
 * OpenAI chat models for text/structured output, Gemini for transcription —
 * and are entirely separate from the Claude Agent SDK the assistant uses.
 */
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';
import { config } from '../config.js';

export function jobModel(modelId: string = config.jobAiModel): LanguageModel {
  if (!config.openaiApiKey) throw new Error('OPENAI_API_KEY is not configured on the worker');
  return createOpenAI({ apiKey: config.openaiApiKey }).chat(modelId) as unknown as LanguageModel;
}

export function transcriptionModel(): LanguageModel {
  if (!config.geminiApiKey) throw new Error('GEMINI_API_KEY is not configured on the worker');
  return createGoogleGenerativeAI({ apiKey: config.geminiApiKey })(config.transcribeModel) as unknown as LanguageModel;
}

// USD per 1M tokens for the job utility models. Assistant-run (Claude) pricing
// lives in pricing.ts / the editable global record; these cheap models get a
// local map. Unknown model → cost 0 (never blocks a run over a price gap).
const JOB_PRICING: Record<string, { input: number; output: number }> = {
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
  'gpt-5.4-nano': { input: 0.2, output: 1.25 },
  'gemini-3.5-flash': { input: 0.3, output: 2.5 },
};

export type JobUsage = {
  inputTokens?: number;
  outputTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
};

export function estimateJobCost(modelId: string, usage: JobUsage | undefined): number {
  if (!usage) return 0;
  const price = JOB_PRICING[modelId];
  if (!price) return 0;
  const input = usage.inputTokens ?? usage.promptTokens ?? 0;
  const output = usage.outputTokens ?? usage.completionTokens ?? 0;
  return (input * price.input + output * price.output) / 1_000_000;
}
```

- [ ] **Step 4: Extend the `AgentRun` interface in `agent-worker/src/runs.ts`**

In the `AgentRun` interface (after `cancel_requested?: boolean;`), add:

```ts
  /** '' / absent / 'assistant' → the Claude agent; 'intake' / 'review' → job handlers. */
  kind?: 'assistant' | 'intake' | 'review' | '';
  /** Domain record this job targets (intakeSessions id / tableReview id). */
  ref_id?: string;
  payload?: Record<string, unknown>;
  progress?: Record<string, unknown>;
```

Also update the schema doc-comment at the top of the file to list the four new fields.

- [ ] **Step 5: Run tests + typecheck**

```bash
cd agent-worker && npm test && npm run typecheck
```
Expected: 3 tests PASS; tsc exits 0.

- [ ] **Step 6: Commit**

```bash
git add agent-worker/src/runs.ts agent-worker/src/jobs/llm.ts agent-worker/__tests__/llm.test.ts
git commit -m "feat(worker): job LLM providers + cost estimation + run type fields"
```

---

### Task 4: Worker document-text module

**Files:**
- Create: `agent-worker/src/jobs/documents.ts`
- Test: `agent-worker/__tests__/documents.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `extractTextFromBuffer(buffer: ArrayBuffer, fileName: string, fileType: string): Promise<{ text: string; status: 'success'|'unsupported'|'error'; error?: string }>` and `fetchDocumentText(pb: PocketBase, documentId: string, maxLength?: number): Promise<{ text: string; fileName: string; fileType: string; success: boolean; error?: string }>`.

This is a port of `lib/extract-document-text.ts` with two changes: the PocketBase client is a **parameter** (the worker passes its admin/user client — no `@/lib/pocketbase` singleton), and the file URL uses `config.pocketbaseUrl`.

- [ ] **Step 1: Write the failing test**

Create `agent-worker/__tests__/documents.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { extractTextFromBuffer } from '../src/jobs/documents.js';

const buf = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe('extractTextFromBuffer', () => {
  it('decodes plain-text files', async () => {
    const res = await extractTextFromBuffer(buf('hello world'), 'notes.txt', 'text/plain');
    expect(res.status).toBe('success');
    expect(res.text).toBe('hello world');
  });
  it('reports unsupported types', async () => {
    const res = await extractTextFromBuffer(buf('x'), 'img.png', 'image/png');
    expect(res.status).toBe('unsupported');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
cd agent-worker && npm test
```
Expected: FAIL — cannot resolve `../src/jobs/documents.js`.

- [ ] **Step 3: Implement `agent-worker/src/jobs/documents.ts`**

Copy the entire contents of `lib/extract-document-text.ts` (repo root) into the new file, then make exactly these changes:

1. Delete the line `import pb from "@/lib/pocketbase"` and add:
   ```ts
   import type PocketBase from 'pocketbase';
   import { config } from '../config.js';
   ```
2. In `getDocumentFileUrl`, replace the `pbUrl` assignment with:
   ```ts
   const pbUrl = config.pocketbaseUrl;
   ```
3. Change the `fetchDocumentText` signature to accept the client:
   ```ts
   export async function fetchDocumentText(
     pb: PocketBase,
     documentId: string,
     maxLength = 30000
   ): Promise<{
   ```
   (body unchanged — it already uses `pb.collection("documents")`).

Everything else (PDF via `unpdf`, DOCX via `mammoth`, the plain-text fallbacks) stays verbatim — both libraries are already worker dependencies.

- [ ] **Step 4: Run tests + typecheck**

```bash
cd agent-worker && npm test && npm run typecheck
```
Expected: all PASS, tsc exits 0.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/src/jobs/documents.ts agent-worker/__tests__/documents.test.ts
git commit -m "feat(worker): document text extraction for jobs"
```

---

### Task 5: Intake content module (schemas, prompts, builders)

**Files:**
- Create: `agent-worker/src/jobs/intake-content.ts`
- Test: `agent-worker/__tests__/intake-content.test.ts`

**Interfaces:**
- Produces (all exported): `summarySchema` (zod), `combinedCaseSummarySchema` (zod), `summaryPrompt(caseType: string, transcript: string): string`, `mergePrompt(caseType: string, sessionCount: number, sessionBlocks: string[]): string`, `buildCaseSummary(summary, title?, created?): string`, `buildNextSteps(nextSteps): string`, `parseTranscriptIntoSegments(text: string): TranscriptSegment[]`, `type TranscriptSegment = { text: string; timestamp: number; chunkIndex: number }`, `TRANSCRIBE_PROMPT: string`.

- [ ] **Step 1: Write the failing test**

Create `agent-worker/__tests__/intake-content.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { parseTranscriptIntoSegments, buildNextSteps } from '../src/jobs/intake-content.js';

describe('parseTranscriptIntoSegments', () => {
  it('splits on [MM:SS] timestamps', () => {
    const segs = parseTranscriptIntoSegments('intro [00:30] first part [01:15] second part');
    expect(segs).toEqual([
      { text: 'intro', timestamp: 0, chunkIndex: 0 },
      { text: 'first part', timestamp: 30, chunkIndex: 1 },
      { text: 'second part', timestamp: 75, chunkIndex: 2 },
    ]);
  });
  it('falls back to paragraphs when no timestamps', () => {
    const segs = parseTranscriptIntoSegments('para one\n\npara two');
    expect(segs).toHaveLength(2);
    expect(segs[1]).toEqual({ text: 'para two', timestamp: 0, chunkIndex: 1 });
  });
});

describe('buildNextSteps', () => {
  it('sorts immediate before soon before later', () => {
    const out = buildNextSteps([
      { action: 'B', priority: 'later', assignee: 'staff' },
      { action: 'A', priority: 'immediate', assignee: 'lawyer' },
    ]);
    expect(out.split('\n')[0]).toBe('[IMMEDIATE] A (lawyer)');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
cd agent-worker && npm test
```
Expected: FAIL — cannot resolve `../src/jobs/intake-content.js`.

- [ ] **Step 3: Implement `agent-worker/src/jobs/intake-content.ts`**

Create the module with this skeleton, filling the marked sections by **verbatim copy from the app source** (the ported code has zero behavioral changes):

```ts
/**
 * Intake summarization content: zod schemas, prompts, and formatting builders.
 * Ported verbatim from app/api/intake/{summary,transcribe}/route.ts so the
 * worker produces byte-identical summaries to the old in-request routes.
 * Pure module — no PocketBase, no LLM calls (see intake.ts for those).
 */
import { z } from 'zod';

export type TranscriptSegment = { text: string; timestamp: number; chunkIndex: number };

// ── Schemas ──
// Copy `summarySchema` from app/api/intake/summary/route.ts:9-76 verbatim,
// adding `export`.
// Copy `combinedCaseSummarySchema` from app/api/intake/summary/route.ts:292-313
// verbatim, adding `export`.

// ── Prompts ──
export function summaryPrompt(caseType: string, transcript: string): string {
  return `<the full template literal that app/api/intake/summary/route.ts:97-125
passes to generateObject, with its two interpolations changed to
${'${caseType || "General"}'} and ${'${transcript}'}>`;
}

export function mergePrompt(caseType: string, sessionCount: number, sessionBlocks: string[]): string {
  return `<the full template literal from app/api/intake/summary/route.ts:202-216,
with interpolations ${'${sessionCount}'}, ${'${caseType || "General"}'} and
${'${sessionBlocks.join("\\n\\n")}'}>`;
}

// The audio-transcription instruction text — copy the template literal passed
// as the text part in app/api/intake/transcribe/route.ts:69-79 verbatim.
export const TRANSCRIBE_PROMPT = `...`;

// ── Builders ──
// Copy `buildNextSteps` (summary/route.ts:315-323) and `buildCaseSummary`
// (summary/route.ts:325-388) verbatim, adding `export` to each.
// Copy `parseTranscriptIntoSegments` (transcribe/route.ts:138-175) verbatim,
// adding `export` and the TranscriptSegment return type.
```

The `<...>` markers above are copy instructions for the implementer, not literal content — the finished file contains the real copied code with no markers.

- [ ] **Step 4: Run tests + typecheck**

```bash
cd agent-worker && npm test && npm run typecheck
```
Expected: all PASS (the copied `parseTranscriptIntoSegments` satisfies the test exactly), tsc exits 0.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/src/jobs/intake-content.ts agent-worker/__tests__/intake-content.test.ts
git commit -m "feat(worker): port intake schemas, prompts, and builders"
```

---

### Task 6: Review pure logic — work list + merge

**Files:**
- Create: `agent-worker/src/jobs/review-cells.ts`
- Test: `agent-worker/__tests__/review-cells.test.ts`

**Interfaces:**
- Produces:
  - `type ReviewColumn = { id: string; name: string; config?: { id?: string; label?: string; format?: string; prompt: string } }`
  - `type WorkItem = { rowId: string; documentId: string; documentName: string; columnId: string; prompt: string; format?: string }`
  - `type CellResult = { rowId: string; columnId: string; value: string; citation: string }`
  - `buildWorkList(rows: any[], columns: ReviewColumn[], columnIds?: string[], rowIds?: string[]): WorkItem[]`
  - `mergeCellResults(rows: any[], results: CellResult[]): { rows: any[]; applied: number }`

- [ ] **Step 1: Write the failing test**

Create `agent-worker/__tests__/review-cells.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { buildWorkList, mergeCellResults } from '../src/jobs/review-cells.js';

const columns = [
  { id: 'amount', name: 'Amount', config: { prompt: 'Extract the amount', format: 'currency' } },
  { id: 'notes', name: 'Notes' }, // no config → never runnable
];
const rows = [
  { id: 'r1', documentId: 'd1', documentName: 'a.pdf', amount: '' },
  { id: 'r2', documentId: 'd2', documentName: 'b.pdf', amount: '$5' }, // filled → skip
  { id: 'r3', documentId: 'd3', amount: '', _meta_amount: { locked: true } }, // locked → skip
  { id: 'r4', amount: '' }, // no documentId → skip
];

describe('buildWorkList', () => {
  it('includes only empty, unlocked cells of configured columns with a document', () => {
    const work = buildWorkList(rows, columns);
    expect(work).toEqual([
      { rowId: 'r1', documentId: 'd1', documentName: 'a.pdf', columnId: 'amount', prompt: 'Extract the amount', format: 'currency' },
    ]);
  });
  it('respects column and row scoping', () => {
    expect(buildWorkList(rows, columns, ['other-col'])).toEqual([]);
    expect(buildWorkList(rows, columns, undefined, ['r2', 'r3'])).toEqual([]);
    expect(buildWorkList(rows, columns, ['amount'], ['r1'])).toHaveLength(1);
  });
});

describe('mergeCellResults', () => {
  it('writes value + citation meta into empty cells only', () => {
    const { rows: next, applied } = mergeCellResults(rows, [
      { rowId: 'r1', columnId: 'amount', value: '$10', citation: 'page 2' },
      { rowId: 'r2', columnId: 'amount', value: '$99', citation: 'x' }, // user filled since → skipped
      { rowId: 'r3', columnId: 'amount', value: '$1', citation: 'y' }, // locked → skipped
    ]);
    expect(applied).toBe(1);
    expect(next[0].amount).toBe('$10');
    expect(next[0]._meta_amount).toEqual({ citation: 'page 2' });
    expect(next[1].amount).toBe('$5');
    expect(next[2].amount).toBe('');
    expect(rows[0].amount).toBe(''); // input not mutated
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
cd agent-worker && npm test
```
Expected: FAIL — cannot resolve `../src/jobs/review-cells.js`.

- [ ] **Step 3: Implement `agent-worker/src/jobs/review-cells.ts`**

```ts
/**
 * Pure logic for table-review extraction runs.
 *
 * buildWorkList: which cells need extracting — empty, unlocked cells of
 * configured columns, optionally scoped to specific columns/rows. Skipping
 * filled cells is what makes retries and re-runs natural resumes.
 *
 * mergeCellResults: applies extraction results onto a FRESH copy of the rows
 * (read-merge-write). A cell the user filled or locked since the work list was
 * built is left alone — user edits always win over the machine.
 */

export type ReviewColumn = {
  id: string;
  name: string;
  config?: { id?: string; label?: string; format?: string; prompt: string };
};

export type WorkItem = {
  rowId: string;
  documentId: string;
  documentName: string;
  columnId: string;
  prompt: string;
  format?: string;
};

export type CellResult = { rowId: string; columnId: string; value: string; citation: string };

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

export function buildWorkList(
  rows: any[],
  columns: ReviewColumn[],
  columnIds?: string[],
  rowIds?: string[],
): WorkItem[] {
  const wantedCols = columns.filter(
    (c) => c?.config?.prompt && (!columnIds?.length || columnIds.includes(c.id)),
  );
  const items: WorkItem[] = [];
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.documentId) continue;
    if (rowIds?.length && !rowIds.includes(row.id)) continue;
    for (const col of wantedCols) {
      if (!isEmpty(row[col.id])) continue;
      const meta = row[`_meta_${col.id}`];
      if (meta && typeof meta === 'object' && (meta as any).locked) continue;
      items.push({
        rowId: row.id,
        documentId: String(row.documentId),
        documentName: String(row.documentName || ''),
        columnId: col.id,
        prompt: col.config!.prompt,
        format: col.config!.format,
      });
    }
  }
  return items;
}

export function mergeCellResults(
  rows: any[],
  results: CellResult[],
): { rows: any[]; applied: number } {
  const byRow = new Map<string, CellResult[]>();
  for (const r of results) {
    const list = byRow.get(r.rowId) ?? [];
    list.push(r);
    byRow.set(r.rowId, list);
  }
  let applied = 0;
  const next = rows.map((row) => {
    const hits = row && byRow.get(row.id);
    if (!hits) return row;
    let out = row;
    for (const hit of hits) {
      const meta = (out[`_meta_${hit.columnId}`] as Record<string, unknown>) || {};
      if (!isEmpty(out[hit.columnId]) || meta.locked) continue;
      out = {
        ...out,
        [hit.columnId]: hit.value,
        [`_meta_${hit.columnId}`]: { ...meta, citation: hit.citation },
      };
      applied++;
    }
    return out;
  });
  return { rows: next, applied };
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd agent-worker && npm test
```
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/src/jobs/review-cells.ts agent-worker/__tests__/review-cells.test.ts
git commit -m "feat(worker): review work-list builder and cell merge (tested)"
```

---

### Task 7: Intake job handler

**Files:**
- Create: `agent-worker/src/jobs/intake.ts`

**Interfaces:**
- Consumes: `jobModel`, `transcriptionModel`, `estimateJobCost` (Task 3); `extractTextFromBuffer` (Task 4); everything from `intake-content.ts` (Task 5).
- Produces: `runIntakeJob(ctx: JobContext): Promise<JobResult>` — the shared types live here and are imported by `review.ts`/`dispatch.ts`:
  ```ts
  export interface JobContext {
    run: AgentRun;
    runId: string;
    pb: PocketBase;            // admin when configured, else user-scoped
    signal: AbortSignal;
    progress: (p: Record<string, unknown>) => void;
    addCost: (usd: number) => void;
  }
  export interface JobResult { title: string; body: string; link: string }
  ```

- [ ] **Step 1: Implement `agent-worker/src/jobs/intake.ts`**

```ts
/**
 * Intake background job: turn an intakeSessions record's raw source (audio /
 * uploaded documents / pasted text) into a transcript + structured summary,
 * then refresh the case-level merged summary. Stages are idempotent — a Cloud
 * Tasks redelivery or user Retry skips work whose output is already persisted
 * (transcript present → no re-transcription).
 */
import { generateObject, generateText } from 'ai';
import type PocketBase from 'pocketbase';
import type { AgentRun } from '../runs.js';
import { config } from '../config.js';
import { jobModel, transcriptionModel, estimateJobCost } from './llm.js';
import { extractTextFromBuffer } from './documents.js';
import {
  summarySchema,
  combinedCaseSummarySchema,
  summaryPrompt,
  mergePrompt,
  buildCaseSummary,
  buildNextSteps,
  parseTranscriptIntoSegments,
  TRANSCRIBE_PROMPT,
  type TranscriptSegment,
} from './intake-content.js';

export interface JobContext {
  run: AgentRun;
  runId: string;
  pb: PocketBase;
  signal: AbortSignal;
  progress: (p: Record<string, unknown>) => void;
  addCost: (usd: number) => void;
}

export interface JobResult {
  title: string;
  body: string;
  link: string;
}

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

function checkAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error('cancelled');
}

export async function runIntakeJob(ctx: JobContext): Promise<JobResult> {
  const { pb, signal } = ctx;
  const sessionId = String((ctx.run.payload as any)?.sessionId || '');
  if (!sessionId) throw new Error('intake run has no payload.sessionId');

  const session: any = await pb.collection('intakeSessions').getOne(sessionId);
  try {
    return await processSession(ctx, session);
  } catch (err) {
    // Mirror the failure onto the session so the UI shows a Retry affordance
    // even if the user never looks at the run row. Cancellation is not an error.
    if (!signal.aborted) {
      await pb.collection('intakeSessions').update(sessionId, { status: 'error' }).catch(() => {});
    }
    throw err;
  }
}

async function processSession(ctx: JobContext, session: any): Promise<JobResult> {
  const { pb, signal } = ctx;

  let caseType = '';
  if (session.caseId) {
    try {
      caseType = ((await pb.collection('cases').getOne(session.caseId)) as any)?.caseType || '';
    } catch {
      /* non-fatal */
    }
  }

  // ── Stage 1: ensure a transcript (idempotent — skipped when present) ──
  let segments: TranscriptSegment[] = Array.isArray(session.transcript) ? session.transcript : [];
  if (!segments.length) {
    if ((session.sourceType === 'audio_upload' || session.sourceType === 'recording') && session.audioFile) {
      ctx.progress({ stage: 'transcribing' });
      segments = await transcribeAudio(ctx, session);
    } else if (session.sourceType === 'document') {
      ctx.progress({ stage: 'extracting' });
      segments = await extractDocuments(ctx, session);
    }
    if (segments.length) {
      await pb.collection('intakeSessions').update(session.id, { transcript: segments, status: 'processing' });
    }
  }
  if (!segments.length) throw new Error('No transcript or source content available for this session');
  checkAborted(signal);

  // ── Stage 2: structured summary ──
  ctx.progress({ stage: 'summarizing' });
  const transcriptText = segments.map((s) => s.text).join(' ');
  const result = await generateObject({
    model: jobModel(),
    schema: summarySchema,
    prompt: summaryPrompt(caseType, transcriptText),
    abortSignal: signal,
  });
  ctx.addCost(estimateJobCost(config.jobAiModel, result.usage as any));
  await pb.collection('intakeSessions').update(session.id, { summary: result.object, status: 'completed' });
  checkAborted(signal);

  // ── Stage 3: merged case-level summary ──
  if (session.caseId) {
    ctx.progress({ stage: 'merging' });
    await updateCaseSummary(ctx, session.caseId, caseType);
  }

  ctx.progress({ stage: 'done' });
  const overview = (result.object as any)?.overview || 'Summary ready.';
  return {
    title: 'Intake processing complete',
    body: overview,
    link: `/dashboard/${session.caseId}/intake/${session.id}`,
  };
}

async function transcribeAudio(ctx: JobContext, session: any): Promise<TranscriptSegment[]> {
  const { pb } = ctx;
  const audioUrl = pb.files.getURL(session, session.audioFile);
  const res = await fetch(audioUrl);
  if (!res.ok) throw new Error(`Failed to download audio file (HTTP ${res.status})`);
  const audioBase64 = Buffer.from(await res.arrayBuffer()).toString('base64');
  const ext = String(session.audioFile).split('.').pop()?.toLowerCase() || 'webm';

  const result = await generateText({
    model: transcriptionModel(),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'file', data: audioBase64, mediaType: AUDIO_MIME[ext] || 'audio/webm' },
          { type: 'text', text: TRANSCRIBE_PROMPT },
        ],
      },
    ],
    abortSignal: ctx.signal,
  });
  ctx.addCost(estimateJobCost(config.transcribeModel, result.usage as any));
  return parseTranscriptIntoSegments(result.text);
}

async function extractDocuments(ctx: JobContext, session: any): Promise<TranscriptSegment[]> {
  const { pb } = ctx;
  const files: string[] = Array.isArray(session.documents)
    ? session.documents
    : session.documents
      ? [session.documents]
      : [];
  if (!files.length) throw new Error('No documents attached to this session');

  const texts: string[] = [];
  for (const fileName of files) {
    checkAborted(ctx.signal);
    try {
      const res = await fetch(pb.files.getURL(session, fileName));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const extracted = await extractTextFromBuffer(await res.arrayBuffer(), fileName, '');
      texts.push(`--- ${fileName} ---\n${extracted.text || '[Error: Could not extract text from this file]'}`);
    } catch (err) {
      console.error(`[intake] failed to extract ${fileName}:`, (err as Error).message);
      texts.push(`--- ${fileName} ---\n[Error: Could not extract text from this file]`);
    }
  }

  const fullText = texts.join('\n\n');
  const paragraphs = fullText.split(/\n\n+/).filter((p) => p.trim());
  await pb
    .collection('intakeSessions')
    .update(session.id, { metadata: { ...(session.metadata || {}), documentNames: files, documentCount: files.length } })
    .catch(() => {});
  return paragraphs.map((text, i) => ({ text: text.trim(), timestamp: 0, chunkIndex: i }));
}

/**
 * Port of updateCaseSummary from app/api/intake/summary/route.ts:165-290 —
 * merge all completed sessions of the case into cases.summary / cases.nextSteps.
 */
async function updateCaseSummary(ctx: JobContext, caseId: string, caseType: string): Promise<void> {
  const { pb } = ctx;
  const sessions = await pb.collection('intakeSessions').getFullList({
    filter: `caseId = "${caseId}" && status = "completed"`,
    sort: 'created',
    fields: 'id,title,summary,created,duration',
  });
  const completed = sessions.filter((s: any) => s.summary);
  if (!completed.length) return;

  if (completed.length === 1) {
    const only = completed[0] as any;
    await pb.collection('cases').update(caseId, {
      summary: buildCaseSummary(only.summary, only.title, only.created),
      nextSteps: buildNextSteps(only.summary.nextSteps || []),
    });
    return;
  }

  const sessionBlocks = completed.map((s: any, i: number) => {
    const formatted = buildCaseSummary(s.summary, s.title, s.created);
    return `=== INTAKE SESSION ${i + 1}: "${s.title}" (${new Date(s.created).toLocaleDateString()}) ===\n${formatted}`;
  });
  const combined = await generateObject({
    model: jobModel(),
    schema: combinedCaseSummarySchema,
    prompt: mergePrompt(caseType, completed.length, sessionBlocks),
    abortSignal: ctx.signal,
  });
  ctx.addCost(estimateJobCost(config.jobAiModel, combined.usage as any));
  const merged = combined.object as any;

  // Copy the `sections` assembly from app/api/intake/summary/route.ts:222-284
  // VERBATIM here (the long if-chain building UNIFIED CASE SUMMARY /
  // INTAKE SESSIONS / CLIENT / ALL PARTIES / ... / NEXT STEPS), ending with:
  const sections: string[] = [];
  // <verbatim copied section-building code>
  await pb.collection('cases').update(caseId, {
    summary: sections.join('\n\n'),
    nextSteps: merged.allNextSteps.join('\n'),
  });
}
```

The `<verbatim copied section-building code>` marker means: copy lines 222–284 of `app/api/intake/summary/route.ts` into that spot unchanged. The finished file contains no markers.

- [ ] **Step 2: Typecheck**

```bash
cd agent-worker && npm run typecheck
```
Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add agent-worker/src/jobs/intake.ts
git commit -m "feat(worker): intake job handler (transcribe/extract → summarize → merge)"
```

---

### Task 8: Review job handler

**Files:**
- Create: `agent-worker/src/jobs/review.ts`

**Interfaces:**
- Consumes: `JobContext`/`JobResult` (Task 7), `buildWorkList`/`mergeCellResults`/`WorkItem`/`CellResult` (Task 6), `fetchDocumentText` (Task 4), `jobModel`/`estimateJobCost` (Task 3).
- Produces: `runReviewJob(ctx: JobContext): Promise<JobResult>`. Progress shape written to `run.progress`: `{ total: number, completed: number, failed: Array<{rowId, columnId, error}> }`.

- [ ] **Step 1: Implement `agent-worker/src/jobs/review.ts`**

```ts
/**
 * Table-review background job: extract every requested (row × column) cell
 * with bounded concurrency, flushing results into the tableReview record as
 * chunks complete via read-merge-write (so concurrent user edits are never
 * clobbered — mergeCellResults skips cells the user filled or locked since).
 * Because buildWorkList skips filled cells, a retry/re-run resumes naturally.
 */
import { generateText } from 'ai';
import type PocketBase from 'pocketbase';
import { config } from '../config.js';
import { jobModel, estimateJobCost } from './llm.js';
import { fetchDocumentText } from './documents.js';
import { buildWorkList, mergeCellResults, type WorkItem, type CellResult } from './review-cells.js';
import type { JobContext, JobResult } from './intake.js';

export async function runReviewJob(ctx: JobContext): Promise<JobResult> {
  const { pb, signal } = ctx;
  const payload = (ctx.run.payload as any) || {};
  const tableId = String(payload.tableId || '');
  if (!tableId) throw new Error('review run has no payload.tableId');

  const table: any = await pb.collection('tableReview').getOne(tableId);
  const work = buildWorkList(table.rows || [], table.columns || [], payload.columnIds, payload.rowIds);
  const link = `/dashboard/${table.caseId}/review/${tableId}`;

  const failed: Array<{ rowId: string; columnId: string; error: string }> = [];
  let completed = 0;
  ctx.progress({ total: work.length, completed, failed });
  if (!work.length) {
    return { title: 'Review extraction complete', body: 'All requested cells already had values.', link };
  }

  for (let i = 0; i < work.length; i += config.jobConcurrency) {
    if (signal.aborted) break;
    const chunk = work.slice(i, i + config.jobConcurrency);
    const settled = await Promise.allSettled(chunk.map((item) => extractCell(ctx, item)));

    const ok: CellResult[] = [];
    settled.forEach((s, idx) => {
      const item = chunk[idx];
      if (s.status === 'fulfilled' && s.value.success) {
        ok.push({ rowId: item.rowId, columnId: item.columnId, value: s.value.value, citation: s.value.citation });
      } else {
        const error = s.status === 'fulfilled' ? s.value.error || 'extraction failed' : String((s.reason as Error)?.message ?? s.reason);
        failed.push({ rowId: item.rowId, columnId: item.columnId, error: error.slice(0, 500) });
      }
    });

    completed += chunk.length;
    if (ok.length) await flushCellResults(pb, tableId, ok);
    ctx.progress({ total: work.length, completed, failed });
  }

  const succeeded = completed - failed.length;
  return {
    title: signal.aborted ? 'Review extraction stopped' : 'Review extraction complete',
    body: `${succeeded} of ${work.length} cells extracted${failed.length ? `, ${failed.length} failed` : ''}.`,
    link,
  };
}

/**
 * One cell: fetch the document text, ask the model for {value, citation}.
 * Never throws for model/document problems — returns success:false so one bad
 * cell can't sink the run. Port of extractSingle in app/api/review/extract.
 */
async function extractCell(
  ctx: JobContext,
  item: WorkItem,
): Promise<{ success: boolean; value: string; citation: string; error?: string }> {
  const doc = await fetchDocumentText(ctx.pb, item.documentId);
  const docText = doc.text || `Document: ${doc.fileName || item.documentName || item.documentId}`;

  let formatInstruction = '';
  if (item.format === 'yes-no') formatInstruction = 'Respond with exactly "Yes" or "No".';
  else if (item.format === 'date') formatInstruction = 'Respond with the date in YYYY-MM-DD format.';
  else if (item.format === 'number' || item.format === 'currency')
    formatInstruction = 'Respond with only the numeric value (no currency symbols or text).';
  else if (item.format === 'bulleted-list') formatInstruction = 'Respond with each item on a new line.';

  const systemPrompt = `You are an expert legal document analyst. Your task is to extract specific information from documents with precision.

You MUST respond in this exact JSON format:
{
  "value": "<the extracted value>",
  "citation": "<the exact quote or passage from the document that supports your answer, max 300 chars>"
}

Rules:
- "value" must contain only the extracted data, clean and concise
- "citation" must be a verbatim excerpt from the document text that supports your extraction
- If the information is not found, set value to "N/A" and citation to "Not found in document"
${formatInstruction ? `- ${formatInstruction}` : ''}
- Return ONLY valid JSON, no markdown or extra text`;

  const userPrompt = `${item.prompt}

Document content:
${docText}

File name: ${doc.fileName || item.documentName}

Extract the "${item.columnId}" from this document.`;

  try {
    const result = await generateText({
      model: jobModel(),
      system: systemPrompt,
      prompt: userPrompt,
      temperature: 0.2,
      abortSignal: ctx.signal,
    });
    ctx.addCost(estimateJobCost(config.jobAiModel, result.usage as any));

    let value = '';
    let citation = '';
    try {
      const jsonStr = result.text.trim().replace(/^```json?\s*/i, '').replace(/\s*```$/i, '').trim();
      const parsed = JSON.parse(jsonStr);
      value = String(parsed.value || '').trim();
      citation = String(parsed.citation || '').trim();
    } catch {
      value = result.text.trim();
    }
    return { success: true, value, citation };
  } catch (err) {
    return { success: false, value: 'N/A', citation: '', error: (err as Error).message };
  }
}

/**
 * Read-merge-write with retry: re-read the record so we merge onto the LATEST
 * rows (the user may have edited cells since), apply only our results into
 * still-empty cells, write back. Retried on transient PB errors.
 */
async function flushCellResults(pb: PocketBase, tableId: string, results: CellResult[]): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fresh: any = await pb.collection('tableReview').getOne(tableId);
      const { rows } = mergeCellResults(fresh.rows || [], results);
      await pb.collection('tableReview').update(tableId, { rows });
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw new Error(`failed to persist extracted cells: ${(lastErr as Error)?.message ?? lastErr}`);
}
```

- [ ] **Step 2: Typecheck**

```bash
cd agent-worker && npm run typecheck
```
Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add agent-worker/src/jobs/review.ts
git commit -m "feat(worker): review extraction job handler"
```

---

### Task 9: Dispatch, billing extraction, notify, server hook

**Files:**
- Create: `agent-worker/src/billing.ts`
- Create: `agent-worker/src/jobs/dispatch.ts`
- Modify: `agent-worker/src/notify.ts`
- Modify: `agent-worker/src/server.ts`

**Interfaces:**
- Consumes: `runIntakeJob`/`runReviewJob`/`JobContext` (Tasks 7–8); `markRunning`/`makeRunPatcher`/`isCancelled`/`completeRun`/`failRun`/`cancelRun` (existing `runs.ts`); `refreshLimitsFromGlobal`/`isOverCap` (existing `limits.ts`).
- Produces: `billRunCost(billPb, userId, costUsd, runId)` exported from `billing.ts`; `notifyJobComplete(pb, { userId, runId, title, body, link, success })`; `runJob({ kind, run, runId, adminPb, userPb, writePb, res })` returning the Express response.

- [ ] **Step 1: Extract billing into `agent-worker/src/billing.ts`**

Move the entire `billRunCost` function (currently `agent-worker/src/server.ts:382-426`, including its doc comment) into the new file verbatim, with this header and export:

```ts
/** Run-cost billing shared by assistant runs and background jobs. */
import {
  recordMonthlyUsage,
  currentPeriodKey,
  periodKeyOf,
  firstOfMonthUtcIso,
} from './limits.js';

export async function billRunCost(billPb: any, userId: string, costUsd: number, runId: string): Promise<void> {
  // <moved body, unchanged>
}
```

In `server.ts`: delete the moved function, remove the now-unused `recordMonthlyUsage`/`currentPeriodKey`/`periodKeyOf`/`firstOfMonthUtcIso` names from the `./limits.js` import (keep `refreshLimitsFromGlobal`/`isOverCap`), and add `import { billRunCost } from './billing.js';`.

- [ ] **Step 2: Add `notifyJobComplete` to `agent-worker/src/notify.ts`**

Append:

```ts
/**
 * Push for background jobs (intake / review). Unlike notifyRunComplete there is
 * no chat-presence gating — jobs have no chat screen streaming the result in
 * front of the user — and the deep link points at the domain page instead.
 */
export async function notifyJobComplete(
  pb: PocketBase,
  opts: { userId: string; runId: string; title: string; body: string; link: string; success: boolean },
): Promise<void> {
  if (!ensureInit()) return;
  const tokens = await tokensForUser(pb, opts.userId);
  if (!tokens.length) return;
  try {
    await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: opts.title, body: opts.body },
      data: {
        type: opts.success ? 'run_completed' : 'run_failed',
        runId: opts.runId,
        link: opts.link,
      },
      webpush: { fcmOptions: { link: opts.link } },
      apns: {
        payload: {
          aps: { alert: { title: opts.title, body: opts.body }, sound: 'default', badge: 1 },
          runId: opts.runId,
          link: opts.link,
        },
      },
      android: { priority: 'high' },
    });
  } catch (err) {
    console.warn('[notify] FCM job send failed:', (err as Error).message);
  }
}
```

- [ ] **Step 3: Implement `agent-worker/src/jobs/dispatch.ts`**

```ts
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

const HANDLERS: Record<string, (ctx: JobContext) => Promise<JobResult>> = {
  intake: runIntakeJob,
  review: runReviewJob,
};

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

  const readPb = adminPb ?? userPb;
  const abort = new AbortController();
  const cancelPoll = setInterval(async () => {
    if (await isCancelled(readPb, runId)) abort.abort();
  }, 3000);
  const deadline = setTimeout(() => abort.abort(), config.jobMaxMs);
  if (typeof deadline.unref === 'function') deadline.unref();

  const patcher = makeRunPatcher(writePb, runId);
  let totalCost = 0;
  const ctx: JobContext = {
    run,
    runId,
    pb: readPb,
    signal: abort.signal,
    progress: (p) => patcher.patch({ progress: p }),
    addCost: (usd) => {
      if (usd > 0) totalCost += usd;
    },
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

    await markRunning(writePb, runId, config.jobAiModel);

    const result = await handler(ctx);
    await patcher.final();
    await billRunCost(readPb, run.user_id, totalCost, runId);

    if (abort.signal.aborted) {
      await cancelRun(writePb, runId);
      console.log(`[job ${runId}] cancelled — billed $${totalCost.toFixed(6)} for partial usage`);
      return res.status(200).json({ ok: true, cancelled: true });
    }

    await completeRun(writePb, runId, { contentJson: null, finalText: '', usage: null, cost: totalCost });
    await notifyJobComplete(readPb, {
      userId: run.user_id,
      runId,
      title: result.title,
      body: pushPreview(result.body) || result.title,
      link: result.link,
      success: true,
    }).catch(() => {});
    return res.status(200).json({ ok: true });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    await patcher.final().catch(() => {});
    await billRunCost(readPb, run.user_id, totalCost, runId).catch(() => {});
    if (abort.signal.aborted) {
      // Cancellation / deadline surfaced as a throw from the handler.
      await cancelRun(writePb, runId).catch(() => {});
      return res.status(200).json({ ok: true, cancelled: true });
    }
    console.error(`[job ${runId}] failed:`, msg);
    await failRun(writePb, runId, msg).catch(() => {});
    await notifyJobComplete(readPb, {
      userId: run.user_id,
      runId,
      title: kind === 'intake' ? 'Intake processing failed' : 'Review extraction failed',
      body: 'Something went wrong. Open the page to retry.',
      link: kind === 'intake' ? `/dashboard/${run.case_id || ''}/intake` : `/dashboard/${run.case_id || ''}/review`,
      success: false,
    }).catch(() => {});
    // 500 lets Cloud Tasks retry transient failures (same as assistant runs).
    return res.status(500).json({ error: msg });
  } finally {
    clearInterval(cancelPoll);
    clearTimeout(deadline);
  }
}
```

- [ ] **Step 4: Hook the dispatcher into `agent-worker/src/server.ts`**

Immediately after the concurrent-redelivery guard block (the `if (run.status === 'running') { ... }` that ends around line 103), insert:

```ts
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
```

Add the import at the top: `import { runJob } from './jobs/dispatch.js';`

- [ ] **Step 5: Typecheck + tests**

```bash
cd agent-worker && npm run typecheck && npm test
```
Expected: exits 0, all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add agent-worker/src/billing.ts agent-worker/src/jobs/dispatch.ts agent-worker/src/notify.ts agent-worker/src/server.ts
git commit -m "feat(worker): dispatch intake/review job kinds through /tasks/run"
```

---

### Task 10: App producers — `createJobRun`, active-run lookup, thin routes

**Files:**
- Modify: `lib/agent-runs-server.ts`
- Create: `app/api/intake/process/route.ts`
- Create: `app/api/review/run/route.ts`

**Interfaces:**
- Consumes: existing `enforceQuota`, `enqueueRun`, `quotaErrorBody`, `pocketbaseUrl`/`setupPocketBaseAuth`.
- Produces:
  - `createJobRun({ pb, userId, kind: 'intake'|'review', refId, caseId?, payload, token }): Promise<string>`
  - `findActiveJobRun(pb, kind, refId): Promise<{ id: string; status: string } | null>` (reaps stale job runs first)
  - `POST /api/intake/process` body `{ sessionId }` → `{ runId }`
  - `POST /api/review/run` body `{ tableId, columnIds?, rowIds? }` → `{ runId, existing?: true }`
  - Both return 402 with the standard quota body when over cap.

- [ ] **Step 1: Add job-run helpers to `lib/agent-runs-server.ts`**

Append after `enqueueRun`:

```ts
export type JobKind = 'intake' | 'review';

export interface CreateJobRunArgs {
  pb: PocketBase;
  userId: string;
  kind: JobKind;
  /** The domain record the job targets (intakeSessions id / tableReview id). */
  refId: string;
  caseId?: string;
  payload: Record<string, unknown>;
  token: string;
}

/**
 * Durable background job run (intake processing / review extraction). Same
 * lifecycle as assistant runs — created queued, executed by the worker via
 * Cloud Tasks — but carries kind + payload instead of a chat message.
 */
export async function createJobRun(args: CreateJobRunArgs): Promise<string> {
  await enforceQuota(args.pb, args.userId);
  const run = await args.pb.collection('agent_runs').create({
    user_id: args.userId,
    ...(args.caseId ? { case_id: args.caseId } : {}),
    kind: args.kind,
    ref_id: args.refId,
    payload: args.payload,
    status: 'queued',
    auth_token: args.token,
  });
  return run.id;
}

/**
 * The non-terminal job run for a domain record, if any. Reaps stale runs for
 * that record first (same TTL as chat runs) so a dead worker can't leave a
 * phantom "already running" forever.
 */
export async function findActiveJobRun(
  pb: PocketBase,
  kind: JobKind,
  refId: string,
): Promise<{ id: string; status: string } | null> {
  const activeFilter = `kind = "${kind}" && ref_id = "${refId}" && (status = "queued" || status = "running")`;
  try {
    const candidates = await pb.collection('agent_runs').getFullList({ filter: activeFilter, fields: 'id,status,updated' });
    const now = Date.now();
    for (const r of candidates as any[]) {
      const updatedAt = Date.parse(String(r.updated).replace(' ', 'T'));
      if (Number.isFinite(updatedAt) && now - updatedAt > RUN_STALE_MS) {
        await pb
          .collection('agent_runs')
          .update(r.id, {
            status: 'failed',
            error: 'The background worker stopped responding. Please retry.',
            finished_at: new Date().toISOString(),
          })
          .catch(() => {});
      } else {
        return { id: r.id, status: r.status };
      }
    }
  } catch {
    /* lookup is best-effort */
  }
  return null;
}
```

Note: `RUN_STALE_MS` is the module-level constant already used by `reapStaleRuns` in this file — reuse it, do not redeclare. If it is currently declared inside `reapStaleRuns`, hoist it to module scope.

- [ ] **Step 2: Create `app/api/intake/process/route.ts`**

```ts
/**
 * Thin producer: hands intake processing (transcription/extraction/summary) to
 * the background worker and returns immediately. The heavy work happens on
 * Cloud Run regardless of what the browser does afterwards.
 */
import PocketBase from 'pocketbase';
import { pocketbaseUrl, setupPocketBaseAuth } from '@/lib/assistant-utils';
import { createJobRun, enqueueRun, findActiveJobRun } from '@/lib/agent-runs-server';
import { quotaErrorBody } from '@/lib/usage-limits';

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const { sessionId } = await req.json();
    if (!sessionId) return Response.json({ error: 'sessionId required' }, { status: 400 });

    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const pb = new PocketBase(pocketbaseUrl);
    setupPocketBaseAuth(pb, authHeader);
    if (!token || !pb.authStore.isValid || !pb.authStore.record?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = pb.authStore.record.id;

    // Access check: the user-scoped client must be able to read the session.
    const session = await pb.collection('intakeSessions').getOne(sessionId);

    const existing = await findActiveJobRun(pb, 'intake', sessionId);
    if (existing) return Response.json({ runId: existing.id, existing: true });

    const runId = await createJobRun({
      pb,
      userId,
      kind: 'intake',
      refId: sessionId,
      caseId: (session as any).caseId,
      payload: { sessionId },
      token,
    });
    await pb.collection('intakeSessions').update(sessionId, { status: 'processing' }).catch(() => {});
    await enqueueRun(runId, token);
    return Response.json({ runId });
  } catch (error: any) {
    const quota = quotaErrorBody(error);
    if (quota) return Response.json(quota, { status: 402 });
    console.error('intake process error:', error);
    return Response.json({ error: error?.message || 'Failed to start intake processing' }, { status: 500 });
  }
}
```

- [ ] **Step 3: Create `app/api/review/run/route.ts`**

```ts
/**
 * Thin producer: starts a durable review-extraction run for a table (optionally
 * scoped to columns/rows). Dedups — if a run is already active for the table,
 * returns it instead of double-extracting.
 */
import PocketBase from 'pocketbase';
import { pocketbaseUrl, setupPocketBaseAuth } from '@/lib/assistant-utils';
import { createJobRun, enqueueRun, findActiveJobRun } from '@/lib/agent-runs-server';
import { quotaErrorBody } from '@/lib/usage-limits';

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const { tableId, columnIds, rowIds } = await req.json();
    if (!tableId) return Response.json({ error: 'tableId required' }, { status: 400 });

    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const pb = new PocketBase(pocketbaseUrl);
    setupPocketBaseAuth(pb, authHeader);
    if (!token || !pb.authStore.isValid || !pb.authStore.record?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = pb.authStore.record.id;

    // Access check: the user-scoped client must be able to read the table.
    const table = await pb.collection('tableReview').getOne(tableId);

    const existing = await findActiveJobRun(pb, 'review', tableId);
    if (existing) return Response.json({ runId: existing.id, existing: true });

    const runId = await createJobRun({
      pb,
      userId,
      kind: 'review',
      refId: tableId,
      caseId: (table as any).caseId,
      payload: {
        tableId,
        ...(Array.isArray(columnIds) && columnIds.length ? { columnIds } : {}),
        ...(Array.isArray(rowIds) && rowIds.length ? { rowIds } : {}),
      },
      token,
    });
    await enqueueRun(runId, token);
    return Response.json({ runId });
  } catch (error: any) {
    const quota = quotaErrorBody(error);
    if (quota) return Response.json(quota, { status: 402 });
    console.error('review run error:', error);
    return Response.json({ error: error?.message || 'Failed to start review extraction' }, { status: 500 });
  }
}
```

- [ ] **Step 4: Lint + typecheck the app**

```bash
bun run lint && bunx tsc --noEmit
```
Expected: no new errors (pre-existing warnings acceptable).

- [ ] **Step 5: Commit**

```bash
git add lib/agent-runs-server.ts app/api/intake/process app/api/review/run
git commit -m "feat(api): thin producer routes for background intake & review runs"
```

---

### Task 11: Intake UI — create flows + detail page realtime

**Files:**
- Modify: `app/dashboard/[caseId]/intake/page.tsx`
- Modify: `app/dashboard/[caseId]/intake/[id]/page.tsx`

**Interfaces:**
- Consumes: `POST /api/intake/process` (Task 10); `intakeSessions.documents` field (Task 1).

- [ ] **Step 1: Add a shared start helper in `intake/page.tsx`**

Inside `IntakePage` (above `onCreateSession`), add:

```ts
  // Hand processing to the background worker — the run survives navigation,
  // tab close, and long audio (no more serverless maxDuration ceiling).
  const startProcessing = async (sessionId: string) => {
    const res = await fetch('/api/intake/process', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${pb.authStore.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId }),
    })
    if (res.status === 402) {
      toast.error('Monthly spending limit reached')
    } else if (!res.ok) {
      toast.error('Failed to start processing — open the session to retry')
    }
  }
```

- [ ] **Step 2: Rewire the three source-type branches in `onCreateSession`**

**Text branch** — replace the `fetch('/api/intake/summary', ...)` fire-and-forget call (currently after the transcript update) with:

```ts
        await startProcessing(created.id)
```

**Audio branch** — replace the `fetch('/api/intake/transcribe', ...)` fire-and-forget call with:

```ts
        await startProcessing(created.id)
```

**Document branch** — replace the whole `fetch('/api/intake/extract', ...)` block (FormData POST to the API) with an upload to the session record followed by the job start:

```ts
        const formData = new FormData()
        createFiles.forEach(file => {
          formData.append('documents', file)
        })
        await pb.collection("intakeSessions").update(created.id, formData)
        await startProcessing(created.id)
```

- [ ] **Step 3: Detail page — replace polling with realtime**

In `app/dashboard/[caseId]/intake/[id]/page.tsx`, replace the entire "Poll for processing completion" `useEffect` (lines ~185-226) with a realtime subscription:

```ts
  // ── Live session updates (worker writes transcript/summary/status) ──
  const lastStatusRef = useRef<string | null>(null)
  useEffect(() => {
    if (!sessionId) return
    let unsubscribe: (() => void) | null = null
    pb.collection("intakeSessions")
      .subscribe<IntakeSession>(sessionId, (e) => {
        if (e.action !== 'update') return
        // A live recording's own periodic saves also arrive here — don't let
        // them clobber the in-progress local recording state.
        if (isRecordingRef.current) return
        const updated = e.record
        setSession(updated)
        if (updated.transcript?.length) {
          setSegments(updated.transcript)
          segmentsRef.current = updated.transcript
          segmentIndexRef.current = updated.transcript.length
        }
        if (updated.summary) setSummary(updated.summary)
        if (updated.cards) setCards(updated.cards)
        if (updated.status !== lastStatusRef.current) {
          if (updated.status === 'completed') toast.success("Processing complete")
          else if (updated.status === 'error') toast.error("Processing failed — you can retry")
          lastStatusRef.current = updated.status
        }
      })
      .then((unsub) => { unsubscribe = unsub })
      .catch((err) => console.warn("intake realtime subscribe failed:", err))
    return () => { if (unsubscribe) unsubscribe() }
  }, [sessionId])
```

- [ ] **Step 4: Route summary generation through the worker**

Replace the body of `handleGenerateSummary` (lines ~322-365) with:

```ts
  const handleGenerateSummary = useCallback(async () => {
    setIsSummarizing(true)
    try {
      const res = await fetch('/api/intake/process', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${pb.authStore.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sessionId }),
      })
      if (res.status === 402) {
        toast.error('Monthly spending limit reached')
        return
      }
      if (!res.ok) throw new Error('Failed to start processing')
      setSession(prev => prev ? { ...prev, status: 'processing' } : null)
      toast.success("Processing started — it keeps running even if you leave this page")
    } catch (e) {
      console.error("Failed to start summary processing:", e)
      toast.error("Failed to start processing")
    } finally {
      setIsSummarizing(false)
    }
  }, [sessionId])
```

(The summary itself now arrives via the realtime subscription. `handleStopRecording` and the "Generate Summary" button keep calling `handleGenerateSummary` — the button doubles as the Retry affordance when `status === 'error'`.)

Also in `handleRecoverAudio`, replace `if (segmentsRef.current.length > 0) handleGenerateSummary()` with `await handleGenerateSummary()` — the worker now transcribes recovered audio even when no browser transcript exists.

- [ ] **Step 5: Verify in the running app**

```bash
bun run lint && bunx tsc --noEmit
```
Then manually (worker + app running per Task 14): create a **text** intake session, confirm the detail page flips to Completed via realtime without a reload.

- [ ] **Step 6: Commit**

```bash
git add "app/dashboard/[caseId]/intake/page.tsx" "app/dashboard/[caseId]/intake/[id]/page.tsx"
git commit -m "feat(intake): durable background processing + realtime session updates"
```

---

### Task 12: Review UI — server-run extraction

**Files:**
- Modify: `app/dashboard/[caseId]/review/[id]/page.tsx`
- Modify: `components/table-review-data-table.tsx`

**Interfaces:**
- Consumes: `POST /api/review/run` (Task 10); `agent_runs` realtime (owner rule); `run.progress = { total, completed, failed[] }` (Task 8).
- Produces: data-table props `activeRun?: ReviewRunInfo | null`, `onStartRun?: (columnIds?: string[]) => void | Promise<void>`, `onCancelRun?: () => void`, where `ReviewRunInfo = { id: string; status: string; progress?: { total: number; completed: number; failed?: Array<{ rowId: string; columnId: string; error: string }> }; payload?: { columnIds?: string[]; rowIds?: string[] } }`.

- [ ] **Step 1: Page — active-run state, start/cancel, run realtime**

In `app/dashboard/[caseId]/review/[id]/page.tsx` add below the `review` state:

```ts
  type ReviewRunInfo = {
    id: string
    status: string
    progress?: { total: number; completed: number; failed?: Array<{ rowId: string; columnId: string; error: string }> }
    payload?: { columnIds?: string[]; rowIds?: string[] }
  }
  const [activeRun, setActiveRun] = useState<ReviewRunInfo | null>(null)

  // Discover an in-flight extraction run on load (it survived a reload/close).
  useEffect(() => {
    if (!params?.id) return
    ;(async () => {
      try {
        const res = await pb.collection('agent_runs').getList(1, 1, {
          filter: `kind = "review" && ref_id = "${params.id}" && (status = "queued" || status = "running")`,
          sort: '-created',
        })
        if (res.items[0]) setActiveRun(res.items[0] as unknown as ReviewRunInfo)
      } catch { /* best-effort */ }
    })()
  }, [params?.id])

  // Track the active run live; on terminal status, reload the table and clear.
  useEffect(() => {
    if (!activeRun?.id) return
    let unsub: (() => void) | null = null
    pb.collection('agent_runs')
      .subscribe(activeRun.id, (e) => {
        const rec = e.record as unknown as ReviewRunInfo & { error?: string }
        if (['completed', 'failed', 'cancelled'].includes(rec.status)) {
          setActiveRun(null)
          if (rec.status === 'completed') toast.success('Extraction finished')
          if (rec.status === 'failed') toast.error(`Extraction failed: ${rec.error || 'unknown error'}`)
          if (rec.status === 'cancelled') toast.info('Extraction cancelled')
          load()
        } else {
          setActiveRun(rec)
        }
      })
      .then((u) => { unsub = u })
      .catch(() => {})
    return () => { if (unsub) unsub() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRun?.id])

  const handleStartRun = useCallback(async (columnIds?: string[], rowIds?: string[]) => {
    if (!params?.id) return
    const res = await fetch('/api/review/run', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${pb.authStore.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ tableId: params.id, columnIds, rowIds }),
    })
    if (res.status === 402) { toast.error('Monthly spending limit reached'); return }
    if (!res.ok) { toast.error('Failed to start extraction'); return }
    const { runId, existing } = await res.json()
    setActiveRun({ id: runId, status: 'queued', payload: { columnIds, rowIds } })
    toast.success(existing
      ? 'An extraction is already running for this table'
      : 'Extraction started — it keeps running even if you close this page')
  }, [params?.id])

  const handleCancelRun = useCallback(async () => {
    if (!activeRun?.id) return
    try {
      await pb.collection('agent_runs').update(activeRun.id, { cancel_requested: true })
      toast.info('Cancelling…')
    } catch {
      toast.error('Failed to cancel')
    }
  }, [activeRun?.id])
```

- [ ] **Step 2: Page — merge (don't skip) remote updates during local edits**

In the tableReview realtime subscription handler, replace:

```ts
        if (e.action === "update") {
          // Only apply remote updates if we have no pending local changes
          if (pendingUpdatesRef.current.size === 0) {
            const updated = migrateReviewData(e.record)
            setReview(updated)
          }
        }
```

with:

```ts
        if (e.action === "update") {
          // Apply the remote snapshot, re-overlaying any unsaved local edits so
          // a worker flush can't clobber what the user is typing — and worker
          // results appear live even mid-edit.
          const updated = migrateReviewData(e.record)
          if (pendingUpdatesRef.current.size > 0) {
            updated.rows = (updated.rows || []).map((row: any) => {
              let out = row
              for (const [, u] of pendingUpdatesRef.current) {
                if (u.rowId === row.id) out = { ...out, [u.columnName]: u.value }
              }
              return out
            })
          }
          setReview(updated)
        }
```

- [ ] **Step 3: Page — pass the new props to the data table**

Where `<TableReviewDataTable ... />` is rendered, add:

```tsx
            activeRun={activeRun}
            onStartRun={handleStartRun}
            onCancelRun={handleCancelRun}
```

- [ ] **Step 4: Data table — props + run handlers**

In `components/table-review-data-table.tsx`:

1. Export the run-info type and extend the component's props interface:

```ts
export type ReviewRunInfo = {
  id: string
  status: string
  progress?: { total: number; completed: number; failed?: Array<{ rowId: string; columnId: string; error: string }> }
  payload?: { columnIds?: string[]; rowIds?: string[] }
}
```
```ts
  activeRun?: ReviewRunInfo | null
  onStartRun?: (columnIds?: string[], rowIds?: string[]) => void | Promise<void>
  onCancelRun?: () => void
```
(and destructure `activeRun`, `onStartRun`, `onCancelRun` in the component signature).

2. Replace the whole `handleRunAll` callback (lines ~558-644) with:

```ts
  // ── Run a column: hand off to a durable server-side run ─────────
  const handleRunAll = React.useCallback(
    (columnName: string) => {
      const column = columns.find((col) => col.id === columnName)
      if (!column?.config) {
        toast.error("Column not configured. Please configure the column first.")
        return
      }
      void onStartRun?.([columnName])
    },
    [columns, onStartRun]
  )
```

3. Replace the whole `handleRunAllColumns` callback (lines ~1523-1547) with:

```ts
  // ── Run all configured columns via one durable server-side run ──
  const handleRunAllColumns = React.useCallback(() => {
    const runnableColumns = columns.filter((column) => column.config)
    if (!runnableColumns.length) {
      toast.info("Add and configure at least one column to run extraction.")
      return
    }
    void onStartRun?.()
  }, [columns, onStartRun])
```

4. Update the two call sites that passed table data: `handleRunAll(column.id, tableDataRef.current)` → `handleRunAll(column.id)`.

5. Delete the `extracting` state and every `setExtracting` usage, plus the `runAllColumnsLoading` state if it is now unused. Add the derived helper:

```ts
  // A cell renders its spinner when an active run's scope covers it and it is
  // still empty — the worker fills cells via realtime, clearing the spinner.
  const isCellExtracting = React.useCallback(
    (row: TableReviewRow, columnId: string) => {
      if (!activeRun || ["completed", "failed", "cancelled"].includes(activeRun.status)) return false
      const cols = activeRun.payload?.columnIds
      if (cols?.length && !cols.includes(columnId)) return false
      const rowsScope = activeRun.payload?.rowIds
      if (rowsScope?.length && !rowsScope.includes(row.id)) return false
      const value = row[columnId]
      if (value !== null && value !== undefined && value !== "") return false
      const meta = row[`_meta_${columnId}`] as CellMeta | undefined
      if (meta?.locked) return false
      return true
    },
    [activeRun]
  )
```

In the column cell renderer, replace:
```ts
            const extractKey = `${rowId}-${column.id}`
            const isExtracting = extracting[extractKey]
```
with:
```ts
            const isExtracting = isCellExtracting(row.original, column.id)
```
and swap `extracting` for `isCellExtracting` in the `tableColumns` `useMemo` dependency array.

6. Next to the toolbar button that calls `handleRunAllColumns` (line ~1725): disable it while a run is active (`disabled={!!activeRun}`) and render a status bar beside it:

```tsx
              {activeRun && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    Extracting{activeRun.progress ? ` ${activeRun.progress.completed}/${activeRun.progress.total}` : "…"}
                  </span>
                  {activeRun.progress && activeRun.progress.total > 0 && (
                    <Progress
                      value={(activeRun.progress.completed / activeRun.progress.total) * 100}
                      className="w-24 h-1.5"
                    />
                  )}
                  <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onCancelRun?.()}>
                    Cancel
                  </Button>
                </div>
              )}
```

- [ ] **Step 5: Lint + typecheck**

```bash
bun run lint && bunx tsc --noEmit
```
Expected: no new errors.

- [ ] **Step 6: Commit**

```bash
git add "app/dashboard/[caseId]/review/[id]/page.tsx" components/table-review-data-table.tsx
git commit -m "feat(review): durable server-side extraction runs with live progress + cancel"
```

---

### Task 13: Remove superseded heavy routes

**Files:**
- Delete: `app/api/intake/summary/route.ts`, `app/api/intake/transcribe/route.ts`, `app/api/intake/extract/route.ts`, `app/api/review/extract/route.ts`

- [ ] **Step 1: Confirm nothing else references them**

```bash
grep -rn "api/intake/summary\|api/intake/transcribe\|api/intake/extract\|api/review/extract" app components lib hooks --include='*.ts' --include='*.tsx' | grep -v 'app/api/intake\|app/api/review'
```
Expected: no output. If any caller remains (e.g. a mobile route), rewire it to `/api/intake/process` / `/api/review/run` first and re-run the grep.

- [ ] **Step 2: Delete the four route files**

```bash
git rm -r app/api/intake/summary app/api/intake/transcribe app/api/intake/extract app/api/review/extract
```

(`app/api/intake/cards*`, `app/api/review/fast`, `app/api/review/export`, `app/api/review/docx-preview` stay — they are short interactive calls.)

- [ ] **Step 3: Build to prove nothing broke**

```bash
bun run lint && bunx tsc --noEmit
```
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git commit -m "refactor: remove in-request intake/review LLM routes (moved to worker)"
```

---

### Task 14: Local end-to-end verification

No new files — this task proves the whole pipeline works with the browser closed.

- [ ] **Step 1: Start the worker with direct-enqueue dev settings**

```bash
cd agent-worker
# .env needs: POCKETBASE_URL, ALLOW_UNAUTHENTICATED=1, OPENAI_API_KEY, GEMINI_API_KEY,
# POCKETBASE_ADMIN_EMAIL / POCKETBASE_ADMIN_PASSWORD (bookkeeping writes)
npm run dev
```

- [ ] **Step 2: Start the app pointed at the worker (no Cloud Tasks)**

In `.env.local` set `AGENT_WORKER_URL=http://localhost:8080` and leave `TASKS_QUEUE` empty, then:

```bash
bun run dev
```

- [ ] **Step 3: Intake e2e**

1. Create a **text** intake session with a couple of paragraphs → immediately close the tab.
2. Watch the worker logs: the run should mark running → summarizing → completed.
3. Reopen the session page: status Completed, structured summary present, `cases.summary` updated.
4. Repeat with a small **document** upload (PDF or TXT).

- [ ] **Step 4: Review e2e**

1. Open a table review with 2+ documents and a configured column; click **Run Column** → close the tab mid-run.
2. Worker logs show chunked extraction + flushes; reopen the page: cells filled, citations present, no active-run banner.
3. Start a run and click **Cancel**: run flips to cancelled within ~3s; completed cells persist.
4. While a run is filling cells, type into an unrelated cell — confirm your edit survives the next worker flush.

- [ ] **Step 5: Run the full test suites one last time**

```bash
cd agent-worker && npm test && npm run typecheck && cd .. && bun run lint
```
Expected: all green.

- [ ] **Step 6: Commit any fixes surfaced by e2e**

```bash
git add -A && git commit -m "fix: e2e polish for background intake/review runs"
```
(Skip if nothing changed.)

---

### Task 15: Infrastructure docs + deploy notes

**Files:**
- Modify: `docs/INFRASTRUCTURE.md`

- [ ] **Step 1: Update the worker section**

In §4 "Worker env vars", add to the env block:

```
# Background jobs (intake / table-review) — mounted from Secret Manager:
OPENAI_API_KEY        = <secret>            # extraction + structured summaries
GEMINI_API_KEY        = <secret>            # audio transcription
AI_MODEL              = gpt-5.4-mini        # job model (matches the app)
TRANSCRIBE_MODEL      = gemini-3.5-flash
JOB_MAX_MS=900000  JOB_CONCURRENCY=6
```

In §1 "Request flow", add a short subsection after the assistant flow:

```markdown
### Request flow (intake / review job)

1. `app/api/intake/process` or `app/api/review/run` calls `createJobRun()` →
   writes an `agent_runs` row (`kind: intake|review`, `ref_id`, `payload`) and
   enqueues the same Cloud Task shape to the same queue.
2. The worker's `/tasks/run` sees `kind != assistant` and dispatches to the job
   handlers (`agent-worker/src/jobs/`), which write results into
   `intakeSessions` / `tableReview` and live progress into `agent_runs.progress`.
3. The UI tracks everything over PocketBase realtime — runs survive closed tabs;
   completion sends the same FCM push with a deep link to the session/table.
```

In §10 "Deploy cheat-sheet", add a row:

```markdown
| Enable worker job secrets (one-time) | `gcloud run services update lisa-agent-worker --region us-central1 --project lisa-councilgpt --update-secrets OPENAI_API_KEY=OPENAI_API_KEY:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest` |
```

- [ ] **Step 2: Commit**

```bash
git add docs/INFRASTRUCTURE.md
git commit -m "docs: background intake/review job flow + worker secrets"
```

---

## Deployment checklist (after merge, one-time)

1. `cd agent-worker && PB_ADMIN_EMAIL=… PB_ADMIN_PASSWORD=… npm run setup:pb` against **prod** PocketBase (adds the new fields).
2. Mount the job secrets on the worker (cheat-sheet command above) — the GitHub Actions deploy preserves them afterwards.
3. Push to `dev` — App Hosting deploys the app; the `agent-worker/**` change triggers the worker deploy.
4. Smoke-test one intake session and one review run in staging/prod.
