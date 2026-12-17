# Mobile: Case-Search Toggle + Plan-First Relocation — Design

> **SUPERSEDED (2026-09-02):** the preference is now **per-chat** (`chats.case_search_enabled`,
> default OFF) instead of per-user (`users.case_search_disabled`, default ON). See
> docs/MOBILE.md "Case-search toggle (per-chat preference)" for the current semantics.

**Date:** 2026-08-15
**Repo:** `councilgpt/mobile` only (the backend/web side shipped in lisa commit `9b20644` on `predev`)
**Status:** Approved

## Goal

Mirror lisa commit `9b20644` in the mobile app: add the per-user **Case search** toggle to the chat composer, and move **Plan first** out of the composer toolbar into the "+" (Add to Chat) sheet, with a dismissible sticky chip.

## Reference behavior (web, from the commit)

- **Case search**: pill in the composer toolbar (Scale icon, "Case search"), default ON. Preference stored on the PocketBase `users` auth record as `case_search_disabled` (bool; absent/false = ON). Toggle is optimistic: flip UI, `users.update(userId, { case_search_disabled: !next })`, sync the cached auth record on success, revert + error toast on failure. No send-body change — the agent worker re-reads the record at every run start.
- **Plan first**: moved to the "+" action menu as a stay-open checkbox item; a dismissible "Plan first" chip appears above the input while the sticky state is on.
- Mobile guidance (docs/MOBILE.md): read `case_search_disabled` from the cached auth record; write via `pb.collection('users').update(...)` — direct PocketBase, no REST endpoint.

## Mobile changes

### 1. Plan first → "+" sheet + sticky chip

- `AttachmentActionSheet` gains `planFirstEnabled: bool` and `onTogglePlanFirst: VoidCallback?`. When the callback is non-null, render a toggle row below "Start Workflow": `CupertinoIcons.list_bullet`, "Plan first", trailing `CupertinoIcons.checkmark` when enabled. Tapping toggles and does NOT close the sheet; the row's checkmark updates immediately (sheet keeps a local mirror of the flag, seeded from the param).
- `chat_input.dart`: remove the Plan-first pill from the action row; pass the two new params through `AttachmentActionSheet.show`. When `widget.planFirstEnabled` is true, render a chip row above the text field (inside the input container): small pill with `list_bullet` icon + "Plan first" + an ✕ that calls `onTogglePlanFirst`.
- No provider changes: `ActiveChatNotifier.togglePlanFirst()` / `planFirstEnabled` and the ChatScreen wiring already exist and are reused as-is.

### 2. Case search toggle

- New `lib/features/chat/services/user_prefs_service.dart`: thin, injectable wrapper over the PocketBase client — `bool readCaseSearchDisabled()` (from the cached auth record's data) and `Future<void> setCaseSearchDisabled(bool disabled)` (does the `users.update`, then re-saves the returned record into the auth store so remounts read the new value).
- New `caseSearchProvider` (`Notifier<bool>`, true = search ON): initializes from `!readCaseSearchDisabled()`; `toggle()` flips state optimistically, awaits the service write, reverts state and rethrows/flags on failure so the widget can toast "Could not save the Case search preference".
- UI: in the composer action row, where the Plan-first pill was, a "Case search" pill — `Icons.balance` icon (Material, already imported in chat_input), label "Case search", filled styling when ON / outline when OFF (same visual treatment the Plan-first pill had). ChatScreen watches the provider and passes `caseSearchEnabled` + `onToggleCaseSearch` into `ChatInput` (mirroring the plan-first wiring).
- Failure toast text: `Could not save the Case search preference — try again.` (web parity).

### Error handling

- The toggle never blocks composing; PB write failures revert the pill and toast.
- If there is no cached auth record (shouldn't happen while chatting), the toggle defaults to ON and writes are skipped.

### Testing

- Provider unit tests with a fake `UserPrefsService`: init-from-record (disabled=true → OFF), optimistic toggle writes the inverted flag, failed write reverts.
- Widget test: attachment sheet shows the Plan-first row with checkmark reflecting state and toggles without popping; composer chip appears when planFirstEnabled and its ✕ fires the callback; Case-search pill renders and fires its callback.

## Out of scope

- Any lisa/worker change (already in `9b20644`). Note: that commit sits on `predev`; the worker's tool-dropping behavior reaches prod only with the next predev → dev deploy — the mobile toggle still saves the preference correctly meanwhile.
- Persisting plan-first across sessions (unchanged semantics: per-chat sticky, resets as today).

## Rollout

Mobile-only; no ordering constraint beyond the note above.
