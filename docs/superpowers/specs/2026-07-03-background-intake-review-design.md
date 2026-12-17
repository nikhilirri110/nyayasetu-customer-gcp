# Durable background runs for Intake & Table Review

**Date:** 2026-07-03
**Status:** Approved (Phase 1). Phase 2 (UI polish pass) is a separate future spec.

## Problem

The assistant feature already runs durably: the app writes an `agent_runs` row,
enqueues a Cloud Task, and the `lisa-agent-worker` Cloud Run service executes to
completion regardless of what the browser does. Intake and Table Review do not:

- **Intake** runs its LLM work (transcription, extraction, structured summary)
  inside Next.js API routes bounded by `maxDuration` 60–120s. The client
  fire-and-forgets a fetch; long audio or large documents die at the timeout with
  no retry or resume. Progress is 5-second client polling.
- **Table Review** is orchestrated by the browser: `handleRunAll` /
  `handleRunAllColumns` in `components/table-review-data-table.tsx` fire one
  `fetch('/api/review/extract')` per cell. Closing the tab mid-run permanently
  abandons the remaining cells. No server-side job, no resume, no cancel.

Goal: users start an intake processing job or a review extraction run, close the
laptop, and come back to finished results — the same guarantee the assistant has.

## Decision

**Extend the existing worker and runs infrastructure** (Approach A). No new
service, no new queue, no new collection for job state.

Rejected alternatives:
- *New dedicated worker + `jobs` collection* — duplicates auth, IAM, deploys,
  reaper, and billing for no benefit at current scale.
- *Cloud Tasks → protected Next.js routes* — keeps the work inside App Hosting
  request limits; exactly the Next.js dependency being removed.

## Design

### 1. Schema (`agent-worker/scripts/setup-pocketbase.mjs`, idempotent)

`agent_runs` gains:

| Field | Type | Notes |
|---|---|---|
| `kind` | select: `assistant` \| `intake` \| `review` | default/absent ⇒ `assistant` (backward compatible) |
| `payload` | json | kind-specific job input (see handlers) |
| `progress` | json | kind-specific live progress |

`chat_id` becomes optional (non-assistant runs have none). `intakeSessions` and
`tableReview` remain the systems of record for results; `agent_runs` is only the
job/lifecycle row.

### 2. Producer (thin Next.js routes)

`lib/agent-runs-server.ts`: `createRun` accepts `kind` and `payload`;
`enqueueRun` unchanged. Assistant callers are untouched (`kind` defaults to
`assistant`).

New routes — each enforces quota, creates the run, enqueues, returns `{runId}`
immediately:

- `POST /api/intake/process` — body `{ sessionId }`. Replaces the client's
  fire-and-forget calls to `intake/transcribe` / `intake/extract` /
  `intake/summary` for uploaded-audio, document, and text sources, and the
  on-stop summary call for recordings.
- `POST /api/review/run` — body `{ tableId, columnIds?, rowIds? }` (absent =
  all). Replaces the browser-side per-cell fan-out.

The heavy logic in `app/api/intake/{summary,transcribe,extract}/route.ts` and
`app/api/review/extract/route.ts` moves to shared modules the worker imports
(prompts, Zod schemas, format instructions, document-text fetching). The old
routes are removed once the UI is switched over; `review/fast`, `review/export`,
`docx-preview`, and `intake/cards*` (short, interactive) stay in Next.js.

### 3. Worker handlers (`agent-worker/src`)

`POST /tasks/run` reads the run's `kind` and dispatches. Existing OIDC
verification, idempotency/redelivery guards, cancellation polling, watchdogs,
and reaper semantics apply to all kinds.

**Intake handler.** `payload: { sessionId }`. Loads the `intakeSessions`
record; per source type: download audio from PocketBase → transcribe (Gemini) →
`generateObject` structured summary → merge unified case summary → write
`intakeSessions` + `cases`. Stages written to `run.progress`
(`transcribing` → `summarizing` → `merging`) and mirrored to
`intakeSessions.status`. Idempotent: redelivery skips stages whose output is
already persisted (e.g. transcript exists ⇒ skip transcription). Live browser
*recording* stays client-driven (inherently so); only the on-stop processing
becomes a job.

**Review handler.** `payload: { tableId, columnIds?, rowIds? }`. Builds the
cell work-list = requested columns × rows **minus already-filled cells**;
processes with bounded concurrency (~6); flushes results into the `tableReview`
record every few cells via **read-merge-write with retry**: re-read the record,
patch only the cells this run owns (`value` + `_meta_<col>` citation), write;
on conflict/late edit, retry the merge. Skipping filled cells makes Cloud Tasks
retries and manual re-runs natural resumes. `run.progress =
{ total, completed, failed: [{rowId, columnId, error}] }`. Cancellation honored
between cells.

**Models & billing.** Handlers keep the current models via the AI SDK — OpenAI
`gpt-5.4-mini` (`AI_MODEL`) for extraction/summaries and Gemini
`gemini-3.5-flash` for audio transcription, same prompts/behavior as today. The
existing `OPENAI_API_KEY` and `GEMINI_API_KEY` Secret Manager secrets are
mounted on the worker. Token usage is billed through the same `usage_periods`
ledger as assistant runs; quota enforced at `createRun` and re-checked in the
worker.

### 4. UI (Phase-1 minimum)

- **Intake detail page:** replace 5s polling with PocketBase realtime
  subscriptions on the session record and the run (stage indicator, error state
  with a Retry button that enqueues a fresh run).
- **Table review:** the existing realtime subscription on the `tableReview`
  record already shows cells filling in live. "Run" buttons create the run via
  `/api/review/run`, reflect an active run on load (lookup by `kind='review'` +
  `payload.tableId`, non-terminal status), and offer Cancel
  (`cancel_requested = true`). Per-cell spinner state derives from
  `run.progress` instead of in-memory fetch state.
- Completion push notification reuses the existing FCM path with deep links to
  the intake session / review table.

### 5. Error handling

- Per-cell extraction failures are recorded in `progress.failed` and do not
  fail the run.
- Whole-run failures set `status='failed'` + `error` (same as assistant); the
  existing stale-run reaper covers dead workers.
- Intake failures set `intakeSessions.status='error'`; Retry enqueues a fresh
  run which skips completed stages.

### 6. Testing

- Unit tests: review work-list builder (column/row selection, filled-cell
  skipping) and the read-merge-write cell flusher (concurrent-edit merge).
- Intake handler stage-skip idempotency test.
- Local end-to-end: dev direct-fetch enqueue (`AGENT_WORKER_URL` only, worker
  with `ALLOW_UNAUTHENTICATED=1`) for both kinds.

## Out of scope (Phase 2)

Legora-level UI/UX polish: progress surfaces, run history, empty/error states,
visual fit-and-finish across intake and review. Separate spec after Phase 1
ships.
