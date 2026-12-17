# Mobile: Case Management, Improve Message, and Voice Input — Design

**Date:** 2026-08-14
**Repos:** `councilgpt/mobile` (Flutter app) and `councilgpt/lisa` (Next.js backend)
**Status:** Approved

## Goal

Bring three capabilities to the LISA mobile app (Flutter, Riverpod, go_router, Cupertino-first):

1. **Case management** — create, view, edit, delete cases and manage collaborators from mobile.
2. **Improve message** — one-tap LLM refinement of the drafted composer text, matching the web "Improve" button.
3. **Voice input** — live streaming speech-to-text in the composer, matching the web's OpenAI Realtime transcription (Telugu/English code-switching).

## Context (as built today)

- Mobile authenticates against PocketBase (`https://us.councilgpt.com`) and calls REST routes on `https://lisa.councilgpt.com` with the PocketBase JWT as a Bearer token.
- Mobile cases are a chat-scoping selector only: `GET /api/mobile/cases/list`, `GET /api/mobile/cases/[id]`, `POST /api/mobile/cases/create`. No edit/delete/members. Selection persists in SharedPreferences (`selected_case_id`) via `CaseListNotifier`.
- The composer is `lib/features/chat/widgets/chat_input.dart`: CupertinoTextField + action row (`+` attach, "Plan first" pill, spacer, send button). No improve or voice affordance exists.
- Web "Improve" calls `POST /api/ai/refine` (`{ lastResponse } → { enhancedDescription }`), currently the only AI route with **no authentication**.
- Web voice streams mic PCM (24 kHz) over WebSocket to OpenAI Realtime (`gpt-live-transcribe`, languages `['te','en']`, `turn_detection: null`, 300 s cap), using an ephemeral token from `POST /api/ai/realtime-token` (PB auth + `voice_access` capability). Shared config lives in `lib/voice/realtime-config.ts`.
- Web case routes `PATCH/DELETE /api/cases/[caseId]` and `/api/cases/[caseId]/members/*` already accept Bearer tokens (`authenticateCaseRequest`) and enforce the `ROLE_PERMISSIONS` matrix in `lib/types/collaboration.ts`. Editable-field whitelist: `name, caseType, status, clientName, clientEmail, description, summary, nextSteps, notes`.

## Decisions

| Decision | Choice |
|---|---|
| Case-management scope | Full: dedicated screens, field editing, owner-only delete, member management |
| Cases entry point | Upgrade the nav-bar case selector: tap → full-screen cases list → detail screen |
| Case API surface | Mobile reuses existing `/api/cases/*` routes (already Bearer-authed); no mirrored `/api/mobile` case routes |
| Improve backend | New authenticated `POST /api/mobile/ai/refine`; ALSO add auth to web `/api/ai/refine` and send the bearer from the web composer |
| Voice approach | Live streaming, web parity (OpenAI Realtime WS), via new `POST /api/mobile/ai/realtime-token` |

---

## Feature 1: Case management

### Navigation & screens (mobile)

- Tapping the case name in the chat nav bar pushes **`/cases`** (`CasesScreen`), replacing today's Cupertino action sheet.
- `CasesScreen`: case list grouped **Open** vs **Closed / On Hold / Pending** (web switcher's bucketing), search filter, pull-to-refresh.
  - Row tap → select case, pop back to chat (preserves the selector's job).
  - Trailing chevron → push **`/cases/:id`** (`CaseDetailScreen`).
  - "New case" button → create form: name (required), caseType (required; the web's 15 `CASE_TYPES`), clientName, description. Posts to existing `POST /api/mobile/cases/create`.
- `CaseDetailScreen`:
  - Displays all fields; intake-written `summary` / `nextSteps` are read-only.
  - **Edit mode** over the web whitelist the UI exposes: `name, caseType, status, clientName, clientEmail, description, notes`. Status picker: Open / Closed / On Hold / Pending. Saves via `PATCH /api/cases/[caseId]`.
  - **Members section**: list collaborators with roles; add (search via `GET /api/cases/[caseId]/member-search`, add via `POST /api/cases/[caseId]/members` with role `view|approver|admin`), change role (`PATCH /api/cases/[caseId]/members/[userId]`), revoke (`DELETE` same route).
  - **Delete case** action (destructive style) with confirmation dialog → `DELETE /api/cases/[caseId]`.

### Permission gating (client-side mirror of server rules)

Derived from the case's `membershipRole`, mirroring `ROLE_PERMISSIONS` in `lisa/lib/types/collaboration.ts` (that matrix is the source of truth — the Dart mapping must be transcribed from it, not assumed). Known anchors: only `owner` can delete (`ROLE_PERMISSIONS.admin.canDeleteCase === false`) and only `owner` may grant the `admin` role. The server remains the enforcement point; UI gating is UX only.

### Backend changes (lisa)

- None to route logic. One additive tweak: ensure `GET /api/mobile/cases/[id]` (and ideally `/list`) returns `membershipRole` and `members` so the app can gate its UI. If already present, no change.

### Flutter code changes

- `CaseService` (`lib/features/cases/services/case_service.dart`): add `updateCase`, `deleteCase`, `getMembers`, `addMember`, `updateMemberRole`, `removeMember`, `searchMembers`. Consolidate the service onto the shared `ApiClient` (`lib/core/network/api_client.dart`), removing its duplicated raw-http header/auth code.
- `CaseModel`: add `clientEmail`, `notes`, `membershipRole`, `members` (new `CaseMember` model: userId, name, email, role, status).
- `CaseListNotifier`: refresh after mutations; on delete of (or lost access to) the selected case, clear `selected_case_id` and auto-select the first remaining case (reuses the existing load-time validation path).
- Router: add `/cases` and `/cases/:id` routes behind the existing auth guard.

### Error handling

- `ApiException` → Cupertino alert; 403 → "You don't have permission to do that."
- Mutations are await-then-refresh; no optimistic UI.

### Testing

- Dart unit tests for each new `CaseService` method (mocked http client, existing test style).
- Provider test: deleting the selected case clears and re-selects.

---

## Feature 2: Improve written message

### Backend (lisa)

- Factor the prompt + `generateText` call out of `app/api/ai/refine/route.ts` into `lib/ai-refine.ts` (prompt text, model via `gatewayModel()`, and the trim/strip-quotes post-processing stay byte-identical).
- **New** `POST /api/mobile/ai/refine`:
  - Auth: standard mobile pattern (`createAuthenticatedPB` from `app/api/mobile/_lib/auth.ts`).
  - Request `{ "text": string }` → 200 `{ "enhancedText": string }`; 400 empty/missing text; 401 unauthenticated; 500 `{ error }`.
- **Changed** `POST /api/ai/refine`: add the standard PB auth check used by sibling AI routes (valid Bearer token required). Update the web composer's `handleImprove` (`components/assistant-chat.tsx`) to send `Authorization: Bearer ${pb.authStore.token}`. Request/response shape unchanged for web (`lastResponse` / `enhancedDescription`).

### Mobile UI

- Sparkles "Improve" button in the composer action row (between the "Plan first" pill and the send button), visible only when the text field is non-empty; disabled while streaming or improving.
- Tap → composer disabled, sparkles replaced by spinner → on success replace field text with result (cursor at end) + light haptic; on failure keep original text + error toast. No undo (web parity).

### Flutter code changes

- New `RefineService` (`lib/features/chat/services/refine_service.dart`) using `ApiClient`; new const `mobileAiApiBaseUrl` in `app_config.dart`.
- `chat_input.dart`: improve button, `_isImproving` state.

### Testing

- Route test: 401 without token; happy path with mocked LLM helper.
- Dart: `RefineService` unit test; widget test for button visibility / spinner / disabled states.

---

## Feature 3: Voice input (live streaming)

### Backend (lisa)

- Factor the ephemeral-token minting out of `app/api/ai/realtime-token/route.ts` into a shared helper (e.g. `lib/voice/mint-realtime-token.ts`) so web and mobile cannot drift.
- **New** `POST /api/mobile/ai/realtime-token`:
  - Auth: `createAuthenticatedPB` + `assertCapabilityEnabled(pb, 'voice_access')`.
  - Response `{ value, expires_at }` (identical to web). 401 unauthenticated; 403 without capability.
- Session parameters remain sourced from `lib/voice/realtime-config.ts`: model `gpt-live-transcribe`, `languages: ['te','en']`, `audio/pcm` @ 24 kHz, `turn_detection: null`, `MAX_RECORDING_SECONDS = 300`, token TTL 600 s.

### Flutter transport

New `RealtimeTranscriptionService` (`lib/features/chat/services/realtime_transcription_service.dart`):
1. Mic tap → mic permission check → fetch fresh ephemeral token (one per recording; TTL 600 s > 300 s cap).
2. Open WebSocket (`web_socket_channel`) to `wss://api.openai.com/v1/realtime?intent=transcription`, token passed as a subprotocol exactly like the web client.
3. Send the session-config message mirroring web's config values.
4. Capture mic audio with `record` in stream mode (PCM16, 24 kHz, mono); base64-encode chunks into `input_audio_buffer.append` messages; compute amplitude per chunk for the waveform.
5. Decode transcription delta/completed events via a **pure top-level function** (same testable pattern as `decodeRunEventStream`) into a state stream: `partialText`, `finalText`, `amplitude`, `duration`.

### Mobile UI

- Mic button in the composer action row (always visible).
- Recording state replaces the text field with a **recording bar**: amplitude waveform, elapsed timer, cancel (✕), done (✓) — mirroring web's `VoiceRecordingBar`.
- Done → append final transcript to existing field text; **never auto-sends**. Cancel → discard, close socket. Auto-stop at 300 s, transcript preserved.
- Send / attach / improve are disabled while recording.

### Permissions & gating

- iOS: `NSMicrophoneUsageDescription` in `Info.plist`. Android: `RECORD_AUDIO` in the manifest. Runtime prompt via `record`; denial → alert linking to Settings.
- No capability-lookup endpoint: a 403 from the token route surfaces as "Voice input isn't enabled for your account."

### Error handling

- WS drop mid-recording: stop cleanly, keep finalized text, toast.
- Token fetch failure: alert, recording never starts.

### New dependencies (pubspec)

- `record` (mic streaming + permission handling)
- `web_socket_channel`

### Testing

- Pure-Dart tests: realtime event decoder; session-config message builder asserted against the web config values.
- Route test for `/api/mobile/ai/realtime-token`: 401 / 403 without `voice_access` / happy path (mocked mint helper).

---

## Out of scope

- Case archiving (no such concept exists; `status` covers it).
- Offline case editing, optimistic UI, undo for Improve.
- On-device speech recognition fallback.
- Workflows UI (currently commented out in `chat_screen.dart`).

## Rollout note

Backend routes (lisa) must deploy before or with the mobile release — the app hard-depends on `/api/mobile/ai/refine` and `/api/mobile/ai/realtime-token`. The web `/api/ai/refine` auth change and the composer bearer-header change ship in the same lisa deploy (app + worker deploy together per repo convention; this change is app-only).
