# Mobile Case-Search Toggle + Plan-First Relocation Implementation Plan

> **SUPERSEDED (2026-09-02):** the web preference changed from per-user
> (`users.case_search_disabled`, default ON) to **per-chat** (`chats.case_search_enabled`,
> default OFF). Mirror the CURRENT web behavior — read/write `chats.case_search_enabled`
> on the chat record — not the `users.case_search_disabled` semantics written below. See
> docs/MOBILE.md "Case-search toggle (per-chat preference)".

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mirror lisa commit `9b20644` in the Flutter app: a Case-search pill in the composer (shared PocketBase `users.case_search_disabled` preference) and Plan-first relocated into the "+" Add-to-Chat sheet with a dismissible sticky chip.

**Architecture:** A thin `UserPrefsService` wraps the PocketBase auth record read/write; a `caseSearchProvider` Notifier does the optimistic toggle with revert. UI-wise, the composer's Plan-first pill is replaced by a Case-search pill, the "+" sheet gains a stay-open Plan-first toggle row, and a chip above the text field shows the sticky Plan-first state. No backend or send-body changes.

**Tech Stack:** Flutter/Riverpod, pocketbase Dart SDK 0.23 (`authStore.record`, `authStore.save`).

**Spec:** `docs/superpowers/specs/2026-08-15-mobile-case-search-plan-first-design.md` (lisa repo).

## Global Constraints

- Single repo: **mobile** = `/Users/hemanthkumar/Documents/GitHub/councilgpt/mobile`. Create branch `feat/case-search-plan-first` from `main` before Task 1. No lisa changes.
- Gates: `flutter analyze` + `flutter test`. No new dependencies.
- The preference field is exactly `case_search_disabled` on the `users` collection; **absent/false = case search ON** (default ON). The stored value is the INVERSE of the toggle.
- After a successful `users.update`, the cached auth record must be re-saved into the auth store (`authStore.save(token, updated)`) so remounts read the new value.
- Failure toast text exactly: `Could not save the Case search preference — try again.`
- The "+"-sheet Plan-first row must NOT close the sheet when tapped, and its checkmark must update immediately.
- The composer chip appears only while `planFirstEnabled` is true; its ✕ turns Plan-first off. The old toolbar pill is fully removed.
- Existing plan-first provider semantics (`ActiveChatNotifier.togglePlanFirst`, per-chat sticky) are unchanged.
- Commit after every task with a blank line then `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.

## File Structure

| File | Responsibility |
|---|---|
| `lib/features/chat/services/user_prefs_service.dart` (create) | Read/write `case_search_disabled` on the PB auth record |
| `lib/features/chat/providers/case_search_provider.dart` (create) | Optimistic toggle state (true = search ON) |
| `lib/features/chat/widgets/attachment_action_sheet.dart` (modify) | Plan-first stay-open toggle row |
| `lib/features/chat/widgets/chat_input.dart` (modify) | Remove pill; add chip + Case-search pill; pass sheet params |
| `lib/features/chat/screens/chat_screen.dart` (modify) | Wire caseSearchProvider into ChatInput |
| tests under `test/features/chat/` | provider, sheet, composer tests |

---

### Task 1: UserPrefsService + caseSearchProvider

**Files:**
- Create: `lib/features/chat/services/user_prefs_service.dart`
- Create: `lib/features/chat/providers/case_search_provider.dart`
- Test: `test/features/chat/providers/case_search_provider_test.dart`

**Interfaces:**
- Consumes: `PocketBaseService` singleton (`lib/shared/services/pocketbase_service.dart`), pocketbase SDK.
- Produces (Tasks 3 consumes): `UserPrefsService({PocketBase? pocketBase})` with `bool readCaseSearchDisabled()` and `Future<void> setCaseSearchDisabled(bool disabled)`; `userPrefsServiceProvider: Provider<UserPrefsService>`; `caseSearchProvider: NotifierProvider<CaseSearchNotifier, bool>` (state true = search ON) whose notifier exposes `Future<bool> toggle()` — returns false and reverts state when the save fails.
- IMPORTANT: the service must NOT touch `PocketBaseService().client` in its constructor (tests subclass it without an initialized singleton) — resolve the client lazily in a getter.

- [ ] **Step 1: Write the failing test**

Create `test/features/chat/providers/case_search_provider_test.dart`:

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:councilgpt/features/chat/providers/case_search_provider.dart';
import 'package:councilgpt/features/chat/services/user_prefs_service.dart';

class _FakePrefs extends UserPrefsService {
  _FakePrefs({this.initiallyDisabled = false, this.failWrites = false});
  bool initiallyDisabled;
  final bool failWrites;
  bool? lastWritten;

  @override
  bool readCaseSearchDisabled() => initiallyDisabled;

  @override
  Future<void> setCaseSearchDisabled(bool disabled) async {
    if (failWrites) throw Exception('network');
    lastWritten = disabled;
  }
}

ProviderContainer _container(_FakePrefs prefs) {
  final container = ProviderContainer(overrides: [
    userPrefsServiceProvider.overrideWithValue(prefs),
  ]);
  addTearDown(container.dispose);
  return container;
}

void main() {
  test('initializes ON when the record has no disabled flag', () {
    final container = _container(_FakePrefs());
    expect(container.read(caseSearchProvider), isTrue);
  });

  test('initializes OFF when case_search_disabled is true', () {
    final container = _container(_FakePrefs(initiallyDisabled: true));
    expect(container.read(caseSearchProvider), isFalse);
  });

  test('toggle writes the INVERSE of the new state and keeps it', () async {
    final prefs = _FakePrefs();
    final container = _container(prefs);
    final ok = await container.read(caseSearchProvider.notifier).toggle();
    expect(ok, isTrue);
    expect(container.read(caseSearchProvider), isFalse); // was ON -> now OFF
    expect(prefs.lastWritten, isTrue); // OFF is stored as disabled=true
  });

  test('a failed write reverts the optimistic flip and returns false', () async {
    final container = _container(_FakePrefs(failWrites: true));
    final ok = await container.read(caseSearchProvider.notifier).toggle();
    expect(ok, isFalse);
    expect(container.read(caseSearchProvider), isTrue); // reverted to ON
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run (mobile repo root, after `git checkout main && git checkout -b feat/case-search-plan-first`):
`flutter test test/features/chat/providers/case_search_provider_test.dart`
Expected: FAIL — files missing.

- [ ] **Step 3: Implement**

Create `lib/features/chat/services/user_prefs_service.dart`:

```dart
import 'package:pocketbase/pocketbase.dart';
import '../../../shared/services/pocketbase_service.dart';

/// Reads/writes per-user preferences stored on the PocketBase `users` auth
/// record. The web app writes the same fields, so preferences stay in sync
/// across devices without a dedicated REST endpoint (see docs/MOBILE.md).
class UserPrefsService {
  final PocketBase? _pocketBaseOverride;

  UserPrefsService({PocketBase? pocketBase}) : _pocketBaseOverride = pocketBase;

  // Lazy so test fakes can subclass without an initialized singleton.
  PocketBase get _pb => _pocketBaseOverride ?? PocketBaseService().client;

  /// users.case_search_disabled — absent/false means case search is ON.
  bool readCaseSearchDisabled() {
    final record = _pb.authStore.record;
    if (record == null) return false;
    return record.data['case_search_disabled'] == true;
  }

  /// Persist the flag and keep the cached auth record in sync so a remount
  /// reads the new value.
  Future<void> setCaseSearchDisabled(bool disabled) async {
    final record = _pb.authStore.record;
    if (record == null) return;
    final updated = await _pb.collection('users').update(record.id, body: {
      'case_search_disabled': disabled,
    });
    _pb.authStore.save(_pb.authStore.token, updated);
  }
}
```

Create `lib/features/chat/providers/case_search_provider.dart`:

```dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/user_prefs_service.dart';

final userPrefsServiceProvider =
    Provider<UserPrefsService>((ref) => UserPrefsService());

/// Whether the agent may search real case law for this user (default ON).
/// Mirrors the web toggle; stored inverted as users.case_search_disabled.
class CaseSearchNotifier extends Notifier<bool> {
  late final UserPrefsService _prefs;

  @override
  bool build() {
    _prefs = ref.watch(userPrefsServiceProvider);
    return !_prefs.readCaseSearchDisabled();
  }

  /// Optimistic flip; returns false (and reverts) when the save fails.
  Future<bool> toggle() async {
    final next = !state;
    state = next;
    try {
      await _prefs.setCaseSearchDisabled(!next);
      return true;
    } catch (_) {
      state = !next;
      return false;
    }
  }
}

final caseSearchProvider =
    NotifierProvider<CaseSearchNotifier, bool>(CaseSearchNotifier.new);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/features/chat/providers/case_search_provider_test.dart && flutter analyze`
Expected: 4 tests PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/features/chat/services/user_prefs_service.dart lib/features/chat/providers/case_search_provider.dart test/features/chat/providers/case_search_provider_test.dart
git commit -m "feat(chat): case-search preference service and provider"
```

---

### Task 2: Plan-first row in the Add-to-Chat sheet

**Files:**
- Modify: `lib/features/chat/widgets/attachment_action_sheet.dart`
- Test: `test/features/chat/widgets/attachment_action_sheet_test.dart`

**Interfaces:**
- Produces (Task 3 consumes): `AttachmentActionSheet` and its `show(...)` gain `bool planFirstEnabled` (default false) and `VoidCallback? onTogglePlanFirst`; when the callback is non-null a "Plan first" toggle row renders below "Start Workflow"; tapping it calls the callback, flips the row's checkmark in place, and does NOT pop the sheet.

- [ ] **Step 1: Write the failing widget test**

Create `test/features/chat/widgets/attachment_action_sheet_test.dart`:

```dart
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt/features/chat/widgets/attachment_action_sheet.dart';

void main() {
  testWidgets('plan-first row toggles in place without closing', (tester) async {
    var toggles = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: AttachmentActionSheet(
          onCamera: () {},
          onPhotos: () {},
          onFile: () {},
          planFirstEnabled: false,
          onTogglePlanFirst: () => toggles++,
        ),
      ),
    ));

    expect(find.text('Plan first'), findsOneWidget);
    expect(find.byIcon(CupertinoIcons.checkmark), findsNothing);

    await tester.tap(find.text('Plan first'));
    await tester.pumpAndSettle();

    expect(toggles, 1);
    expect(find.byIcon(CupertinoIcons.checkmark), findsOneWidget);
    // Still on screen — the row must not pop the sheet.
    expect(find.text('Plan first'), findsOneWidget);
  });

  testWidgets('row is absent without a toggle callback', (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: AttachmentActionSheet(
          onCamera: () {},
          onPhotos: () {},
          onFile: () {},
        ),
      ),
    ));
    expect(find.text('Plan first'), findsNothing);
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `flutter test test/features/chat/widgets/attachment_action_sheet_test.dart`
Expected: FAIL — no `planFirstEnabled` parameter.

- [ ] **Step 3: Implement**

In `lib/features/chat/widgets/attachment_action_sheet.dart`:

a) Add to `AttachmentActionSheet`'s fields/constructor and to `show(...)`'s parameters + builder pass-through:

```dart
  final bool planFirstEnabled;
  final VoidCallback? onTogglePlanFirst;
```
```dart
    this.planFirstEnabled = false,
    this.onTogglePlanFirst,
```
(and in `show`: `bool planFirstEnabled = false, VoidCallback? onTogglePlanFirst,` forwarded into the `AttachmentActionSheet(...)` builder.)

b) In `build`, after the Workflow option block (after its closing `],`), add:

```dart
                // Plan-first toggle (stays open; checkmark mirrors state)
                if (onTogglePlanFirst != null) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 0),
                    child: Divider(
                      height: 1,
                      color: isDark
                          ? Colors.white.withValues(alpha: 0.08)
                          : Colors.black.withValues(alpha: 0.08),
                    ),
                  ),
                  _PlanFirstRow(
                    initialEnabled: planFirstEnabled,
                    onToggle: onTogglePlanFirst!,
                    theme: theme,
                  ),
                ],
```

c) Add the private row widget at the bottom of the file:

```dart
/// "Plan first" toggle row. Keeps a local mirror of the flag so the checkmark
/// updates immediately, and deliberately does NOT pop the sheet — mirroring
/// the web + menu, which stays open when the item is toggled.
class _PlanFirstRow extends StatefulWidget {
  final bool initialEnabled;
  final VoidCallback onToggle;
  final ThemeData theme;

  const _PlanFirstRow({
    required this.initialEnabled,
    required this.onToggle,
    required this.theme,
  });

  @override
  State<_PlanFirstRow> createState() => _PlanFirstRowState();
}

class _PlanFirstRowState extends State<_PlanFirstRow> {
  late bool _enabled = widget.initialEnabled;

  @override
  Widget build(BuildContext context) {
    return CupertinoButton(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      onPressed: () {
        HapticFeedback.selectionClick();
        setState(() => _enabled = !_enabled);
        widget.onToggle();
      },
      child: Row(
        children: [
          Icon(
            CupertinoIcons.list_bullet,
            size: 22,
            color: widget.theme.colorScheme.onSurface,
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Text(
              'Plan first',
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w400,
                color: widget.theme.colorScheme.onSurface,
              ),
            ),
          ),
          if (_enabled)
            Icon(
              CupertinoIcons.checkmark,
              size: 18,
              color: widget.theme.colorScheme.onSurface,
            ),
        ],
      ),
    );
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/features/chat/widgets/attachment_action_sheet_test.dart && flutter analyze`
Expected: 2 tests PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/features/chat/widgets/attachment_action_sheet.dart test/features/chat/widgets/attachment_action_sheet_test.dart
git commit -m "feat(chat): plan-first toggle row in the add-to-chat sheet"
```

---

### Task 3: Composer rework + screen wiring + final gates

**Files:**
- Modify: `lib/features/chat/widgets/chat_input.dart`
- Modify: `lib/features/chat/screens/chat_screen.dart` (ChatInput construction, ~line 645)
- Test: `test/features/chat/widgets/chat_input_case_search_test.dart`

**Interfaces:**
- Consumes: `caseSearchProvider` (Task 1), sheet params (Task 2), existing `planFirstEnabled`/`onTogglePlanFirst` wiring.
- Produces: `ChatInput` gains `bool caseSearchEnabled` (default true) and `VoidCallback? onToggleCaseSearch`. Composer: Case-search pill where the Plan-first pill was; Plan-first chip above the text field while enabled; sheet receives the plan-first params.

- [ ] **Step 1: Write the failing widget test**

Create `test/features/chat/widgets/chat_input_case_search_test.dart`:

```dart
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt/features/chat/widgets/chat_input.dart';

void main() {
  testWidgets('case-search pill renders and fires; plan pill is gone',
      (tester) async {
    var caseSearchTaps = 0;
    await tester.pumpWidget(CupertinoApp(
      home: CupertinoPageScaffold(
        child: ChatInput(
          onSendMessage: (_, _) {},
          caseSearchEnabled: true,
          onToggleCaseSearch: () => caseSearchTaps++,
          onTogglePlanFirst: () {},
          planFirstEnabled: false,
        ),
      ),
    ));

    expect(find.text('Case search'), findsOneWidget);
    expect(find.text('Plan first'), findsNothing); // pill removed, chip off

    await tester.tap(find.text('Case search'));
    await tester.pump();
    expect(caseSearchTaps, 1);
  });

  testWidgets('plan-first chip shows while enabled and its x turns it off',
      (tester) async {
    var planToggles = 0;
    await tester.pumpWidget(CupertinoApp(
      home: CupertinoPageScaffold(
        child: ChatInput(
          onSendMessage: (_, _) {},
          planFirstEnabled: true,
          onTogglePlanFirst: () => planToggles++,
        ),
      ),
    ));

    expect(find.text('Plan first'), findsOneWidget); // the chip
    await tester.tap(find.byIcon(CupertinoIcons.xmark));
    await tester.pump();
    expect(planToggles, 1);
  });
}
```

(If the bare CupertinoApp harness fails on theme lookups, copy the wrapper from `test/features/chat/widgets/empty_chat_state_test.dart`, as established.)

- [ ] **Step 2: Run test to verify it fails**

Run: `flutter test test/features/chat/widgets/chat_input_case_search_test.dart`
Expected: FAIL — no `caseSearchEnabled` parameter.

- [ ] **Step 3: Rework the composer**

In `lib/features/chat/widgets/chat_input.dart`:

a) Add widget fields + constructor params:

```dart
  final bool caseSearchEnabled;
  final VoidCallback? onToggleCaseSearch;
```
```dart
    this.caseSearchEnabled = true,
    this.onToggleCaseSearch,
```

b) In `_showAttachmentOptions`, pass the plan-first params through:

```dart
    AttachmentActionSheet.show(
      context: context,
      onCamera: _pickFromCamera,
      onPhotos: _pickFromGallery,
      onFile: _pickFiles,
      onVault: _pickFromVault,
      onWorkflow: widget.onWorkflowSelected != null ? _pickWorkflow : null,
      planFirstEnabled: widget.planFirstEnabled,
      onTogglePlanFirst: widget.onTogglePlanFirst,
    );
```

c) REPLACE the entire `// Plan-first toggle` GestureDetector block in the action row (the `if (widget.onTogglePlanFirst != null)` pill, currently ~lines 476-520) with a Case-search pill of identical styling:

```dart
                        // Case-search toggle (shared user preference)
                        if (widget.onToggleCaseSearch != null)
                          GestureDetector(
                            onTap: isDisabled
                                ? null
                                : () {
                                    HapticFeedback.selectionClick();
                                    widget.onToggleCaseSearch!();
                                  },
                            behavior: HitTestBehavior.opaque,
                            child: Container(
                              margin: const EdgeInsets.only(left: 2),
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 11, vertical: 6),
                              decoration: BoxDecoration(
                                color: widget.caseSearchEnabled
                                    ? LisaPalette.of(context).textPrimary
                                    : Colors.transparent,
                                borderRadius:
                                    BorderRadius.circular(LisaRadii.pill),
                                border: Border.all(
                                  color: widget.caseSearchEnabled
                                      ? LisaPalette.of(context).textPrimary
                                      : LisaPalette.of(context).borderSoft,
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.balance,
                                      size: 13,
                                      color: widget.caseSearchEnabled
                                          ? LisaPalette.of(context).bg
                                          : LisaPalette.of(context).textMuted),
                                  const SizedBox(width: 5),
                                  Text('Case search',
                                      style: TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w500,
                                        color: widget.caseSearchEnabled
                                            ? LisaPalette.of(context).bg
                                            : LisaPalette.of(context).textMuted,
                                      )),
                                ],
                              ),
                            ),
                          ),
```

d) Add the sticky Plan-first chip inside the input container's `Column`, as the FIRST child (directly before the `CupertinoTextField`, inside the non-recording branch):

```dart
                        // Sticky plan-first chip (state lives in the + sheet now)
                        if (widget.planFirstEnabled &&
                            widget.onTogglePlanFirst != null)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: LisaPalette.of(context).textPrimary,
                                  borderRadius:
                                      BorderRadius.circular(LisaRadii.pill),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(CupertinoIcons.list_bullet,
                                        size: 12,
                                        color: LisaPalette.of(context).bg),
                                    const SizedBox(width: 5),
                                    Text('Plan first',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w500,
                                          color: LisaPalette.of(context).bg,
                                        )),
                                    const SizedBox(width: 6),
                                    GestureDetector(
                                      onTap: () {
                                        HapticFeedback.selectionClick();
                                        widget.onTogglePlanFirst!();
                                      },
                                      child: Icon(CupertinoIcons.xmark,
                                          size: 11,
                                          color: LisaPalette.of(context).bg),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
```

- [ ] **Step 4: Wire the screen**

In `lib/features/chat/screens/chat_screen.dart`:

a) Add the import:

```dart
import '../providers/case_search_provider.dart';
```

b) In the `ChatInput(...)` construction (~line 645), after the `onTogglePlanFirst:` argument, add:

```dart
              caseSearchEnabled: ref.watch(caseSearchProvider),
              onToggleCaseSearch: () async {
                final ok =
                    await ref.read(caseSearchProvider.notifier).toggle();
                if (!ok && context.mounted) {
                  ToastOverlay.show(context,
                      message:
                          'Could not save the Case search preference — try again.',
                      isError: true);
                }
              },
```

(`ToastOverlay` is already imported in chat_screen.dart; verify and add the import if not.)

- [ ] **Step 5: Verify (full final gates — this is the last task)**

Run: `flutter analyze && flutter test`
Expected: analyzer clean; the FULL suite green (new tests + all pre-existing, including Task 12's improve test which shares chat_input).

- [ ] **Step 6: Commit**

```bash
git add lib/features/chat/widgets/chat_input.dart lib/features/chat/screens/chat_screen.dart test/features/chat/widgets/chat_input_case_search_test.dart
git commit -m "feat(chat): case-search pill in composer; plan-first moves to the + sheet"
```
