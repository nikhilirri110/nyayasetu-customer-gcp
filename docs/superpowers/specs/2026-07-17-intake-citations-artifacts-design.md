# Intake: Transcript Citations + Actionable Artifacts — Design

**Date:** 2026-07-17
**Status:** Approved

## Problem

Intake captures rich structured data (parties, deadlines, next steps, missing
info, legal issues) but it dies as a plain-text blob on `cases.summary`. Nothing
is actionable — a lawyer can't check off a follow-up or see deadlines as
tracked items — and no claim in the summary is traceable to the transcript, so
there's no way to verify what the AI extracted.

## Decisions (user-approved)

1. **Actionable artifacts** as real records in a new `intake_items` collection
   (deadline / task / follow_up / party), with check-off state.
2. **Transcript citations** on the citable summary items, click-to-jump to the
   transcript (and audio) moment.
3. Extraction stays on the current **OpenAI `generateObject`** (no Claude
   migration this round).

## 1. Data model — `intake_items` collection

New PocketBase collection (added to `setup-pocketbase.mjs`):

- `sessionId` (text), `caseId` (text), `userId` (text) — creator
- `type` (select: `deadline` | `task` | `follow_up` | `party`)
- `title` (text), `detail` (text)
- `status` (select: `open` | `done`)
- `dueDate` (text — freeform date string; ISO when parseable, else the raw phrase)
- `citation` (json: `{ quote: string, timestamp?: number, segmentIndex?: number }`)
- `order` (number) — display order within a type
- `created` / `updated`

Rules mirror `doc_comments` so case collaborators can read and check items:
list/view `@request.auth.id != ""`; create/update/delete `@request.auth.id != ""`
(case scoping enforced client-side). Indexed on `sessionId`.

## 2. Citations

Only the **object-shaped** citable arrays gain an optional `citation`
(`timeline`, `legalIssues`, `missingInformation`, `nextSteps`, `deadlines`,
`opposingParties`, `witnesses`). Bare string arrays (`keyFacts`, `evidence`,
`financials`, `locations`, `clientObjectives`) are unchanged — this keeps
`buildCaseSummary` and the existing UI working and the schema change small.

The model only supplies `citation.quote` (a short verbatim quote, ≤25 words).
The worker resolves quote → segment **server-side** against the transcript
(which already carries timestamps), enriching to
`{ quote, timestamp, segmentIndex }`. This is more reliable than trusting a
model-supplied timestamp. Citations are best-effort — an unresolvable/absent
quote just renders without a jump link, and old sessions (no citations) are
unaffected because `citation` is optional.

## 3. Pipeline + UI

**Worker** (`agent-worker/src/jobs/intake.ts`), after the summary stage:
1. Enrich each `citation.quote` in the summary to `{quote,timestamp,segmentIndex}`
   via a pure `resolveCitations(summary, segments)` helper; persist the enriched
   summary.
2. New idempotent stage: `deriveIntakeItems(summary, ids)` → `intake_items[]`,
   written only if the session has no items yet (so manual check-off state is
   never clobbered). Wrapped in try/catch — a failure here never fails the run.

**Pure helpers** (`agent-worker/src/jobs/intake-items.ts`, unit-tested):
- `resolveCitation(quote, segments): {quote,timestamp,segmentIndex} | undefined`
- `deriveIntakeItems(summary, {sessionId,caseId,userId}): NewIntakeItem[]`
  (deadlines→deadline+dueDate, nextSteps→task, missingInformation→follow_up,
  opposingParties/witnesses→party).

**UI:**
- `components/intake/action-items-panel.tsx` — reads `intake_items` for the
  session (live via PB subscribe), grouped Deadlines / Follow-ups / Next Steps /
  Parties, a checkbox per item toggling `status`, dueDate badges, and a
  jump-to-citation affordance. Shown on the completed session page.
- The completed `StructuredSummary` render (`intake/[id]/page.tsx`) shows a small
  citation chip on citable items; clicking it seeks the transcript panel (and
  audio player, for audio sessions) to the cited `segmentIndex` / `timestamp`.
- `transcript-panel.tsx` gains an imperative "focus segment N" (scroll +
  highlight); the page already supports audio seek-to-timestamp.

## Error handling

- `intake_items` collection missing → the derive stage's try/catch logs and
  skips (defensive 404 pattern); the client panel shows nothing rather than
  erroring.
- Citation resolution failures leave the item citation-less.
- Backward compatible: `citation` optional throughout; existing sessions render
  exactly as before.

## Testing

- Unit (worker vitest): `resolveCitation` (exact/case-insensitive/no-match),
  `deriveIntakeItems` (each summary section → correct item type/fields, dueDate
  parsing, citation carried through, empty summary → no items).
- Existing app + worker suites stay green.
