# 03. Pre-launch code review: reliability, correctness, performance, code health

Branch `v5-matter-os` at `b7ac3dd`, reviewed 2026-10-15. This was a read-only review. No database was queried, no server was contacted and no code was changed. Security and tenancy are covered in a separate review.

Every finding comes from reading the code. "Needs check" means the risk depends on runtime or deployment behaviour that the code alone does not show.

## Summary

The core is in better shape than most pre-launch codebases:
- Type checks pass in all five packages (app, engine, voice, browser, agent-worker).
- 1,170 tests pass (94 files, 3 skipped).
- Durable state lives in PocketBase. Plans, jobs and browse tasks are recovered after a restart.
- Mail and calendar items are de-duplicated by unique indexes.
- A revoked Google or Microsoft sign-in is marked `needs_reconnect` instead of looping.
- Dates use a sound 12:00Z convention for deadlines, and IST and DST are handled correctly in `time.ts` and `schedule-time.ts`.

The risks at launch come from four places:

1. **Operations are thin.** Uploaded documents in S3 are not covered by backups. There is no error tracking, alerting or uptime monitoring. Docker logs never rotate and build images are never pruned, so the disk will fill. Every deploy causes downtime, rollback rebuilds on the server, and no backup is taken before migrations.
2. **Silent data loss in sync.**
   - Gmail sync can skip mail permanently.
   - An expired Outlook delta link is never recovered.
   - A broken connection does not tell the lawyer.
   - US users do not see all-day calendar events on the right day.
3. **Work can get stuck or run twice.**
   - Hung steps are never reaped, because the heartbeat keeps firing.
   - Chat messages stay "running" after a crash.
   - Cancelling a plan does not stop work already in flight.
   - Approving a proposal twice creates duplicate deadlines.
   - One bad websocket frame crashes the voice or browser service.
4. **Scale limits for big firms.**
   - The matter view refetches whole lists on every realtime event.
   - Tabular review rewrites the whole grid once per document.
   - Audit export and the budget check scan whole tables.
   - Some id lists are joined with OR without chunking, so they can hit the PocketBase filter limit.

Code health: about 86 app files (about 22k lines) appear unreferenced, including a dead 4,402-line `components/assistant-chat.tsx`. ESLint silently runs with an empty config, so lint checks nothing. The engine, which runs the agent loop, has only 6 test files.

### Baseline numbers

| Check | Result |
|---|---|
| `npx tsc --noEmit` (root, engine, voice, browser, agent-worker) | 0 errors in each |
| `npx vitest run` | 94 files, 1,170 passed, 3 skipped |
| `npx eslint app components lib hooks` | Does not run: config falls back to `[]` (see L-1) |
| TODO / FIXME / HACK / XXX in source | 0 |
| `any` occurrences (`: any`, `as any`, `any[]`, `<any>`) | 1,457 |
| `@ts-ignore` / `@ts-expect-error` / `eslint-disable` | 42 |
| Source files (excluding tests, `.d.ts`) | 931 files, about 152k lines |
| Test files by package | root 41, agent-worker 44, engine 6, voice 2, browser 1 |

---

## Critical

### C-1. Uploaded client documents are not backed up
- **Where:** `docker-compose.prod.yml:67`, `deploy/env.schema:87-94`, `infra/v5/pocketbase/pb_hooks/backups.pb.js` (header).
- **Scenario:** files live in S3 (`S3_BUCKET` is required on both sites). The nightly PocketBase backup holds only the database. If the files are deleted by a bug, a lifecycle rule or a misused key, client documents are gone for good. A restore would bring back records that point at files that no longer exist.
- **Fix:** turn on S3 versioning plus Object Lock, or replicate to a second account or region (keep India in `ap-south-1`). Give the app a key that cannot delete object versions. Document this in `docs/v5/PILOT-DEPLOY.md`.
- **Status:** Needs check on the live bucket settings.

### C-2. No error tracking, alerting or uptime monitoring
- **Where:** `instrumentation.ts:1-27`; no Sentry, OpenTelemetry, pino or metrics package in any `package.json`.
- **Scenario:** the app, engine, phone sweep or nightly backup fails at 2am and nobody knows until a lawyer complains. A backup that silently stops working can go unnoticed for weeks. The engine also swallows `uncaughtException` (`engine/src/index.ts:18-20`), so it can keep running in a broken state.
- **Fix:**
  - Add Sentry (or similar) to the app, engine, voice and browser services, with scrubbing of request bodies and prompts so no privileged text leaves the server.
  - Add an external uptime check on `/login`, `/pb/api/health`, `/api/version`, engine `/healthz` and voice health.
  - Add a dead-man alert on the age of the newest object in the backup bucket.
  - Alert on disk usage.
- **Status:** Verified.

### C-3. Gmail sync can permanently skip messages
- **Where:** `engine/src/workflow/mail.ts:114-132`.
- **Scenario:** the history loop sets `latest = h.historyId` (the mailbox's newest id) on every page. It stops once `ids.length >= max`, and returns `ids.slice(0, max)`. A busy inbox, or a backlog after a few hours of downtime, drops every id past `max`, including the rest of a 500-id page, while the cursor jumps past them. No error is raised, so triage silently never sees those emails. For a law firm, a missed court or opposing-counsel email is the worst-case outcome.
- **Fix:** only advance the cursor to `h.historyId` once every page has been read. When stopping early, keep the old `startHistoryId` and persist `pageToken`, or carry the leftover ids into `retry_ids`. Add a test with more than `max` ids.
- **Status:** Verified.

---

## High

### H-1. An expired Outlook delta link is never recovered
- **Where:** `engine/src/workflow/mail.ts:160-177`, `engine/src/workflow/sync.ts:55-61`; reconnect keeps the old cursor in `lib/os/connectors/store.ts:42`.
- **Scenario:** Graph answers an expired delta link with 410 or `syncStateNotFound`. Nothing handles that, so sync fails every 15 minutes forever while the connector still shows "active". Reconnecting does not fix it.
- **Fix:** on 410 or `syncStateNotFound`, clear `mail_cursor` and set `mail_since = last_mail_sync`, as the Gmail 404 path already does. Clear the cursor on reconnect too.
- **Status:** Verified.

### H-2. US users see the wrong day's all-day calendar events
- **Where:**
  - `engine/src/workflow/calendar.ts:23-24`: all-day events are stored at `YYYY-MM-DDT00:00Z`.
  - `engine/src/workflow/brief.ts:46,51,65`: the daily brief.
  - `lib/os/calendar-server.ts:39` with `components/os/calendar/shared.tsx:33-41`: the calendar views.
- **Scenario:** both the brief and the views select by local-midnight instants, which are 04:00Z or 05:00Z in the US.
  - The brief leaves out today's all-day event, includes tomorrow's, and prints it as "7:00 PM".
  - The day view never shows synced all-day events, and the week view drops Monday's.
  - India works only because its offset is positive.
- **Fix:** store synced all-day events at 12:00Z, the same convention as deadlines, and backfill existing rows. Otherwise, query all-day events by date string and carry `all_day` through to the formatters.
- **Status:** Verified.

### H-3. A hung plan step is never reaped
- **Where:** `engine/src/runner.ts:207-209`.
- **Scenario:** the heartbeat `setInterval` keeps writing `heartbeat_at` while the handler is stuck, so the 90-second stale check never fires. There is no step deadline, and `controller.abort()` is never called on a timeout. Several outbound calls have no timeout:
  - `engine/src/capabilities/research.ts:40,81` (CourtListener, Indian Kanoon)
  - `engine/src/llm.ts:320` (OpenRouter)
  - `engine/src/workflow/or-relay.ts:50`
  - `engine/src/capabilities/ingest.ts:15`

  The step, the plan and the matter's Lisa status then stay "running" forever.
- **Fix:** give each capability a step deadline that calls `controller.abort()` and fails the step. Add `AbortSignal.timeout(...)` to every `fetch`.
- **Status:** Verified.

### H-4. Approving a proposal twice applies it twice
- **Where:** `lib/os/proposals.ts:139-150`; same pattern in `app/api/os/approvals/[id]/route.ts:18-31`.
- **Scenario:** the code checks `status === 'pending'`, then runs `applyProposal`, then updates the status. A double click or a client retry passes the check twice, which creates duplicate deadlines, tasks and reminders. Duplicate court dates erode trust in the calendar.
- **Fix:** claim before applying. Use a conditional update (pending to applying, via a PocketBase hook or custom route that checks rows affected), or add a unique `proposal` relation on the created record. Add a test for this.
- **Status:** Verified.

### H-5. One bad websocket frame crashes the voice gateway or the browser service
- **Where:** `voice/src/index.ts:37-58`, `browser/src/index.ts:98-116`.
- **Scenario:** client sockets have no `'error'` listener, and neither process has an `uncaughtException` handler. The ws library emits `'error'` on a frame over `maxPayload` or on a malformed frame. With no listener, the process crashes, dropping every live call (including phone calls through Plivo) and every Chrome session.
- **Fix:** add `ws.on('error', ...)` that ends that session, plus process-level `unhandledRejection` and `uncaughtException` handlers that log, report and exit cleanly.
- **Status:** Verified.

### H-6. A crash leaves chat messages "running" forever
- **Where:** `engine/src/chat.ts:307-308`, `engine/src/runner.ts:355-363`.
- **Scenario:** the user message and the empty Lisa reply are both set to `running`. `answerPending` only picks up `pending`, and no startup sweep exists. Any restart, including every deploy (see H-9), can leave a conversation spinning indefinitely.
- **Fix:** on startup and every few minutes, mark `running` messages older than N minutes as `failed` with a "please ask again" reply, or put them back to `pending`.
- **Status:** Verified.

### H-7. Cancelling or pausing a plan does not stop work in flight
- **Where:** `app/api/os/plans/[id]/route.ts:26-35`, `engine/src/runner.ts:200-262`.
- **Scenario:** cancel only sets `plans.status`. The running step keeps calling models and spending money. It then writes `completed` and creates work products under a cancelled plan.
- **Fix:** keep a map from plan id to AbortControllers in the runner and abort when a tick sees `cancelled` or `paused`. Re-check the plan status before writing results.
- **Status:** Verified.

### H-8. Docker logs never rotate and build images are never pruned
- **Where:** `docker-compose.prod.yml` (no `logging:` on any service; Traefik access log on at :40), `deploy/server-deploy.sh:70` (builds on the server, never prunes).
- **Scenario:** the disk fills (servers are sized at 80 GB, `docs/DEPLOY.md:16`). SQLite writes to `pb_data` then fail, and the site goes down, possibly with a torn write.
- **Fix:**
  - Add a shared `logging: {driver: json-file, options: {max-size: 20m, max-file: "5"}}` anchor (or set it in `daemon.json`).
  - Run `docker image prune -f` and `docker builder prune --filter until=168h` after a healthy deploy.
  - Alert on disk usage (C-2).
- **Status:** Verified for the repo; the server's `daemon.json` needs a check.

### H-9. Every deploy causes downtime and cuts off work in flight
- **Where:** `deploy/server-deploy.sh:69-71`, `docker-compose.prod.yml:199-279`, `Dockerfile.os:21`, `engine/Dockerfile:19`, `voice/Dockerfile:15`.
- **Scenario:**
  - `docker compose up -d --build` stops the app before the new one is ready, so Traefik serves 502s.
  - Containers run `npx`/`tsx` as PID 1 with no `init: true`, no SIGTERM handler and the default 10-second grace period. Engine model calls, chat replies and live calls are killed.
  - Interrupted jobs re-run after their 10-minute lease and duplicate their side effects (M-7).
  - A PocketBase rebuild holds the whole site down for up to the 600-second health window (`docker-compose.prod.yml:98`).
- **Fix:**
  - Add `init: true` and `stop_grace_period` (60s for the engine, 120s for voice).
  - Run `node` directly instead of `npx`.
  - Add SIGTERM handlers that stop claiming new work, finish or release leases, and close sessions.
  - Build images in CI and swap by tag. Consider a second app replica behind Traefik.
  - Ship PocketBase changes in a maintenance window.
- **Status:** Verified.

### H-10. Rollback means rebuilding on the server, and no backup is taken before migrations
- **Where:** `deploy/server-deploy.sh:69-71,84`, `infra/v5/pocketbase/entrypoint.sh:5`.
- **Scenario:**
  - Rollback checks out the previous SHA and rebuilds it. If npm, Docker Hub or the PocketBase download is what failed, the rollback fails too ("ROLLBACK ALSO FAILED") and takes another 15 minutes or more.
  - Migrations run at container start with no fresh backup, so a bad migration can lose up to 24 hours of firm work.
- **Fix:**
  - Tag the running images (`councilgpt-app:$PREV_SHA`) before `up`, and roll back with `up --no-build`. Better, build and push to GHCR or ECR in CI and only pull on the server.
  - Before touching PocketBase, call `POST /api/backups` (or `sqlite3 .backup`) and wait for it to finish.
  - Make "additive migrations only, drop columns a release later" a written rule, and grep up-migrations for `removeByName` in CI.
- **Status:** Verified.

### H-11. The matter view refetches whole lists on every realtime event
- **Where:** `lib/os/hooks.ts:26-43` (`useLiveList`), `components/os/matter/data.tsx:51-58`; related writes in `engine/src/capabilities/tabular.ts:83,102`.
- **Scenario:** each realtime event triggers a full `getFullList` (150 ms debounce) with no `fields` and no limit. During a tabular review over N documents, every open matter tab refetches all evidence (with quotes) and all work products (including full `content` and `data`) after every document. Bandwidth and PocketBase read load grow with the square of the review size, and those reads compete with the engine's writes on SQLite.
- **Fix:**
  - Apply realtime events as patches (create, update, delete merged into local state).
  - Use `fields` that leave out `content`/`data` on list views and load bodies lazily.
  - Page evidence.
- **Status:** Verified.

### H-12. The MCP `get_work_product` tool can exceed the PocketBase filter limit
- **Where:** `app/api/mcp/_lib/tools.ts:415`.
- **Scenario:** it builds an unchunked OR filter over every evidence id cited. A real grid or long memo cites more than about 100 ids and gets a 400, the same bug commit `0ab0aec` fixed for the calendar. The REST equivalent (`app/api/os/work-products/[id]/route.ts:68-79`) already chunks by 50.
- **Fix:** reuse the chunking, or fetch by `work_product = {:w}` and filter in code.
- **Status:** Verified.

### H-13. Users are not told when a connection breaks, and one server-side error breaks every connection
- **Where:** `engine/src/workflow/connector.ts:42,54,74-78`.
- **Scenario:**
  - Any 401 from the token endpoint marks the connector `needs_reconnect`. That includes `invalid_client`, which happens when an Azure client secret expires, and decrypt failures after a `CONNECTOR_ENC_KEY` mistake. Either one flips every lawyer at once, and reconnecting does not help.
  - Once broken, the only signal is a status on the Inbox, Calendar or Settings pages. No email is sent, so triage can be off for days unnoticed.
- **Fix:**
  - Mark `needs_reconnect` only for `invalid_grant`, `interaction_required` and `consent_required`.
  - Treat `invalid_client` and decrypt errors as a server alert (C-2) and leave connector status alone.
  - Send one email on each change into `needs_reconnect`, and show it in the daily brief.
- **Status:** Verified.

---

## Medium

### Correctness

**M-1. A plan step can be stuck in-flight until restart.** `engine/src/runner.ts:201-205`.
- **Scenario:** `inflight.add(s.id)` runs before `loadMatter` and `loadFirm`, which sit outside the `try`. A PocketBase blip leaves the id in `inflight` permanently, and causes an unhandled rejection.
- **Fix:** move those calls inside the `try`.
- **Status:** Verified.

**M-2. Edited documents and chat attachments can stay in `extracting` forever.** `engine/src/capabilities/ingest.ts:23`, `engine/src/runner.ts:340-352`, `engine/src/chat.ts:121`.
- **Scenario:** recovery only looks at `queued`, so a crash mid-extract leaves the document unindexed for good.
- **Fix:** a startup sweep that resets `extracting` rows older than N minutes to `queued`.
- **Status:** Verified.

**M-3. Failed documents are re-ingested with no limit, and edits are ingested with no concurrency limit.**
- **Where:** `engine/src/capabilities/ingest.ts:56`, `engine/src/runner.ts:343-351`.
- **Scenario:** every run re-pulls all `failed` sources, re-paying the model reader for scans. `indexEdited` and `answerPending` (`runner.ts:355-363`) start one task per row with no cap.
- **Fix:** add an `ingest_attempts` cap and a small semaphore.
- **Status:** Verified.

**M-4. Large files are held in memory several times over, on the main thread.** `engine/src/capabilities/ingest.ts:15-17`, `engine/src/extract.ts:109`, `engine/src/reader.ts:18`.
- **Scenario:** a file is held as a Buffer, then copied to a Uint8Array, then parsed by PDF.js, then base64'd. The parsers run synchronously on the engine thread. The 50 MB upload cap (`app/api/os/matters/[id]/sources/route.ts:20`) may not apply to email, Drive or import paths. A pathological file blocks ticks and `/healthz`.
- **Fix:** size-check in `downloadSource`, and run extraction in a `worker_threads` worker with a timeout.
- **Status:** Needs check for the other ingest paths.

**M-5. Ordinary errors can be mistaken for "model capacity", and capacity errors are retried without limit.** `engine/src/llm.ts:205`, `engine/src/runner.ts:29,245-251`.
- **Scenario:** the regex also scans the model's own output text, and the runner regex matches the bare word "capacity". A document that discusses "rate limits" or "capacity", combined with any non-success subtype, pauses all model work for 5 minutes for every firm. The step is re-queued without using up an attempt, with no cap.
- **Fix:** classify only on SDK or HTTP error metadata, cap capacity re-queues per step, and scope pauses to the provider.
- **Status:** Verified.

**M-6. The firm budget can be exceeded, and failed retries are not metered.** `engine/src/budget.ts:12-34`, `engine/src/llm.ts:222-232`.
- **Scenario:** spend is cached for 60 seconds and checked only before a step starts, so concurrent steps, chats and jobs all pass at once. Each refresh scans every `model.call` event for the month; the phone admission path does the same scan uncached on every call (`lib/os/phone/server.ts:170-178`). Calls that exhaust their retries throw before the spend is metered, and aborted calls are recorded as $0.
- **Fix:**
  - Keep a running monthly spend per firm (atomic `field+` increment) and update it alongside each meter write.
  - Attach the accumulated spend to thrown errors and meter it in the `catch`.
  - Re-check the budget between model calls.
- **Status:** Verified.

**M-7. Background jobs: leases are not atomic or renewed, and retries duplicate proposals.**
- **Where:** `engine/src/workflow/scheduler.ts:17,23-30,66-72`, `engine/src/workflow/jobs.ts:40-77`, `engine/src/workflow/sync.ts:52`.
- **Scenario:**
  - `claim()` reads the lease and then writes it.
  - The 10-minute lease is never renewed, although one `llm()` call can take up to 27 minutes.
  - `syncMail` clears the lease while the calendar sync still runs under the same claim.
  - After a crash or deploy, `emailRead` and `hearingExtract` re-run `propose()`, which has no de-duplication. The result is duplicate proposals and paying for the model call again.
- **Fix:**
  - Renew the lease while a job runs, and claim with a conditional update.
  - Add a unique key on proposals over `(source_kind, source_id, change, payload_hash)`.
  - Clear leases only in the scheduler's `finally`.
- **Status:** Verified. The two-engines race needs a check (one engine per site today).

**M-8. A hung connector sync or workflow tick stops all mail, calendar, brief and reminder work, and health stays green.**
- **Where:** `engine/src/workflow/scheduler.ts:51-60` (`running` set), `scheduler.ts:113-122` (`busy` flag), `engine/src/index.ts:59-62`.
- **Scenario:** the PocketBase SDK and vendor fetches have no timeout. A hung sync keeps its connector id in `running` until restart. A hung `workflowTick` leaves `busy = true`. `/healthz` reflects only the plan loop. Separately, the plan loop's single `running` flag (`index.ts:26-39`) means one hung `tick()` stops all plan work.
- **Fix:** add timeouts on vendor and PocketBase calls, track `lastWorkflowTick` in `/healthz`, and add a compose healthcheck with autoheal so an unhealthy engine gets restarted.
- **Status:** Verified for the code; whether the PocketBase SDK has a default timeout needs a check.

**M-9. A failed send loses the deadline reminder.** `engine/src/workflow/reminders.ts:41-56`.
- **Scenario:** the reminder is marked sent before the email goes out, so an SMTP failure silently drops a 3-day or 1-day hearing or filing reminder. All-day deadlines also print a time ("5:30 PM"), because `all_day` is not in `fields` (:28-49).
- **Fix:** record per-user delivery and retry within the window; fetch `all_day` and print the date only.
- **Status:** Verified.

**M-10. UTC "today" is used where the local date matters.**
- **Where:**
  - `components/os/matter/court-tab.tsx:189`: the hearing-notes date default becomes `HEARING DATE` for the model in `engine/src/workflow/jobs.ts:99,103`.
  - `lib/os/phone/tools.ts:156-160`: the phone "deadlines" answer.
  - `app/api/os/intake/route.ts:37`, `engine/src/capabilities/brief.ts:64`, `engine/src/intake.ts:82`: "TODAY" sent to the model.
  - `components/os/onboarding/draft.ts:32`, `components/os/approvals/proposals.tsx:32`.
- **Scenario:** in India between 00:00 and 05:29 IST, or US evenings, "today" is off by one day. That shifts deadlines the model derives ("in two weeks"), mislabels today's filings as past due, and skews limitation-period reasoning.
- **Fix:** use `localDate(now, validTz(user.timezone))` and `dayBounds` from `lib/os/schedule-time.ts` everywhere. Grep for `toISOString().slice(0, 10)` (23 hits) and review each one.
- **Status:** Verified.

**M-11. Outlook message ids are not stable.** `engine/src/workflow/mail.ts:190`.
- **Scenario:** no `Prefer: IdType="ImmutableId"` header is sent. A moved message becomes a duplicate inbox item, and stored ids return 404 for read, reply and attachment calls.
- **Fix:** send the header on all Graph mail calls, then re-sync.
- **Status:** Verified.

**M-12. Microsoft refresh may not keep `offline_access`.** `engine/src/workflow/connector.ts:35`.
- **Scenario:** the refresh request sends the scope string from the previous token response.
- **Fix:** always send the configured scopes plus `offline_access`.
- **Status:** Needs check.

**M-13. Plivo call-back webhook retries and record-create errors.** `lib/os/phone/server.ts:242-249,263-288`.
- **Scenario:**
  - A retried answer webhook finds the callback already `answered` and returns hangup XML, which can drop the call.
  - `.catch(() => {})` on creating the call record swallows real errors, so an admitted call has no record, is not billed and is not counted toward the cap.
- **Fix:** return the stream XML again for the same `call_uuid`; ignore only unique-constraint errors.
- **Status:** Retry behaviour needs a check.

**M-14. Browser service slots can be pinned forever.** `engine/src/browse.ts:439-444`, `browser/src/session.ts:290-306`.
- **Scenario:** engine recovery fails tasks in PocketBase but never clears `task` on the browser service. After a few engine restarts every slot reads busy (503). `admit` does not count sessions that are still opening, so concurrent opens can exceed `BROWSER_MAX`.
- **Fix:** clear the browser task on recovery, count opening sessions, and close contexts on SIGTERM.
- **Status:** Verified.

**M-15. The audit hash chain can fork.** `lib/os/server.ts:166-171`.
- **Scenario:** `audit()` reads the last hash and then writes. The app and the engine write concurrently, so two events can chain off the same parent, and audit-verify will then report a break.
- **Fix:** serialize per firm (a PocketBase hook computing the hash in a transaction), or chain per writer.
- **Status:** Verified (the engine writer was not re-read; needs check that it uses the same pattern).

### Performance

**M-16. Audit export and audit-verify load every event into memory.** `app/api/os/audit-verify/route.ts:8`, `app/api/os/matters/[id]/audit/route.ts:8`.
- **Scenario:** every LLM call writes an event, so a big firm's year is millions of rows loaded at once. Expect a timeout or out-of-memory.
- **Fix:** page with `getList` (perPage 1000) and stream the response, or verify incrementally from a stored checkpoint.
- **Status:** Verified.

**M-17. Tabular review rewrites the whole grid once per document.** `engine/src/capabilities/tabular.ts:102`.
- **Scenario:** bytes written grow with the square of the document count, which means SQLite write-lock contention and realtime fan-out (H-11).
- **Fix:** throttle flushes (every 5 seconds or every 10 rows), as `agent-worker/src/jobs/review.ts:56-66` already does.
- **Status:** Verified.

**M-18. `evidence.verify` does extra reads per row, and its text cache thrashes.** `engine/src/capabilities/verify.ts:18-31`, `engine/src/matter.ts:64-73`.
- **Scenario:** each evidence row does a `getOne` on its source, a text load and an update, even when nothing changed. The 200-entry text cache is fully cleared when it fills, so matters with more than 200 sources reload texts repeatedly. `engine/src/evidence.ts:46-58` keys its cache by full text and stores roughly 8 bytes per character, for up to 64 documents.
- **Fix:** load sources once into a map, write only rows that changed, and use a byte-capped LRU keyed by source id.
- **Status:** Verified.

**M-19. Library search runs a LIKE over every document's full text.** `app/api/os/library/search/route.ts:28`.
- **Scenario:** `text ~ {:q}` is a full scan of `source_texts` through a join on every query, and it returns 25 whole texts just to cut snippets.
- **Fix:** use `lib/retrieval/search.ts` or an SQLite FTS table, and trim server-side.
- **Status:** Verified.

**M-20. The Today and Approvals pages load without limits, and engine heartbeats trigger refetches.** `app/(os)/today/page.tsx:37-39`, `app/(os)/approvals/page.tsx:41`, `engine/src/runner.ts:209,222`.
- **Scenario:** the plan-step heartbeat every 20 seconds triggers a full `plan_steps` refetch for every user sitting on Today. Approvals loads every approval ever made.
- **Fix:** add limits and team filters, and move heartbeats out of the realtime-subscribed collection.
- **Status:** Verified.

**M-21. More OR filters without chunking.**
- **Where:** `app/api/mcp/_lib/tools.ts:242` (`list_issues`, limit up to 100), `engine/src/workflow/reminders.ts:44`, `engine/src/workflow/jobs.ts:96`, `lib/os/server.ts:138` (ids come from the request body).
- **Fix:** a shared `chunkedIn(collection, field, ids, 50)` helper.
- **Status:** Verified as written; whether they break depends on data size.

**M-22. One global LLM semaphore of 4 serves every firm and every kind of work.** `engine/src/llm.ts:51-64`, `engine/src/config.ts:43`.
- **Scenario:** a 500-document ingest or tabular review on one matter queues every chat answer, brief and triage call for all firms behind it. A single call can take up to 9 minutes, so one firm's bulk job makes Lisa unresponsive for everyone.
- **Fix:** separate lanes (interactive chat and voice versus bulk), per-firm fairness, and raise `LLM_CONCURRENCY` to match provider quotas.
- **Status:** Verified.

**M-23. No memory limits on any container.** `docker-compose.prod.yml` (all services).
- **Scenario:** up to 6 Chrome instances, LibreOffice in Gotenberg, or a Next build during a deploy can exhaust RAM. The OOM killer may then pick PocketBase.
- **Fix:** set `mem_limit` and `cpus` per service, protect PocketBase, and add host swap.
- **Status:** Verified.

### Deploy and operations

**M-24. Only PocketBase has a compose healthcheck, and the deploy gate does not check the engine or voice.** `docker-compose.prod.yml:111-279`, `deploy/server-deploy.sh:55-67`.
- **Fix:** add compose healthchecks for the app, engine and voice; include engine and voice health in `healthy()`.

**M-25. The manual deploy script skips every safety check.** `scripts/deploy-sites.sh:41`.
- **Scenario:** it runs `git checkout v5-matter-os && git pull` on the server, with no env check, tests or rollback. It can race a CI deploy.
- **Fix:** route it through `server-deploy.sh` with an explicit SHA and add `flock`, or delete it.

**M-26. Restore has never been documented as tested, and some state is not backed up.** `docs/v5/PILOT-DEPLOY.md:114-120`.
- **Scenario:** restore is described as a click-through in the PocketBase admin UI, with no record of a drill. The `engine_state`, `browser_profiles` and `letsencrypt` volumes are not backed up.
- **Fix:** write a restore runbook and run a drill on a scratch server before launch (verify record and file counts). Back up `acme.json`.

**M-27. Builds are not reproducible.** `Dockerfile.os:2,5,14,19`, `engine/Dockerfile:9`, `voice/Dockerfile:8`, `agent-worker/Dockerfile:4,24`, `docker-compose.prod.yml:22,169`, `infra/v5/pocketbase/Dockerfile:2-5`.
- **Scenario:**
  - The images use `npm install` instead of `npm ci`.
  - Base images use floating tags (`node:22-slim`, `gotenberg:8`, `traefik:v3.6`, `alpine:3.20`).
  - The PocketBase zip is downloaded without a checksum.
  - The app image ships dev dependencies and runs as root.
- **Fix:** `npm ci`, digest pins, a sha256 check on the PocketBase zip, and a standalone Next runtime as `USER node`.

**M-28. The legacy agent-worker workflow deploys to Cloud Run without tests.** `.github/workflows/deploy-agent-worker.yml:7-8,18`.
- **Scenario:** it deploys on push to `dev` with no test gate, and `cancel-in-progress: true` can abort a rollout.
- **Fix:** delete it if v5 does not use Cloud Run (agent-worker is not in `docker-compose.prod.yml`); otherwise add a test gate.
- **Status:** Needs check.

---

## Low

**L-1. Lint is a silent no-op.** `eslint.config.cjs` catches every error and exports `[]`.
- **Scenario:** running ESLint over `app components lib hooks` prints `ESLintEmptyConfigWarning` and "all files ignored". CI has no lint step. `.eslintrc.cjs` also turns off `no-explicit-any`.
- **Fix:** replace it with a native flat config (`eslint-config-next` flat export), stop swallowing errors, and add `npm run lint` to CI. Start with `no-floating-promises` and `no-misused-promises` on `engine/`, `voice/` and `browser/`; given H-5, M-1 and M-8, these rules would pay for themselves.

**L-2. CI does not type-check engine, voice, browser or agent-worker.** `.github/workflows/ci.yml`.
- **Scenario:** the root `tsconfig.json` excludes them. All four pass today, but nothing keeps them passing.
- **Fix:** add `npm run typecheck --prefix <pkg>` steps (and `npm ci` for voice and browser).

**L-3. The engine keeps running after `uncaughtException`.** `engine/src/index.ts:18-20`.
- **Fix:** log, report (C-2), then exit, and let the restart policy bring it back. Leave `unhandledRejection` logging as it is, but report it.

**L-4. The Gmail history query misses some inbox mail, and failed message ids retry forever.** `engine/src/workflow/mail.ts:115`, `engine/src/workflow/sync.ts:32,52`.
- **Scenario:** only `messageAdded` is requested, so mail moved into the inbox is missed. Ids that return 404 stay in `retry_ids` and are fetched every 3 minutes.
- **Fix:** also request `labelAdded` for INBOX; drop retry ids on 404 or after N tries.

**L-5. Calendar sync caps paging at 20 pages, then deletes the events it did not see.** `engine/src/workflow/calendar.ts:61-76,126-170`.
- **Scenario:** events past the cap are deleted along with their matter links, then recreated on the next sync. `matchEvent` also rebuilds regexes for every event and matter pair.
- **Fix:** skip deletes when paging hit the cap, and precompile the regexes once per sync.

**L-6. Token refresh de-duplication is per process, with no compare-and-set.** `engine/src/workflow/connector.ts:48-71`.
- **Scenario:** a refresh that finishes after a user reconnects can overwrite the new tokens.
- **Fix:** re-read the record and compare-and-set on the old secret before writing.

**L-7. Lost update on plan cost.** `engine/src/runner.ts:238-239`.
- **Fix:** use the `cost_usd+` atomic increment.

**L-8. A crash between creating an approval and updating the step creates a duplicate approval.** `engine/src/runner.ts:190-194`; the outbox (`engine/src/capabilities/comms.ts:91-92`) has no unique index on `approval`.
- **Fix:** add a unique index on the approval's step and on the outbox's approval. Do this before any real sending is wired up.

**L-9. Voice reconnects have no backoff.** `voice/src/session.ts:176-200`, `voice/src/phone.ts:202-218`.
- **Fix:** add jittered exponential backoff.

**L-10. Scheduled call backs can be dialled twice if the app ever runs more than one instance.** `lib/os/phone/server.ts:509-531`.
- **Fix:** claim with a conditional update.

**L-11. Plivo V3 signatures are checked but nonces are not remembered.** `lib/os/phone/plivo.ts:31-38`.
- **Scenario:** a captured request can be replayed; impact is low because the handlers are mostly idempotent.

**L-12. The deploy log is truncated on each deploy.** `deploy/ci-deploy.sh:17`.
- **Fix:** append to a dated log and keep a `deploys.tsv` of time, SHA and result.

**L-13. A transient error gets one quick retry, with no backoff and no provider fallback.** `engine/src/runner.ts:254`, `engine/src/llm.ts:17-47`.
- **Scenario:** one provider per deployment is deliberate (data residency, fail closed), so a Bedrock or Anthropic outage stops all model work.
- **Fix:** add exponential backoff. Optionally add a same-country second region, with firm consent. Show an "AI provider degraded" banner, driven by the capacity-pause state.

**L-14. `parseDueDate` depends on the container's timezone.** `agent-worker/src/jobs/intake-items.ts:89-97`.
- **Fix:** set `TZ=UTC` in all Dockerfiles, or parse the date parts by hand.
- **Status:** Needs check.

**L-15. Steps in `waiting_judgment` resume without re-running the policy check.** `engine/src/runner.ts:107-111`.
- **Status:** Needs check: depends on which capabilities can return `waiting_judgment`.

**L-16. The matter page loads every tab's code up front.** `components/os/matter/cockpit.tsx:15-26`.
- **Scenario:** Tiptap and d3-force load on every matter page; nothing uses `next/dynamic`.
- **Fix:** lazy-load GraphTab and DocEditor. Read the dynamic-import guide in `node_modules/next/dist/docs` first, since AGENTS.md says this Next.js version differs.

**L-17. There is no rule-based deadline arithmetic (a product gap).**
- **Scenario:** no business-day, holiday, court-vacation or limitation computation exists. Dates come from LLM extraction or regexes. Nothing rolls a weekend or holiday deadline forward (FRCP 6(a); Limitation Act 1963 s.4). `lib/os/calendar.ts:40` only flags weekend dates.
- **Fix:** make sure the UI and marketing never imply computed court deadlines. If computed deadlines are on the roadmap, they need per-country holiday and vacation calendars and their own tests.

---

## Code health

### The 15 largest source files

| Lines | File | Live? | Recommendation |
|---|---|---|---|
| 4,402 | `components/assistant-chat.tsx` | No importers (v3 assistant) | Delete |
| 2,039 | `components/table-review-data-table.tsx` | 1 importer | Split columns, cell renderers and toolbar if kept; check whether v5 still uses it |
| 1,912 | `components/reui/event-calendar/event-calendar.tsx` | Vendored calendar | Leave as vendored, or replace with the OS calendar |
| 1,701 | `components/ui/waveform.tsx` | 2 importers | Vendored UI; leave |
| 1,615 | `components/vault-table.tsx` | No importers | Delete |
| 1,473 | `components/ai-elements/prompt-input.tsx` | 1 importer | Vendored; leave |
| 1,368 | `components/reui/event-calendar/event-calendar-time-grid.tsx` | Vendored | Leave |
| 1,320 | `agent-worker/src/agent.ts` | Legacy worker, not in prod compose | Decide whether agent-worker ships; if so, split the tool loop, prompts and persistence |
| 1,288 | `components/reui/event-calendar/event-calendar-month-view.tsx` | Vendored | Leave |
| 1,179 | `lib/document-generator/builders.ts` | 1 importer | Split per document type |
| 1,111 | `components/org/firm-admin.tsx` | No importers (v4) | Delete |
| 1,104 | `agent-worker/src/tools/connector-tools.ts` | Legacy worker | Split per connector if kept |
| 1,063 | `components/reui/event-calendar/event-calendar-dnd.tsx` | Vendored | Leave |
| 995 | `components/playbooks-table.tsx` | No importers | Delete |
| 844 | `components/chat-interface.tsx` | 1 importer | Check whether it is reachable from a v5 route |

The v5 engine is well factored: its largest file is `engine/src/browse.ts` at 457 lines.

### Dead code
- An approximate scan finds **86 files, about 22,300 lines**, under `components/`, `lib/` and `hooks/` whose basename is never imported.
- Notable ones: `assistant-chat.tsx`, `vault-table.tsx`, `org/firm-admin.tsx`, `playbooks-table.tsx`, `assistant-ui/elements/thread.aui.tsx`, `chat-input.tsx`, `login-form.tsx`, `app-sidebar.tsx`, `files-drawer.tsx`, `lib/agent-runs-server.ts`, `lib/agent-skills.ts`, `lib/connectors/connector-health.ts`.
- **Action:** run `knip` (or `ts-prune`) to confirm, then delete in one PR.

### The headline test count overstates coverage of the live product
- 44 of the 94 test files cover `agent-worker`, which is not in `docker-compose.prod.yml`.

### Duplicated logic between app and engine
- `lib/os/country.ts` and `engine/src/country.ts`: the comments say "keep in step" by hand.
- `lib/os/pb.ts` and `engine/src/pb.ts`.
- `lib/os/billing.ts` and `agent-worker/src/billing.ts`.
- Date helpers: `engine/src/workflow/time.ts` and `lib/os/schedule-time.ts`.
- **Action:** move the country profile codes and date helpers into one shared module, or at least add a test that asserts the two copies agree.

### `any` hot spots
1,457 occurrences in total. The densest:

| Count | File |
|---|---|
| 65 | `components/assistant-chat.tsx` (dead) |
| 31 | `lib/assistant-utils.ts` |
| 28 | `engine/src/runner.ts` |
| 26 | `engine/src/quick.ts` |
| 24 | `lib/os/phone/server.ts` |
| 24 | `lib/os/billing.ts` |
| 24 | `engine/src/workflow/jobs.ts` |
| 20 | `engine/src/workflow/mail.ts` |
| 20 | `engine/src/browse.ts` |
| 18 | `engine/src/chat.ts` |

The engine reads most PocketBase records as `getFullList<any>`. Typed record interfaces for `plans`, `plan_steps`, `messages`, `sources`, `connectors` and `proposals` would have caught several of the status-field bugs above.

### Test coverage gaps on critical paths
None of these has a test:

- **Runner:** stale-step resume, capacity pause and re-queue, retry and fail, dependency cancel, cancel mid-step.
- **Budget:** `budget.ts`, cache staleness and metering of failed calls.
- **LLM:** `llm.ts` retry and capacity classification.
- **Ingestion:** `ingest.ts` and `extract.ts` failure states (corrupt PDF or DOCX, OCR fallback, stuck `extracting`).
- **Approvals:** `decideProposal` and engine approvals under double submit; `ensureApproval` idempotency.
- **Scheduler:** leases, retries and duplicate proposals.
- **Mail sync:** Gmail paging past `max`, Outlook 410.
- **All-day events:** US timezones across brief, calendar and reminders.
- **Voice and browser:** websocket error paths.
- **Billing:** month rollover and phone admission spend.

---

## Fix before go-live

1. **C-1:** S3 versioning, Object Lock or replication, plus a delete-restricted key, for client files.
2. **C-2:** error tracking with scrubbing, external uptime checks, a backup dead-man alert and a disk alert.
3. **C-3:** stop Gmail sync from skipping mail past `max`, with a test.
4. **H-1:** recover expired Outlook delta links.
5. **H-2:** fix all-day events for US users (store at 12:00Z, backfill).
6. **H-3:** step deadlines and fetch timeouts, so hung steps fail instead of running forever.
7. **H-4:** make proposal and approval decisions idempotent.
8. **H-5:** add websocket `'error'` handlers and process handlers in voice and browser.
9. **H-6, M-2:** startup sweeps for `running` messages and `extracting` sources.
10. **H-8:** log rotation and image pruning.
11. **H-9, H-10:** `init: true`, grace periods, SIGTERM handling, a pre-migration backup, and image-tag rollback.
12. **H-13:** classify token errors properly and email users on `needs_reconnect`.
13. **M-9:** retry failed deadline-reminder emails.
14. **M-10:** use local dates for hearing notes, phone deadlines and the model's "TODAY".
15. **M-26:** run one restore drill end to end and write down the steps and timing.
16. **M-22:** split the LLM semaphore so chat and voice are not starved by bulk review.

## Refactor later

- H-7: abortable plans (cancel stops in-flight work).
- H-11, M-17, M-20: patch-based realtime lists, throttled grid writes, and heartbeats out of realtime.
- H-12, M-21: a shared `chunkedIn` helper for every id-list filter.
- M-6: a running monthly spend counter, replacing month scans in the budget and phone admission.
- M-7: atomic leases with renewal, and a proposal de-duplication key.
- M-15: a serialized audit hash chain.
- M-16: paged and streamed audit export and verification.
- M-18, M-19: an evidence verify rewrite and FTS-backed library search.
- M-27: build in CI, push images by SHA, pin digests, `npm ci`, non-root runtime.
- L-1, L-2: a working ESLint flat config with `no-floating-promises`; typecheck every package in CI.
- Delete dead code (about 22k lines, confirmed with `knip`), and decide the fate of `agent-worker` and its Cloud Run workflow.
- Shared country and date modules for the app and engine; typed PocketBase records in the engine.
- Engine tests for the runner, budget, LLM classification, ingestion, scheduler and approvals.
- L-16: lazy-load heavy matter tabs.
- L-17: a rule-based deadline calculator with US and India court calendars, if it is on the roadmap.
