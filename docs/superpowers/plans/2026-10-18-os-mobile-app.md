# CouncilGPT OS Mobile App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A native iOS + Android app (Flutter) for CouncilGPT OS v5 with full web parity, push, capture (scan, share, record) and advanced voice mode, plus the small backend additions it needs, shipped to TestFlight and Play internal testing.

**Architecture:** New Flutter app in `os-mobile/` inside this repo. It reads through PocketBase (SDK pointed at `<site>/pb`, realtime at `<site>/pb/api/realtime`) and writes only through `/api/os/*` with `Authorization: Bearer <pb token>`, mirroring web. Backend gains a `devices` registry, a `push_log` dedupe table, an FCM sender and dispatcher in the engine's workflow tick, deep-link well-known files, and a hosted Drive picker page.

**Tech Stack:** Flutter 3.47 / Dart 3, Riverpod 3, go_router (StatefulShellRoute), pocketbase (Dart), flutter_secure_storage, local_auth, firebase_messaging, record, a streaming PCM player, web_socket_channel, file_picker, image_picker, a native document scanner plugin, share-intent receiver, share_plus, pdf viewer, open_filex, webview_flutter, app_links. Backend: Next.js 16 route handlers, PocketBase JS migrations, engine (Node, vitest).

**Spec:** `docs/superpowers/specs/2026-10-18-os-mobile-app-design.md` (read it first; section numbers below refer to it).

## Global Constraints

- App folder `os-mobile/`, Dart package `councilgpt_os`, bundle/application ID `com.councilgpt.os`, home-screen name `CouncilGPT`, store name `CouncilGPT OS`, version `1.0.0+1`. Never touch `../mobile`.
- URL scheme `councilgptos://`. Sites: US `https://app.us.councilgpt.com`, India `https://app.in.councilgpt.com`, custom URL under Advanced.
- Never use the em dash character in any UI string, notification, or doc copy. Plain lawyer language (UI-CONTRACT language rules: matter, objective, plan, evidence, source, judgment, approval, work product; Lisa is "she"; no "AI magic", "copilot", "prompt").
- Writes only through `/api/os/*`; reads through PocketBase as the signed-in user. No new server read paths for things web already reads.
- PocketBase filters: never OR more than 50 ids in one filter; chunk at 50 (filters die past ~3.5k chars).
- HTTP 401: refresh once, then sign out. 403: show "You don't have access to this" in place, never sign out. 402: "Monthly spending limit reached." Network failure: offline banner over cached data.
- Uploads: extensions exactly `lib/os/file-types.ts` `SOURCE_EXTENSIONS`, max 50 MB per file (`MAX_SOURCE_BYTES`), up to 10 attachments per Lisa message.
- Push payloads: kind, generic title, opaque ids only. No matter, client, document or email text unless the firm's `push_show_matter` is on (then the matter's short reference only).
- Design tokens are the web's (`app/globals.css`) converted from OKLCH to sRGB; fonts Geist, Geist Mono, Newsreader bundled; light and dark themes; 44pt min touch targets; 48pt pinned decision buttons; Reduce Motion respected.
- Gates: backend `npx tsc --noEmit -p tsconfig.json` + `npx vitest run <files>` + `cd engine && npm test`; mobile `flutter analyze` (zero issues) + `flutter test`. ESLint config is empty and is not a gate.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **App returns from background after an hour** (token near expiry, realtime SSE dropped): every visible list refetches on resume, realtime resubscribes, a 401 refreshes once silently. Owner: Task M4 (test `resume_refetches_and_resubscribes`) and M3 (test `401_refreshes_once_then_signs_out`).
2. **Approval already decided by someone else** (stale detail, double tap): Approve sends once (button disabled while in flight), server rejection shows the server's message and the screen reloads to the decided state. Owner: Task M14 (tests `approve_is_single_flight`, `stale_approval_shows_server_message_and_reloads`).
3. **Push or deep link to a matter the user is walled off from or that was deleted**: lands on an in-place "You don't have access to this" or "This was removed" screen, no crash, no sign-out. Owner: Task M23 (test `deeplink_to_forbidden_matter_shows_no_access`).
4. **Upload of an unsupported, oversized or zero-byte file** from Files, share sheet or scanner: rejected before network with a plain message naming the file and the rule; other files in the batch still upload. Owner: Task M11 (test `batch_upload_skips_invalid_files_with_reasons`) and M21.
5. **Voice interrupted** (phone call, Bluetooth route change, mic permission denied, socket drop): session pauses or ends cleanly with a plain message, the mic is released, and a dropped socket reconnects using a fresh ticket while the server sends `reconnecting`. Owner: Task M22 (tests `mic_denied_shows_settings_prompt`, `socket_drop_requests_new_ticket`, `interruption_releases_mic`).

---

## Part B: Backend (this repo, TypeScript)

### Task B1: Devices registry and push log

**Files:**
- Create: `infra/v5/pocketbase/pb_migrations/1790002700_devices.js`
- Create: `app/api/os/devices/route.ts`, `app/api/os/devices/[id]/route.ts`
- Modify: `lib/os/types.ts` (add `DeviceRecord`)
- Test: `__tests__/os-devices.test.ts`

**Interfaces:**
- Produces: collection `devices` {firm rel, user rel, platform select ios|android, token text (unique index), app_version text, locale text, last_seen date, push_enabled bool, prefs json {approvals,lisa,plan,deadlines,inbox,browser: bool, muted_matters: string[]}}; list/view rule own rows only (`user = @request.auth.id`), create/update/delete null.
- Produces: collection `push_log` {user rel, kind text, ref text, sent date}; unique index (user, kind, ref); all rules null.
- Produces: collection field `firms.push_show_matter` bool (default false).
- Produces: `POST /api/os/devices {platform, token, app_version, locale}` → `{id}` (upsert by token; a token moving to another user is reassigned). `POST /api/os/devices/:id {push_enabled?, prefs?}` → `{ok:true}`. `DELETE /api/os/devices/:id` → `{ok:true}`. Only the owning user may touch a row (else 404).

- [ ] **Step 1:** Write failing tests in `__tests__/os-devices.test.ts` following the mocking pattern of an existing route test (e.g. `__tests__/addin-pairing.test.ts`): `registers_device_and_upserts_by_token`, `reassigns_token_to_new_user`, `rejects_unknown_platform_400`, `prefs_update_only_by_owner_else_404`, `delete_only_by_owner_else_404`.
- [ ] **Step 2:** Run `npx vitest run __tests__/os-devices.test.ts`; expect FAIL (module not found).
- [ ] **Step 3:** Write the migration in the style of `1790002620_two_factor.js` / `1790002100_workflow_foundation.js` (idempotent `try findCollectionByNameOrId` guards, a down migration). Write the routes with `handle`, `requireUser`, `adminPb`, zod bodies, `audit` type `device.registered` / `device.removed`.
- [ ] **Step 4:** Run the tests and `npx tsc --noEmit -p tsconfig.json`; expect PASS and no new errors.
- [ ] **Step 5:** Commit `feat(push): device registry and push log`.

### Task B2: FCM sender and payload privacy

**Files:**
- Create: `engine/src/workflow/push.ts`
- Test: `engine/__tests__/push.test.ts`
- Modify: `deploy/env.schema` (rows `FCM_PROJECT_ID in,us optional ^[a-z0-9-]+$`, `FCM_SERVICE_ACCOUNT_JSON in,us optional -`), `docker-compose.prod.yml` and `docker-compose.v5.yml` (pass both to `engine`)

**Interfaces:**
- Produces: `type PushKind = 'approval' | 'lisa_reply' | 'plan_step' | 'deadline' | 'lead' | 'browser'`.
- Produces: `buildPayload(kind: PushKind, ids: {matter?: string; record: string}, opts: {matterRef?: string; showMatter: boolean; detail?: 't1'|'t3'|'failed'}): {title: string; body: string; data: Record<string,string>}`. Titles (exact): approval "An approval needs you"; lisa_reply "Lisa has answered" (failed: "Lisa could not finish"); plan_step "A step is waiting on your judgment"; deadline t1 "A hearing or filing is due tomorrow", t3 "A hearing or filing is due in 3 days"; lead "A new lead arrived"; browser "Lisa has a question about a web task". Body is `matterRef` when `showMatter` and present, else "Open CouncilGPT to see it". `data` = {kind, record, matter?, link} where `link` is the app path (see M23 route table).
- Produces: `sendPush(userIds: string[], kind: PushKind, ref: string, payload): Promise<number>`: skips users already in `push_log` for (user, kind, ref), skips devices with `push_enabled=false` or prefs turning that kind off or the matter muted, sends FCM HTTP v1 (`https://fcm.googleapis.com/v1/projects/{FCM_PROJECT_ID}/messages:send`) with an OAuth token minted from the service account (RS256 JWT signed with `node:crypto`, cached ~50 min; no new dependency), APNs `apns-collapse-id` = ref, Android `collapse_key` = ref, deletes devices on `UNREGISTERED`/`INVALID_ARGUMENT` token errors, writes `push_log` after the first successful device send per user. Returns the number of users notified. No-op returning 0 when env unset. Never throws.

- [ ] **Step 1:** Failing tests: `payload_never_contains_matter_when_flag_off`, `payload_uses_matter_ref_when_flag_on`, `noop_without_env`, `skips_already_logged_user`, `respects_prefs_and_muted_matters`, `deletes_unregistered_tokens`, `jwt_is_rs256_with_fcm_scope` (mock `fetch` and the `db()` client like `engine/__tests__/mail-sync.test.ts`).
- [ ] **Step 2:** `cd engine && npx vitest run __tests__/push.test.ts`; expect FAIL.
- [ ] **Step 3:** Implement `push.ts`. Update env.schema and both compose files.
- [ ] **Step 4:** Tests pass; `node scripts/check-env-coverage.mjs` passes; `cd engine && npx tsc --noEmit` clean.
- [ ] **Step 5:** Commit `feat(push): FCM sender with content-free payloads`.

### Task B3: Push dispatcher

**Files:**
- Create: `engine/src/workflow/push-dispatch.ts`
- Modify: `engine/src/workflow/scheduler.ts` (call `dispatchPush()` once per workflow tick, guarded by a busy flag like `exporting`), `engine/src/workflow/reminders.ts` (after each successful email, `sendPush([u.id], 'deadline', \`${d.id}:${which}\`, buildPayload('deadline', …))`)
- Test: `engine/__tests__/push-dispatch.test.ts`

**Interfaces:**
- Consumes: B2 `sendPush`, `buildPayload`.
- Produces: `dispatchPush(now = new Date()): Promise<number>`. Scans a 15-minute window (`updated >= now-15m`) per source, relying on `push_log` for dedupe:
  - `approvals` status `pending` → matter team minus walled, filtered by role: `required_role === 'partner'` → users with role partner; `any`/empty → all team. ref = approval id.
  - `messages` role `lisa`, status `complete|failed` → `messages.user` (the asker; skip if empty). ref = message id.
  - `plan_steps` status `waiting_judgment|blocked` → matter team. ref = `${step.id}:${status}`.
  - `inbox_items` that are leads (check `lib/os/types.ts` for the lead marker) → owning user. ref = id.
  - `browser_tasks` status waiting on an answer (read the status values in `lib/os/types.ts`) → owning user. ref = `${id}:${updated}`.
  - Skips matters with status archived/deleted and firms where `firmLive(firm)` is false. Load users with chunked id filters (≤50).

- [ ] **Step 1:** Failing tests: `approval_partner_only_targets_partners`, `approval_any_targets_team_minus_walled`, `lisa_reply_targets_asker_only`, `plan_step_waiting_judgment_targets_team`, `archived_matter_sends_nothing`, `second_pass_sends_nothing` (push_log dedupe), `reminder_email_also_pushes`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement and wire into scheduler and reminders.
- [ ] **Step 4:** `cd engine && npm test` all pass; `npx tsc --noEmit` clean.
- [ ] **Step 5:** Commit `feat(push): dispatcher for approvals, replies, judgments, deadlines, leads, web tasks`.

### Task B4: Firm push privacy switch, deep links, hosted Drive picker

**Files:**
- Modify: `app/api/os/firm/route.ts` (accept `push_show_matter?: boolean`, admin only, audited), `components/os/admin/*` where firm policies render (add the switch "Show the matter reference in phone notifications", off by default)
- Create: `app/.well-known/apple-app-site-association/route.ts` (JSON, `applinks.details[0].appIDs = [\`${IOS_TEAM_ID}.com.councilgpt.os\`]`, `components: [{ "/": "/m/*" }]`), `app/.well-known/assetlinks.json/route.ts` (package `com.councilgpt.os`, fingerprints from `ANDROID_CERT_SHA256` comma list); both 404 when env unset
- Create: `app/m/[...path]/page.tsx` (web fallback: maps `/m/matters/:id[/tab]`, `/m/approvals/:id`, `/m/work/:id`, `/m/today`, `/m/inbox/:id`, `/m/calendar` to the real web URLs with `redirect()`)
- Create: `app/m/drive-picker/page.tsx` (client page: reads `#t=<pb token>&matter=<id>` from the fragment, loads the token into the PocketBase store, runs the same Google Picker flow as the web Documents tab, posts to `POST /api/os/matters/:id/drive`, then navigates to `councilgptos://drive-done?count=N` or `councilgptos://drive-done?error=...`)
- Modify: `deploy/env.schema` (`IOS_TEAM_ID in,us optional ^[A-Z0-9]{10}$`, `ANDROID_CERT_SHA256 in,us optional -`), `docker-compose.prod.yml` (pass to app)
- Test: `__tests__/os-deeplinks.test.ts`

**Interfaces:**
- Produces: web paths `/m/*` (above) used by push `data.link` and universal links.
- Produces: `GET /m/drive-picker#t=…&matter=…` contract used by M11.

- [ ] **Step 1:** Failing tests: `aasa_lists_team_bundle_and_m_paths`, `aasa_404_without_team_id`, `assetlinks_lists_fingerprints`, `m_path_maps_matter_tab_to_web_url`, `firm_push_show_matter_admin_only`.
- [ ] **Step 2:** Run; FAIL.
- [ ] **Step 3:** Implement. Reuse the existing Drive picker code from the Documents tab component rather than copying it (extract a shared hook if needed).
- [ ] **Step 4:** Tests and tsc pass. Load `/m/drive-picker` locally in the browser pane with a fragment token and confirm it renders the picker button or the "not set up" reason.
- [ ] **Step 5:** Commit `feat(mobile): deep links, push privacy switch, hosted Drive picker`.

### Task B5: Local backend for app development (no Docker on this Mac)

**Files:**
- Create: `os-mobile/tool/dev-backend.sh`, `os-mobile/tool/README.md`

**Interfaces:**
- Produces: one command that runs PocketBase (pinned release binary downloaded into `os-mobile/.dev/` (gitignored), `--dir os-mobile/.dev/pb_data --hooksDir infra/v5/pocketbase/pb_hooks --migrationsDir infra/v5/pocketbase/pb_migrations --http 127.0.0.1:8091`), the Next app on :3100 with `OS_PB_URL=http://127.0.0.1:8091`, and the engine, then seeds the demo firm with the repo's existing demo seeding (find it via `scripts/demo-features.mjs` and `demo/`). Demo login per UI-CONTRACT: `j.smith@ashfordkeane.com` / `councilgpt-demo`. The app reaches it at `http://localhost:3100` (iOS Simulator) and `http://10.0.2.2:3100` (Android emulator) via the custom server field.

- [ ] **Step 1:** Write the script; verify with `curl -s localhost:3100/api/os/deployment` and a PocketBase health check; sign in through `POST /api/os/auth/login {action:'password'}` with the demo account and get a token.
- [ ] **Step 2:** Commit `chore(mobile): local backend runner for app development`.

---

## Part M: Mobile app (`os-mobile/`, Dart)

Every M task: write tests first where the step lists them, `flutter analyze` must report zero issues, `flutter test` passes, commit with a `feat(os-mobile): …` message. Screens implement loading (skeleton), empty, error and offline states with plain copy. Each screen task ends by running the app on the iOS Simulator against the B5 backend and taking a screenshot of each new screen in light and dark (store under `os-mobile/docs/screens/<task>/`, gitignored originals larger than 300 KB are fine to skip).

### Task M1: Scaffold, identity, theme

**Files:** `os-mobile/` (flutter create `--org com.councilgpt --project-name councilgpt_os --platforms ios,android`), `pubspec.yaml`, `analysis_options.yaml` (flutter_lints + `prefer_const_constructors`, `require_trailing_commas` off), `lib/main.dart`, `lib/app/app.dart`, `lib/app/theme/tokens.dart`, `lib/app/theme/typography.dart`, `lib/app/theme/theme.dart`, `assets/fonts/` (Geist, GeistMono, Newsreader variable TTFs from their official OFL releases), `assets/brand/` (copy `public/brand/councilgpt-*.svg`, `lisa-*.svg`), `.gitignore`, `test/theme_test.dart`

**Interfaces:**
- Produces: `class Tokens` with light and dark `ColorScheme` + `StatusColors` ThemeExtension {ok, okSoft, run, runSoft, judgment, judgmentSoft, blocked, blockedSoft, lisaAccent, paper, border, muted, mutedFg}; values computed from `app/globals.css` `:root` and `.dark` OKLCH (convert once, write hex constants with the OKLCH in a comment).
- Produces: `AppText` styles: `display` (Newsreader 28), `title` (Newsreader 20), `section` (Geist 11, w600, letterSpacing 0.6, uppercase), `body` (Geist 15), `meta` (Geist 13 muted), `mono` (GeistMono 13). All scale with `MediaQuery.textScaler`.
- Bundle IDs: iOS `com.councilgpt.os`, Android `applicationId`/`namespace` `com.councilgpt.os`, display name `CouncilGPT`, minSdk 24, iOS deployment target 16.0.

- [ ] Tests `primary_matches_web_forest_green` (light primary hex equals the converted `oklch(0.42 0.09 155)`), `dark_theme_has_all_status_colors`, `text_styles_use_bundled_fonts`.
- [ ] `flutter analyze` clean, `flutter test` pass, app launches on simulator showing a themed placeholder.
- [ ] Commit.

### Task M2: Design system widgets

**Files:** `lib/ui/` : `pill.dart`, `status_dot.dart`, `step_glyph.dart` (glyphs and labels exactly as web `STEP_META` in `components/os/ui.tsx`), `severity_badge.dart`, `verified_mark.dart`, `avatar.dart`, `lisa_mark.dart`, `section_title.dart`, `skeleton.dart`, `empty_state.dart`, `error_state.dart`, `offline_banner.dart`, `sheet.dart` (modal bottom sheet with grabber, drag-to-dismiss, keyboard-safe), `decision_bar.dart` (pinned full-width 48pt buttons, primary + secondary + tertiary, single-flight: disables all while the async callback runs, haptic on success), `segmented_tabs.dart` (scrolling, first N visible + "More"), `list_row.dart`, `toast.dart`; `test/ui/*_test.dart`

**Interfaces:**
- Produces: `DecisionBar({required List<DecisionAction> actions})`, `DecisionAction({String label, DecisionKind kind /*primary|secondary|destructive*/, Future<void> Function() onPressed})`.
- Produces: `AppSheet.show<T>(BuildContext, {required Widget child, String? title})`.
- Produces: `SegmentedTabs({required List<TabSpec> tabs, int visible = 4, required String current, required ValueChanged<String> onSelect})`.

- [ ] Tests: `decision_bar_is_single_flight`, `step_glyph_labels_match_web`, `segmented_tabs_overflow_goes_to_more`, `skeleton_respects_reduce_motion`, `widgets_render_at_text_scale_2`.
- [ ] Commit.

### Task M3: Core: site, HTTP client, PocketBase client, auth store, formatting

**Files:** `lib/core/site.dart`, `lib/core/api/api_client.dart`, `lib/core/api/api_error.dart`, `lib/core/pb/pb_client.dart`, `lib/core/pb/secure_auth_store.dart`, `lib/core/pb/filters.dart`, `lib/core/format.dart`, `lib/core/files/file_rules.dart`; tests under `test/core/`

**Interfaces:**
- Produces: `sealed class Site { String get baseUrl; String get label; }` with `Site.us`, `Site.india`, `Site.custom(String url)`; `Site.defaultForLocale(Locale)` (IN → india, else us); persisted in shared_preferences key `site`.
- Produces: `OsApi` (Riverpod `osApiProvider`): `Future<T> get<T>(String path, {Map<String,String>? query})`, `post(String path, Object? body)`, `delete(String path)`, `upload(String path, {required List<UploadFile> files, Map<String,String> fields, void Function(int sent, int total)? onProgress})`, `download(String path) → Future<File>` (to temp, name from Content-Disposition). Paths are relative to `/api/os`. Adds Bearer, no Origin header, 60 s timeout (uploads none).
- Produces: `ApiError` {kind: unauthorized|forbidden|notFound|payment|validation|conflict|network|server, message (server's `error` field when present)}.
- Produces: `pbProvider` (PocketBase at `${site.baseUrl}/pb`, `SecureAuthStore` backed by flutter_secure_storage key `pb_auth`), `authStateProvider` (user record or null).
- Produces: `idFilter(String field, List<String> ids) → List<String>` chunks of ≤50 OR'd equality clauses; `pbTime(DateTime)`.
- Produces: `relTime`, `shortDate`, `dateTime`, `usd` matching `lib/os/format.ts` outputs.
- Produces: `FileRule.check(String name, int bytes) → String?` (null when ok, else the plain reason: "<name> is larger than 50 MB", "<name> is not a file type CouncilGPT can read", "<name> is empty").

- [ ] Tests: `401_refreshes_once_then_signs_out`, `403_maps_to_forbidden_and_keeps_session`, `402_maps_to_payment_message`, `server_error_message_is_surfaced`, `id_filter_chunks_at_50`, `file_rule_matches_web_extensions_and_limit`, `format_matches_web_examples` (copy 3 example in/out pairs from `lib/os/format.ts` behaviour), `site_defaults_to_india_for_en_IN`.
- [ ] Commit.

### Task M4: Live data, cache, lifecycle

**Files:** `lib/core/pb/live.dart`, `lib/core/cache/query_cache.dart`, `lib/core/lifecycle.dart`; `test/core/live_test.dart`

**Interfaces:**
- Produces: `liveListProvider(LiveQuery q)` (family; `LiveQuery {collection, filter, sort, expand, fields, perPage=200}` with value equality) → `AsyncValue<List<RecordModel>>`; subscribes to `pb.collection(q.collection).subscribe('*')`, refetches debounced 150 ms, unsubscribes on dispose, first paint from cache then network.
- Produces: `liveRecordProvider(LiveRecordQuery q)` same for one id.
- Produces: `QueryCache.read/write(String key, List<Map>)` on disk (app support dir, iOS file protection complete-until-first-unlock).
- Produces: `AppLifecycle` that on resume refreshes the auth token (once), reconnects realtime and invalidates all live providers.
- Produces: `connectivityProvider` (online/offline) driving `OfflineBanner`.

- [ ] Tests (fake PocketBase): `debounces_realtime_bursts_to_one_fetch`, `serves_cache_then_network`, `unsubscribes_on_dispose`, `resume_refetches_and_resubscribes`.
- [ ] Commit.

### Task M5: Data models

**Files:** `lib/data/models/*.dart` (one file per record type in `lib/os/types.ts` that the app reads: user, firm, client, matter, source, source_text, plan, plan_step, issue, evidence, work_product, approval, proposal, deadline, task, message, event, inbox_item, lead, brief, browser_task, connector, playbook, clause, library_document, memory, hearing_note, matter_graph, tabular, data_export, compliance_control, evaluation, firm_intake, schedule, device); `lib/data/citations.dart`; `test/data/*`

**Interfaces:**
- Produces: immutable classes with `fromRecord(RecordModel)` tolerant of missing fields; enums with an `unknown` fallback; `Matter.health` typed.
- Produces: `parseCitations(String markdown) → List<CitationRef>` for `[[E:id]]` (numbered in order of first appearance, duplicates share a number), and `messages.citations` mapping.

- [ ] Tests: `matter_from_record_tolerates_missing_health`, `unknown_status_maps_to_unknown`, `citations_numbered_by_first_appearance`.
- [ ] Commit.

### Task M6: Sign-in and account security

**Files:** `lib/features/auth/` (`sign_in_screen.dart`, `code_screen.dart`, `second_step_screen.dart`, `authenticator_setup_screen.dart`, `recovery_codes_screen.dart`, `invite_screen.dart`, `site_picker.dart`, `auth_controller.dart`); `test/features/auth/auth_controller_test.dart`

**Interfaces:**
- Consumes: M3 `OsApi`, `pbProvider`, `Site`.
- Produces: `AuthController` state machine over `POST /api/os/auth/login` actions `email-code` (OTP requested with PocketBase `users.requestOTP(email)` first), `password`, `verify`, `setup`, `setup-confirm`, mirroring `app/(os)/login` behaviour exactly (read that page). Pending ticket kept in memory only. On `{token, record}` saves to `SecureAuthStore`.
- Invite: `/invite/[code]` equivalent via `POST /api/os/people/redeem` (read `app/invite/[code]` for the body), reached from a universal link `/m/invite/:code` or a pasted link.

- [ ] Tests: `email_code_flow_reaches_signed_in`, `password_then_authenticator_step`, `first_time_setup_shows_recovery_codes_once`, `rate_limited_message_is_shown`, `site_change_signs_out_previous_site`.
- [ ] Screens: email field with region line under it ("United States · Change"), 6-digit code field with autofill (`AutofillHints.oneTimeCode`), authenticator setup shows the secret and a "Copy" plus an "Open in authenticator app" `otpauth://` link (no QR scan needed on the same phone).
- [ ] Commit.

### Task M7: Shell, navigation, app lock

**Files:** `lib/app/router.dart`, `lib/app/shell.dart`, `lib/app/lisa_orb.dart`, `lib/app/account_sheet.dart`, `lib/core/lock/app_lock.dart`, `lib/app/routes.dart`; `test/app/router_test.dart`

**Interfaces:**
- Produces: route table (also the deep-link table used by B2 `data.link` and B4 `/m/*`): `/today`, `/matters`, `/matters/:id?tab=&issue=&doc=`, `/matters/new`, `/approvals`, `/approvals/:id`, `/inbox`, `/inbox/:id`, `/calendar`, `/work`, `/work/:id`, `/library`, `/browser`, `/browser/:id`, `/admin`, `/settings`, `/voice`. `StatefulShellRoute.indexedStack` with branches Today, Matters, Approvals, Inbox; the centre orb is not a branch.
- Produces: `LisaOrb` (tap → `voiceController.start()` from M22; long-press → Ask sheet with text field and command search over matters/approvals/pages). Until M22 lands, tap opens the Ask sheet.
- Produces: `AppLock`: when enabled (Settings), requires `local_auth` on cold start and after >60 s in background; app switcher privacy cover (blurred brand screen) always on.
- Approvals tab badge = count of pending approvals the user can decide (live).

- [ ] Tests: `signed_out_redirects_to_sign_in`, `deep_link_paths_resolve_to_routes`, `lock_required_after_60s_background`.
- [ ] Commit.

### Task M8: Today

**Files:** `lib/features/today/` ; tests `test/features/today_test.dart`

Read `app/(os)/today` and its components and reproduce the same sections and data sources: Needs you (approvals, judgments, questions), Agenda (today's hearings, deadlines, tasks), Lisa working / finished, Since yesterday (collapsed row), brief (`briefs`), tasks (check off via `POST /api/os/tasks/:id`, add via `POST /api/os/tasks`). Every row deep-links to its record.

- [ ] Tests: `needs_you_lists_pending_approvals_first`, `past_items_never_say_in_a_moment` (mirror commit 75a274a behaviour), `task_check_off_is_optimistic_and_rolls_back_on_error`.
- [ ] Commit.

### Task M9: Matters list and matter cockpit chrome, Overview, objective

**Files:** `lib/features/matters/` (`matters_screen.dart`, `matter_screen.dart`, `matter_header.dart`, `overview_tab.dart`, `objective_sheet.dart`, `matter_controller.dart`); tests

- List: search, filters (mine, status, practice, archived), Lisa state dot per matter, chunked queries. Cockpit: header collapses to name + status on scroll; `SegmentedTabs` with visible Overview, Lisa, Documents, Issues; More: Plan, Court, Work, Review, Graph, Browser, Activity, Closure (hide Browser when the firm switch is off, as web does). Overview shows objective, health, next deadline, Lisa note; set or change the objective via `POST /matters/:id/objective {objective}`.
- [ ] Tests: `tab_query_param_selects_tab`, `walled_user_sees_no_access_state`, `objective_submit_shows_compiling_plan`.
- [ ] Commit.

### Task M10: Lisa markdown, citations, evidence and source viewer

**Files:** `lib/ui/lisa_markdown.dart`, `lib/features/evidence/evidence_sheet.dart`, `lib/features/evidence/source_viewer.dart`; tests

- `LisaMarkdown(content, {passages})` renders headings, lists, tables (horizontally scrollable), code, links; `[[E:id]]` → numbered `CitationChip` → `EvidenceSheet` (quote, locator, match quality, verified mark, human-reviewed toggle via `POST /evidence/:id`, "Open source"). `SourceViewer(sourceId, start, end)` loads `source_texts` and scrolls to and highlights the passage; "Open original" opens the file (M11 opener).
- [ ] Tests: `renders_citation_chips_in_order`, `unverified_evidence_is_labelled`, `source_viewer_highlights_range`.
- [ ] Commit.

### Task M11: Documents tab, file pickers, scanner, opener

**Files:** `lib/features/documents/` (`documents_tab.dart`, `document_detail.dart`, `upload_controller.dart`, `drive_import.dart`), `lib/core/files/pickers.dart`, `lib/core/files/opener.dart`; tests

**Interfaces:**
- Produces: `Pickers.files()`, `Pickers.photos()`, `Pickers.camera()`, `Pickers.scan()` (native scanner → single multi-page PDF named `Scan <date> <time>.pdf`) → `List<UploadFile>`.
- Produces: `UploadController.upload(matterId, List<UploadFile>, {folder, origin='upload'})` → `POST /matters/:id/sources` multipart `files[]` in batches, per-file progress, `FileRule` check first; returns created source ids. Used by M12, M20, M21.
- Produces: `FileOpener.open(String sourceId | url)`: PDF and images in-app (zoom, page indicator, share); Office and email files via Quick Look / Android intent after `download`; protected file URLs use `pb.files.getToken()` like web.
- Folders, search, status chips (queued, reading, indexed, reviewing, reviewed, failed), versions list, "Upload new version" (`.../versions`, .docx only), delete with confirm (`DELETE .../sources/:sourceId`). Drive import opens `WebView` at `<site>/m/drive-picker#t=<token>&matter=<id>` and closes on `councilgptos://drive-done`.
- [ ] Tests: `batch_upload_skips_invalid_files_with_reasons`, `scan_produces_one_pdf`, `version_upload_rejects_non_docx`, `delete_requires_confirmation`.
- [ ] Commit.

### Task M12: Matter Lisa thread

**Files:** `lib/features/lisa_thread/`; tests

- Live `messages` for the matter; user bubbles, Lisa replies via `LisaMarkdown` with citations and `actions` (objective → confirm then `POST /objective`; ask → prefill). Composer: multiline, attach (M11 pickers, uploaded with `origin='chat'` first, max 10), send `POST /matters/:id/messages {content, attachments}`, running state shows what Lisa is doing, failed state offers retry. Mic button dictates into the composer (M22 dictation mode) and a voice button opens voice mode scoped to the matter.
- [ ] Tests: `attachments_upload_before_send_and_cap_at_10`, `running_then_complete_updates_in_place`, `failed_reply_offers_retry`.
- [ ] Commit.

### Task M13: Plan, Issues, Court, Work, Review, Graph, Activity, Closure tabs

**Files:** `lib/features/matter_tabs/` (one file per tab), `lib/features/work/` (`work_screen.dart`, `work_product_screen.dart`); tests

Each mirrors the web tab in `components/os/matter/*` (read it) with the API from UI-CONTRACT:
- Plan: steps with `StepGlyph`, progress, policy reason; `POST /plans/:id {approve|pause|resume|cancel|revise, skip, objective}`.
- Issues: grouped by severity; detail with readings, council verdict, evidence; `POST /issues/:id {resolve|accept|dismiss|reopen|assign}`; `?issue=` deep link opens detail.
- Court: hearings (deadlines kind hearing), hearing prep (`POST /matters/:id/hearing-prep`, view job result), hearing notes (`/hearing-notes`, dictation).
- Work: list and `WorkProductScreen` (markdown, verification record, versions, approval state, export `GET /work-products/:id?format=docx|pdf|pptx|xlsx|csv|md` → share sheet).
- Review: tabular results as cards per document; start run `POST /matters/:id/tabular`. Graph: entity and relationship list, "Open on desktop" note; build `POST /matters/:id/graph`.
- Activity: events, hash-verified badge (`GET /matters/:id/audit?format=json`), export CSV to share sheet.
- Closure / archive / data exit: same actions as web with confirmation sheets.
- [ ] Tests: `plan_approve_with_skips_sends_ids`, `issue_resolve_requires_resolution_text`, `export_shares_file_with_server_name`, `graph_and_review_are_read_only`.
- [ ] Commit.

### Task M14: Approvals

**Files:** `lib/features/approvals/`; tests

- Queue (pending first, then recent decisions), detail: consequence summary, reason, policy, basis and unresolved counts, full payload (email to/cc/subject/body rendered; linked work product), `DecisionBar` Approve / Return / Reject pinned; Return and Reject ask for a note; email approvals allow editing subject/body/to/cc first (`edits`); partner-only items show "Needs a partner: <names>" and disable buttons for non-partners. Proposals (proposed updates) appear in the same queue with their own actions (`POST /proposals/:id`, read the route for the body).
- [ ] Tests: `approve_is_single_flight`, `stale_approval_shows_server_message_and_reloads`, `non_partner_cannot_decide_partner_item`, `email_edits_sent_with_approval`.
- [ ] Commit.

### Task M15: Inbox

**Files:** `lib/features/inbox/`; tests

Mirror `app/(os)/inbox`: sections leads, matter mail, quarantine, other; read message (HTML rendered safely, remote images off by default with "Show images"), attachments open via M11, draft a reply with Lisa, import into a matter (`POST /api/os/inbox/:id`, read route for actions), lead actions (`POST /leads/:id`).
- [ ] Tests: `remote_images_blocked_by_default`, `import_to_matter_picks_matter`.
- [ ] Commit.

### Task M16: Calendar

**Files:** `lib/features/calendar/`; tests

Agenda (default) and month views; hearings, deadlines, tasks, connected-calendar events (`GET /api/os/calendar`), clash flags, partner firm view toggle, add a date (`POST /deadlines`), edit/confirm (`POST /deadlines/:id`), add to device calendar (`/deadlines/:id/calendar` ICS → share/open).
- [ ] Tests: `all_day_dates_never_shift_timezone`, `clashes_are_flagged`.
- [ ] Commit.

### Task M17: Library

**Files:** `lib/features/library/`; tests

Playbooks (list, detail, import), clauses, templates and precedents (upload via `/library/documents` multipart, draft from template into a matter via `/library/documents/:id/draft`), firm memory (`/memory`), search (`/library/search`).
- [ ] Tests: `search_debounces_and_shows_results`, `draft_from_template_requires_matter`.
- [ ] Commit.

### Task M18: Browser tasks

**Files:** `lib/features/browser/`; tests

Hidden when the firm switch is off. List (`browser_tasks`), start (`POST /browser/tasks`), detail with live view: `POST /browser/ticket` → WebSocket `wss://<site>/browser/ws?t=` rendering JPEG frames (gapless, `gaplessPlayback: true`), Lisa's question with answer field, stop, forget (`/browser/forget`). No touch takeover; a note says "Take over from a computer".
- [ ] Tests: `frames_render_latest_only`, `answer_posts_to_task`.
- [ ] Commit.

### Task M19: Settings and Admin

**Files:** `lib/features/settings/`, `lib/features/admin/`; tests

Settings: profile and avatar, password, two-step sign-in (`/auth/two-factor`), phone line (`/phone`), mail and calendar connections (`/connectors`; connect opens the web OAuth URL in the system browser via `flutter_web_auth_2`-style session and refreshes on return), brief and reminders (`/briefs/settings`), notifications (per-kind switches and muted matters, `POST /devices/:id`), app lock switch, region/server (sign-out required), connected apps (`/tokens` list and revoke), "Set up add-ins and Claude on the web" link, sign out (deletes device row first). Admin (admins only): people (`/people`, invite, role, deactivate), policies and model governance (`/firm`, including `push_show_matter`), compliance (`/compliance/:id`), audit verify (`/audit-verify`), evaluations (read), firm intake, billing (`/billing/portal` → system browser), data exports (`/data/exports`).
- [ ] Tests: `sign_out_deletes_device_then_clears_store`, `admin_hidden_for_non_admin`, `notification_prefs_round_trip`.
- [ ] Commit.

### Task M20: New matter and intake

**Files:** `lib/features/new_matter/`; tests

Mirror `/matters/new`: start from live recording (`record` AAC/m4a chunks every 15 s to `POST /intake/transcribe` with `live=1`, live transcript), uploaded recording (≤500 MB), files (M11 pickers, `POST /intake/read`), or blank. Lisa's pre-filled form shows each value's source quote; lawyer edits and confirms (`POST /matters`). Recording continues with the screen locked (background audio mode) and shows the iOS recording indicator.
- [ ] Tests: `recording_chunks_post_with_live_flag`, `prefilled_fields_show_quotes`, `create_matter_navigates_to_cockpit`.
- [ ] Commit.

### Task M21: Share into CouncilGPT

**Files:** `ios/ShareExtension/` (new target, App Group `group.com.councilgpt.os`), Android intent filters (`ACTION_SEND`, `ACTION_SEND_MULTIPLE` for the accepted MIME types), `lib/features/capture/share_inbox.dart`, `lib/features/capture/matter_picker_sheet.dart`; tests

Shared files land in a "Send to a matter" sheet: recent matters first, search, or "New matter from these files" (opens M20 with files). Uses M11 `UploadController`; invalid files listed with reasons.
- [ ] Tests: `shared_files_validated_before_upload`, `new_matter_option_carries_files`.
- [ ] Verify on simulator: share a PDF from Files into a demo matter.
- [ ] Commit.

### Task M22: Advanced voice mode

**Files:** `lib/features/voice/` (`voice_protocol.dart`, `voice_session.dart`, `audio_io.dart`, `voice_tools.dart`, `voice_screen.dart`, `voice_pill.dart`, `voice_controller.dart`); iOS `Info.plist` background mode `audio`, mic usage string; Android `RECORD_AUDIO`, foreground service type `microphone`; tests

**Interfaces:**
- Consumes: protocol from `voice/src/index.ts`, `voice/src/session.ts`, `components/os/voice/use-lisa-voice.ts`, `components/os/voice/audio.ts`, tools from `lib/os/voice-tools.ts` (read all of them).
- Produces: `VoiceProtocol` encode/decode for client→server `text|image|context|history|note|tool_result|end` and server→client `ready|transcript|interrupted|turn_complete|tool_call|tool_cancel|mode|reconnecting|error|ended`.
- Produces: `VoiceSession.start({String page, String? matterId, String language})`: `POST /voice/session` → ticket → `wss://<site>/voice/ws?t=`; mic PCM16 16 kHz mono in ~100 ms frames (≤32 KB), echo cancellation and noise suppression on; Lisa audio PCM16 24 kHz played gaplessly, flushed instantly on `interrupted`.
- Produces: `VoiceToolRunner`: `SERVER_TOOLS` → `POST /voice/tool {name,args}`; UI tools (navigate to page/matter/tab, open document, open approval, fill new-matter fields from `VOICE_FORM_FIELDS`) run in-app through the router and M20 form controller; image tool sends a camera/photo image (≤700 KB after JPEG re-encode) as `image`; replies with `tool_result`.
- Produces: `VoiceController` (global): `start`, `minimise`, `end`, state (`connecting|listening|speaking|thinking|reconnecting|ended|error`), transcript list; `dictate(TextEditingController)` mode for composers (transcript into text, no Lisa audio).
- UI: full-screen voice view (calm orb in brand brass, live transcript, mute, speaker route, end) and a pill above the tab bar when minimised that persists across navigation; audio session `playAndRecord` with default-to-speaker and Bluetooth allowed.
- [ ] Tests: `encodes_pcm_frames_under_32kb`, `tool_call_round_trip_server_tool`, `ui_tool_navigates_and_returns_result`, `mic_denied_shows_settings_prompt`, `socket_drop_requests_new_ticket`, `interruption_releases_mic`, `interrupted_flushes_playback`.
- [ ] Verify against `app.us` after deploy (voice needs Vertex credentials; not available on B5 local). Before deploy, verify the protocol against local voice service only if credentials exist; otherwise unit tests only, noted in the report.
- [ ] Commit.

### Task M23: Push and deep links in the app

**Files:** `lib/core/push/push_service.dart`, `lib/core/links/deep_links.dart`, `ios/Runner/Runner.entitlements` (aps-environment, associated domains `applinks:app.us.councilgpt.com`, `applinks:app.in.councilgpt.com`), Android intent filters (autoVerify for `/m/*` on both hosts, scheme `councilgptos`); tests

- Ask for notification permission after sign-in with a one-line explanation sheet, not on first launch. Register token via `POST /devices` on sign-in, token refresh and app start; delete on sign-out. Foreground pushes show an in-app banner (suppressed for the thread currently open). Tap → route from `data.link` (B2) with `/m` prefix stripped. Universal links and `councilgptos://` links go through the same resolver.
- [ ] Tests: `link_resolver_maps_m_paths`, `deeplink_to_forbidden_matter_shows_no_access`, `foreground_push_suppressed_on_open_thread`, `token_registered_once_per_change`.
- [ ] Commit.

### Task M24: Polish pass

**Files:** across `lib/`

- Accessibility: Semantics labels on every icon button and glyph; TalkBack/VoiceOver order on Approvals detail; text scale 200% on Today, Approvals detail, Matter header without clipped decisions.
- Dark mode screenshots for every screen; fix contrast below WCAG AA.
- Motion: haptics on approve/return/reject, pull-to-refresh, voice start/stop; Reduce Motion disables non-essential animation.
- Copy sweep: `grep -rn "—" lib/` returns nothing; no "AI", "prompt", "copilot" in UI strings.
- Performance: matters list of 500 rows scrolls at 60 fps in profile mode (`flutter run --profile`), cold start under 2 s on simulator.
- [ ] Commit.

---

## Part R: Verification and release

### Task R1: End-to-end walkthrough

- [ ] Run B5 backend; on iOS Simulator (iPhone 17 Pro) and an Android emulator, walk every row of spec §6 with the demo partner and admin accounts; screenshot each into `os-mobile/docs/screens/e2e/` (gitignored); log defects and fix them in the owning task's files; rerun.
- [ ] Commit fixes.

### Task R2: Release configuration

**Files:** `os-mobile/pubspec.yaml` (icons, splash), `os-mobile/android/key.properties.example`, `os-mobile/android/app/build.gradle.kts` (release signing from `key.properties`), `os-mobile/ios/` (signing team, capabilities), `os-mobile/RELEASE.md`, Firebase config files

- [ ] Icons: CouncilGPT mark (`public/brand/councilgpt-white.svg`) on ink `#1c1b19`-family background matching the web dark ink token; adaptive Android icon; splash paper (light) / ink (dark).
- [ ] Android: generate `~/councilgpt-os-release.jks` (alias `councilgpt-os`), `os-mobile/android/key.properties` (gitignored), `flutter build appbundle --release`, verify with `keytool -printcert -jarfile`.
- [ ] Firebase: register Android and iOS apps `com.councilgpt.os` in the existing CouncilGPT Firebase project chosen in R3 (confirm the project with the user), place `google-services.json` and `GoogleService-Info.plist`.
- [ ] iOS: `flutter build ipa --release` produces an archive; Share Extension and App Group signed with the same team.
- [ ] `RELEASE.md`: exact steps needing the user (Xcode Apple ID sign-in and Organizer upload, App Store Connect record and external TestFlight group, Play Console app and internal track, APNs key upload in Firebase, store listing and privacy labels text drafted in the file).
- [ ] Commit.

### Task R3: Production backend deploy and builds out

- [ ] Merge `v5-matter-os` into `matter-os-in`, **after asking the user right before the merge**; follow `docs/v5/DEPLOY.md`; verify the `devices`/`push_log` collections exist and `/api/os/devices` answers 401 unauthenticated; set `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON`, `IOS_TEAM_ID`, `ANDROID_CERT_SHA256` in `.env.prod` over SSH.
- [ ] Same for `matter-os-us`, again asking first.
- [ ] Create the App Review reviewer account on app.us in a demo firm (password sign-in, no two-step), after asking the user.
- [ ] Smoke test on a device or simulator against app.us: sign in, approval push arrives, voice session works, share-in upload works.
- [ ] Hand the user the AAB, the iOS archive and `RELEASE.md` steps.
