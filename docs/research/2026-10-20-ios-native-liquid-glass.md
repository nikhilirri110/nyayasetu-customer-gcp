# Native iOS (Liquid Glass) UI for CouncilGPT OS mobile

Research and audit, 2026-10-19/20. Read-only: no project files were changed. Scope: `os-mobile/` (Flutter app `councilgpt_os`).

## 0. Summary

- Flutter draws every pixel itself, so nothing it draws gets Liquid Glass. That includes `CupertinoActionSheet`, `CupertinoAlertDialog`, `CupertinoNavigationBar` and the new `CupertinoMenuAnchor`. Glass only appears on UI that UIKit presents. That means a menu, action sheet, alert or date picker the app hands to UIKit through a method channel. It also covers what plugins already present (share sheet, file, photo and document pickers, Face ID, permission prompts, keyboard).
- Flutter's official answer is still pending and will not be native. Issue flutter/flutter#170310 is open at P3. The team said in June 2025 it would not build iOS 26 design into Cupertino. Work moved into the new `cupertino_ui` package, where two open PRs (flutter/packages #13162 and #13163, opened 2026-10-08) add a shader-drawn imitation that "does not compile yet". There is no release date.
- The native-wrapper packages all rely on platform views. Each has known problems with overlays, push/pop transitions, scrolling and tests. `cupertino_native` is a proof of concept and has had no release since 2025-09. `adaptive_platform_ui` 1.0.2 is the most mature, and its own issue #172 lists the platform-view symptoms. `pull_down_button` and `flutter_platform_widgets` are discontinued.
- **Recommendation:** a small in-house adaptive layer in `lib/core/ui/adaptive/`, built on one method channel in `AppDelegate.swift` (the app already has three). It presents real UIKit modals: menu, action sheet, alert and date/time picker. On Android it falls back to the existing Material code. It uses at most one tiny platform view: the matter screen's More button, so it opens on touch-down like a real pull-down. Bars, the tab bar, segmented tabs, sheets with forms, and toasts stay Flutter, restyled to the iOS 26 shapes. The app takes no third-party UI package.
- **Effort:** about 6 to 9 engineer-days for the layer plus migrating the high-traffic call sites. Another 3 to 5 days covers the Flutter restyle of the bars, sheets and toasts.

## 1. Facts about this app that shape the choice

| Fact | Where | Why it matters |
|---|---|---|
| Flutter 3.47.4 stable (2026-09-10), Dart `^3.13.3` | `flutter --version`, `pubspec.yaml` | Current SDK. `cupertino_ui`/`material_ui` 1.x are usable. In-SDK `material.dart`/`cupertino.dart` are slated for formal deprecation in the November stable. |
| iOS deployment target 16.0, `TARGETED_DEVICE_FAMILY = "1,2"` (iPhone and iPad) | `ios/Runner.xcodeproj/project.pbxproj:436,448` | Every action sheet, menu and share sheet must carry a source rect, or it crashes or mis-anchors on iPad. Glass needs iOS 26 at runtime. On 16 to 25 the same native code shows the classic UIKit look, which is still native. |
| Xcode 26.6 on this Mac | `xcodebuild -version` | The app is already built with the iOS 26 SDK, so natively presented UIKit gets glass today. Apple ignores `UIDesignRequiresCompatibility` once you build with the iOS 27 SDK. |
| UIScene and the implicit engine are already in use; three method channels live in `AppDelegate.swift` (`com.councilgpt.os/file_protection`, `.../background_task`, VoiceAudio) | `ios/Runner/AppDelegate.swift:15-25` | A `com.councilgpt.os/native_ui` channel fits the existing pattern. Find the presenter through the window scene, not the deprecated `UIApplication.keyWindow`. |
| No Cupertino widgets at all; Material 3 everywhere with `Theme.of(context).platform` tweaks in 17 places | grep | No Cupertino code to migrate. Adaptivity is hand-rolled per widget. |
| No `splashFactory` in the theme | `lib/app/theme/theme.dart` | Every `InkWell` (78 sites) shows an Android ripple on iOS. This is the single biggest "not native" tell, and it costs one line to fix. |
| 71 widget test files; 7 reference `BottomSheet`/`AlertDialog`/pickers by type. Only `shell_test.dart:396,402` uses `TargetPlatformVariant` | `test/` | Tests run on the Android-ish default. A layer that keys on `Theme.of(context).platform` (not `dart:io Platform`) keeps every current test on the Flutter fallback unchanged. |

## 2. Web research (all seen 2026-10-19 unless dated)

### 2.1 What iOS 26 gives automatically, and what it does not

- Apple, "Adopting Liquid Glass" (https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass) says standard components such as "bars, sheets, popovers, and controls automatically adopt this material". It also says "Modal views like sheets and action sheets adopt Liquid Glass" and menus "adopt Liquid Glass", once the app is built with the latest Xcode. An iOS 26 action sheet "originates from the element that initiates the action", and Apple says to set the source view or item. With a source rect, an action sheet on iPhone looks like a menu popping out of the tapped button.
- **Free today in this app** because plugins present these natively: keyboard, share sheet (`share_plus`, `UIActivityViewController`), document picker (`file_picker`), photo picker and camera (`image_picker`), document scanner (`cunning_document_scanner`, VisionKit), Face ID prompt (`local_auth`), permission prompts and notification prompts. *Inferred from Apple's statement; not checked one by one on a device.*
- **Opt-in and cheap:** the native iOS text edit menu (Copy, Paste, Look Up) through Flutter's `SystemContextMenu` (iOS 16+), wired via a text field's `contextMenuBuilder`. Flutter's default selection toolbar is engine-drawn. Source: https://api.flutter.dev/flutter/widgets/SystemContextMenu-class.html.
- **Never free:** anything Flutter draws. That covers the app's `AppBar`s, `AppTabBar`, `AppSheet` bottom sheets, `AlertDialog`s, `SnackBar` toasts, `SegmentedTabs`, `Switch.adaptive` (draws `CupertinoSwitch`, the pre-26 shape) and Material date pickers.

Apple APIs worth knowing (iOS 26.0):

- `UIButton.Configuration.glass()` and `.prominentGlass()`, `UIGlassEffect`, `UIGlassContainerEffect`
- `UITabBarController.tabBarMinimizeBehavior`, `UIScrollEdgeElementContainerInteraction`

`UIDesignRequiresCompatibility` (https://developer.apple.com/documentation/bundleresources/information-property-list/uidesignrequirescompatibility) "is ignored when you build for iOS 27 or later". Since 2026-04-28, App Store uploads need the Xcode 26 / iOS 26 SDK (https://developer.apple.com/news/upcoming-requirements/).

### 2.2 Flutter's stance and roadmap

- **flutter/flutter#170310** "Support for iOS 26 Liquid Glass Design in Cupertino Widgets" (https://github.com/flutter/flutter/issues/170310): open, P3, label `p: cupertino_ui`, last activity 2026-10-17.
  - Team, 2025-06-10: "we are not developing the new Apple'26 UI design features in the Cupertino library right now", and no contributions accepted.
  - Team, 2025-07-29: Material and Cupertino "are being decoupled into standalone packages"; iOS 26 work will happen there.
- **Decoupling (flutter/flutter#101479):**
  - 3.44 (2026-05-20) froze the in-framework libraries and added `CupertinoMenuAnchor`, which is Flutter-drawn.
  - 3.47 (2026-08-12) shipped `cupertino_ui` and `material_ui` 1.0. Migration: `dart fix --apply --code=migrate_design_widgets`. Sources: https://flutter.dev/blog/whats-new-in-flutter-3-44 and https://flutter.dev/blog/whats-new-in-flutter-3-47.
  - `cupertino_ui` 1.1.3 (flutter.dev publisher, 2026-10-14, https://pub.dev/packages/cupertino_ui) has no Liquid Glass yet.
- **In progress:** flutter/packages PRs #13162 and #13163 (open, 2026-10-08) target a `liquid_glass` branch of `cupertino_ui`. They vendor the `liquid_glass_renderer` shader engine and were written by the `liquid_glass_widgets` author. Official Flutter glass will be a **shader imitation**, not UIKit. Timing is unverified.
- **Platform views on iOS** (https://docs.flutter.dev/platform-integration/ios/platform-views, updated 2026-08-13): hybrid composition only. `ShaderMask` and `ColorFiltered` are not supported over them, and `BackdropFilter` has limits. Open engine issues:
  - flutter/flutter#66333: compositing when Flutter content overlaps a UiKitView, open since 2020.
  - flutter/flutter#190815: jank whenever a platform view is on screen, caused by merged UI and platform threads. P2, 2026-08-09.

### 2.3 Package comparison

PV means platform view (`UiKitView` hosting UIKit or SwiftUI). "Tests: fallback" means `flutter test` only ever exercises the non-native path.

| Package | Approach | Version / released | Likes / points | Min iOS | Android | Tests | Known issues | Verdict |
|---|---|---|---|---|---|---|---|---|
| [cupertino_native](https://pub.dev/packages/cupertino_native) (Serverpod) | PV: UISwitch, UISlider, UISegmentedControl, UITabBar, UIButton, popup menu (UIMenu) | 0.1.1 / 2025-09-08 | 345 / 150 | 14 | Flutter fallback on non-Apple platforms | fallback | Self-described "proof of concept"; "combining with scroll views is still under investigation"; #9 overlays covered by native views; #1 tab bar onTap | Do not adopt. Stale. |
| [cupertino_native_better](https://pub.dev/packages/cupertino_native_better) | Fork; PV plus native UIAlertController for action sheet and alert | 1.7.0 / 2026-10-18 | 86 / 160 | 15 (glass 26) | Material | fallback | Glass bleeds through modals unless a route observer is used; #43 glass tappable under dialogs; #65 platform views not in gesture arena; #93 iOS 26.1 regression | Read its Swift for reference; do not depend on it. |
| [adaptive_platform_ui](https://pub.dev/packages/adaptive_platform_ui) | iOS 26+: PV (UIToolbar, UITabBar, UIMenu, UISegmentedControl, UISwitch, UISlider); iOS < 26: Cupertino; Android: Material | 1.0.2 / 2026-10-08 | 427 / 160 | 15 | Material | fallback (gates on `dart:io Platform`, false on test host) | #172: half-covered widgets, popup leftovers over dialogs, native views stuck during push/pop; #165 120 Hz scroll jank; #19 Flutter sheets do not cover glass; native toolbar needs `AdaptiveToolbarHost` above the navigator; search tab "highly experimental" | Most mature wrapper. Too invasive for the shell; also, its menu is a PV per button. |
| [native_glass_navbar](https://pub.dev/packages/native_glass_navbar) | PV: native UITabBar | 1.2.0 / 2026-09-20 | 52 / 150 | not stated (Xcode 27+) | You supply the fallback | fallback | Max 5 tabs (4 plus action button); SF Symbols only | Does not fit the centre Lisa orb. |
| [liquid_glass_widgets](https://pub.dev/packages/liquid_glass_widgets) | Pure Flutter GLSL shaders, about 40 widgets (pull-down menu, sheets, tab bar) | 1.14.0 / 2026-10-20 | 349 / pending | n/a | Same shader; lighter on Skia | Normal; goldens need Impeller | 104k downloads in 30 days; Reduce Transparency only approximated; being upstreamed into `cupertino_ui` | Best imitation. Revisit when it lands in `cupertino_ui`. |
| [liquid_glass_renderer](https://pub.dev/packages/liquid_glass_renderer) | Pure Flutter, Impeller plus Flutter GPU (preview) | 1.0.0-dev.0 / 2026-10-18 | 896 / 140 | n/a | FakeGlass | Normal | "Experimental: not yet battle-tested in production apps"; max 16 shapes per layer; #153 upside-down rendering on Flutter 3.47.1 | Do not ship. |
| liquid_glass_easy, oc_liquid_glass, cupertino_liquid_glass | Pure Flutter shader or BackdropFilter | 5.0.0 / 2026-10-10; 0.3.0 / 2026-06-25; 0.7.2 / 2026-10-11 | 276; 80; 10 | n/a | Same | Normal | `cupertino_liquid_glass` calls itself "a visual approximation" | Not needed. |
| liquid_glass_native, real_liquid_glass, fresnel | PV hosting SwiftUI `glassEffect` / UIGlassEffect | 0.3.1; 0.3.0; 0.1.0 (2026) | 2; 10; 4 | 14+ | Shader / Material | undocumented | fresnel: a `BackdropFilter` in the same scene makes the native view "stop rendering entirely - no error, no log" | Too young. Warns against mixing Flutter blur with native glass. |
| [pull_down_button](https://github.com/notDmDrl/pull_down_button) | Flutter imitation of the iOS 14 to 18 pull-down | 0.10.2 / 2024-09-30 | 480 / 150 | n/a | Same | Normal | **Discontinued, archived**; points to `CupertinoMenuAnchor` (also Flutter-drawn) | Do not adopt. |
| [super_context_menu](https://pub.dev/packages/super_context_menu) | Native UIContextMenuInteraction (Rust) | 0.9.1 / 2025-06-11 | 288 / 140 | not stated | Flutter-drawn | undocumented | #564 (2026-01-13): on iOS 26 the blur is missing (translucent black); 172 open issues | Not now. |
| [native_context_menu](https://pub.dev/packages/native_context_menu) | Desktop only | 0.2.2+5 / 2022-08-14 | 107 / 120 | **no iOS** | none | n/a | n/a | Not usable. |
| [flutter_platform_widgets](https://pub.dev/packages/flutter_platform_widgets) | Flutter-drawn switcher | 10.0.1 / 2026-01-14 | 1312 / 135 | n/a | Material | Normal | **Discontinued** because of the decoupling | Do not adopt. |
| adaptive_dialog, adaptive_action_sheet | Flutter-drawn | 2.8.3 / 2026-09-18; 2.0.4 / 2025-02-21 | 1082; 135 | n/a | Material | Normal | No glass | Adds nothing over in-house code. |
| native_ios_dialog, uipickers | Native UIAlertController / UIDatePicker | 0.2.1 / 2023-12; 0.0.9 / 2022-08 | 19; 16 | not stated | none / Material | channel mock | Stale | Shows the API surface; write our own. |
| [share_plus](https://pub.dev/packages/share_plus) (already used) | Native UIActivityViewController | 13.3.1 / 2026-10-01 | 4031 / 150 | 13 | ACTION_SEND | channel mock | **iPad needs `sharePositionOrigin`**; without it the popover anchors at screen centre (older versions crashed) | Keep; pass the origin. |

### 2.4 Native UIKit without a package (the recommended route)

Flutter sends the trigger's global rect over a `MethodChannel`. Flutter logical pixels equal iOS points. Swift presents from the Flutter view controller, found through the scene's key window, and returns the choice in the channel result.

- **Pull-down menu (UIMenu).** `UIButton` with `menu = UIMenu(children: [UIAction(title:image:attributes:[.destructive]), ...])` and `showsMenuAsPrimaryAction = true` (iOS 14+).
  - The system opens it on touch-down, so a real UIButton must be under the finger. That means a small `UiKitView`, or a native button kept in sync above the FlutterView.
  - `UIContextMenuInteraction` has no public "present now".
  - `UIEditMenuInteraction.presentEditMenu(with:)` is programmatic but gives the horizontal edit-menu look, not a pull-down.
  - Whether `UIControl.performPrimaryAction()` opens a primary-action menu from code is **unverified**. Spike it first (section 4.3): if it works, a menu can open from any Flutter tap without a platform view.
  - Selected state: `UIAction.state = .on` shows the checkmark. `UIMenu(options: .displayInline)` gives grouped sections. `UIImage(systemName:)` gives SF Symbols.
- **Action sheet.** `UIAlertController(preferredStyle: .actionSheet)` with `.default`, `.destructive` and `.cancel` actions. Always set `popoverPresentationController.sourceView = flutterVC.view` and `sourceRect`: required on iPad, and on iOS 26 iPhone it makes the sheet grow out of the tapped button.
- **Alert / confirm.** `UIAlertController(preferredStyle: .alert)`, a `.destructive` style for delete, `preferredAction` for the bold default. `addTextField` covers simple one-line prompts. To keep Delete disabled until the typed name matches, observe `.editingChanged` and toggle `action.isEnabled`.
- **Date and time picker.** `UIDatePicker` (`.date`, `.time`, `.dateAndTime`; `preferredDatePickerStyle = .inline`) in a small `UIViewController` whose `sheetPresentationController` has `detents = [.medium()]` (iOS 15+), `prefersGrabberVisible = true`, plus Done and Cancel. On iPad use a popover at the rect. Return an ISO date. For date-only values, return y/m/d so the app's `CalendarDay` rule holds.
- **Share.** `share_plus` already presents natively. Pass `sharePositionOrigin`.

## 3. Audit of the app

Frequency key:

| Key | Meaning |
|---|---|
| A | Every session (shell, Today, matter screen) |
| B | Several times a week (documents, deadlines, approvals, filters) |
| C | Occasional (settings, admin, library, setup) |

Paths are relative to `os-mobile/`.

### 3.1 Global (A)

| # | What | Where | Today | Recommendation (iOS) | Android |
|---|---|---|---|---|---|
| G1 | Ripple on every tap | `lib/app/theme/theme.dart:35` (no `splashFactory`); 78 `InkWell`/`InkResponse` | Material ink splash on iOS | `splashFactory: NoSplash.splashFactory` and a soft `highlightColor` when `platform == iOS`. One line, biggest win. | Keep ripple. |
| G2 | Tab bar | `lib/app/tab_bar.dart:59` (`AppTabBar`), blur at `:108`; used in `lib/app/shell.dart:90` | Custom Flutter bar: full-width `BackdropFilter`, hairline, centre orb slot | **Keep Flutter, restyle** to the iOS 26 floating capsule: inset about 16 pt from the edges, 28 pt radius, blur plus a 0.5 pt light rim, selected item on a tinted pill, orb kept in the centre. Native UITabBar (native_glass_navbar, adaptive_platform_ui) cannot host the lifted orb, and fights `StatefulShellRoute`. Optional later: minimize on scroll. | Keep M3 bar (already correct). |
| G3 | Tab root top bar | `lib/app/screen_frame.dart:42` (`TabTopBar`) | Serif title plus avatar | Keep; it reads as a large title. Optional: avatar in a small glass circle. | Keep. |
| G4 | Detail nav bars | `lib/app/screen_frame.dart:102` (`DetailScreen`), `lib/features/matters/matter_screen.dart:226`, plus 11 more `AppBar`s (`file_viewer.dart:90`, `settings_common.dart:53`, `new_matter_view.dart:155,184`, `source_viewer.dart:184`, `intake_page.dart:99`, `library_common.dart:28`, `work_product_screen.dart:155`, `issue_detail.dart:239`, `document_detail.dart:111`, `drive_import.dart:195`) | Material `AppBar` with an iOS chevron | **Keep Flutter, restyle** in one `AdaptiveAppBar`: transparent bar with a scroll-edge blur, back and actions as 44 pt glass circles or a grouped capsule (iOS 26 look). Do not use a native UINavigationBar or toolbar; adaptive_platform_ui's fixed toolbar needs a host above the Navigator and has push/pop bugs. | Plain M3 `AppBar`. |
| G5 | Toasts (146 calls) | `lib/ui/toast.dart` (`AppToast.show`, Material `SnackBar`) | Floating inverse snackbar | **Keep Flutter, restyle** on iOS: a short capsule above the tab bar with a light blur and an SF-style icon. Same API, so call sites do not change. iOS has no system toast. | M3 snackbar. |
| G6 | Text selection menu (68 `TextField`s) | none use `contextMenuBuilder` | Flutter-drawn toolbar | Use `SystemContextMenu` on iOS through a shared `contextMenuBuilder` (or an app text-field wrapper), at least for the Lisa composer, search fields and notes. Gives the native glass edit menu. | Default Material toolbar. |
| G7 | Pull to refresh | 12 `RefreshIndicator.adaptive` (e.g. `today_screen.dart:90`, `matters_screen.dart:245`) | Already iOS-style spinner | No change. | Same. |

### 3.2 Menus and action lists (A/B): the main native target

All of these use `AppSheet.actions` (`lib/ui/sheet.dart:65`): a Material modal bottom sheet of rows. On iOS each becomes a native **pull-down menu** (when there is a visible trigger button) or a native **action sheet** anchored to the tapped element (when there is no stable button, or the question is a decision rather than a list).

| # | Freq | Where | Trigger | Recommendation (iOS) | Android |
|---|---|---|---|---|---|
| M1 | A | `lib/features/matter_tabs/matter_actions.dart:149-162` (`MatterActionsButton`, Export, Archive/Restore, Legal hold, Delete) | `IconButton(Icons.more_horiz)` in the matter `AppBar` | **Native UIMenu** with SF Symbols (`square.and.arrow.down`, `archivebox`, `gavel` or `lock.doc`, `trash` destructive), title = matter name. This is the one place worth an `AdaptiveMenuButton` platform view (a small glass UIButton in a non-scrolling bar) so it opens on touch-down. If the 4.3 spike shows `performPrimaryAction` works, use the overlay route instead. | `MenuAnchor` (M3 menu) anchored to the button. |
| M2 | B | `lib/features/documents/documents_tab.dart:131-157` (`_showActions`: Open, Details, New version, Delete); triggered by the row More at `:571` and long-press at `:495` | Button inside a scrolling list | `showAdaptiveMenu(anchor)`: native menu if the spike works, otherwise native action sheet with `sourceRect` = the button (or the press point for long-press). **No platform view per row.** | `MenuAnchor` at the button; long-press opens the same. |
| M3 | B | `lib/features/matter_tabs/court_tab.dart:122-135` (deadline: Confirm date, Mark done) | Row button | As M2. | As M2. |
| M4 | B | `lib/features/inbox/inbox_item_screen.dart:122` (Reject, Quarantine, Mute sender) | Bar button | As M1 (native menu). | `MenuAnchor`. |
| M5 | B | `lib/features/lisa_thread/lisa_thread.dart:270` (single "Copy text"), long-press at `:368,:383` and `message_views.dart:131,212` | Long-press on a bubble | Native menu at the press point (Copy, Share). A true context menu with a preview (`UIContextMenuInteraction`) needs `super_context_menu`, which is broken on iOS 26 (#564). Not worth it. | `MenuAnchor` at the press point. |
| M6 | B | `lib/features/lisa_thread/lisa_thread.dart:183` ("You have a question in progress": Replace / Add after) | Decision, not a list | **Native action sheet** (anchored to the suggestion tapped), with Cancel. | Keep `AppSheet.actions`. |
| M7 | B | `lib/features/new_matter/steps_documents.dart:25` and `lib/features/documents/document_actions.dart:24` (Files, Photos, Take a photo, Scan) | Add button | Native menu (`folder`, `photo.on.rectangle`, `camera`, `doc.viewfinder`). | `MenuAnchor` or keep the sheet. |
| M8 | B | `lib/features/voice/voice_screen.dart:250` (`showModalBottomSheet`: Take a photo / Choose from photos) | Button | Native menu. | `MenuAnchor`. |
| M9 | B | `lib/features/voice/voice_screen.dart:529` (`PopupMenuButton`, language) | Button | Native menu with a checkmark (`UIAction.state = .on`). | Keep `PopupMenuButton` / `MenuAnchor`. |
| M10 | C | `lib/features/admin/people_page.dart:114` (Change role, Reset link, Reset two-step, Deactivate) | Row | As M2. | As M2. |
| M11 | C | `lib/features/library/documents_tab.dart:55,67` and `clauses_tab.dart:47` (filter by kind and so on, check icons) | Filter chip | Native menu with checkmarks. | `MenuAnchor` with checkmarks. |
| M12 | B | `lib/ui/segmented_tabs.dart:207-218` ("More" overflow of matter, approvals and inbox tabs, `AppSheet.show`) | Pinned More segment | Native menu listing the overflow tabs with counts (`subtitle`) and a checkmark on the current tab. | `MenuAnchor`. |

### 3.3 Single-choice pickers (B/C)

| # | Freq | Where | Today | Recommendation (iOS) | Android |
|---|---|---|---|---|---|
| P1 | B | `lib/features/matters/matters_screen.dart:138,148` (Status, Practice filters) | `AppSheet.show` with an `_Options` list | Native menu with checkmarks, anchored to the chip. | `MenuAnchor`. |
| P2 | B | `lib/features/new_matter/form_bits.dart:279` (generic choice field with search) | `AppSheet.show` | Short lists (12 or fewer, no search): native menu. Long or searchable lists: **keep Flutter sheet**, restyled. | Keep sheet. |
| P3 | C | `DropdownButtonFormField` in `settings/brief_page.dart:132` (time zone), `settings/mail_calendar_page.dart:299`, `admin/compliance_page.dart:287`, `approvals/proposal_sheet.dart:272` (owner); `DropdownButton` in `matter_tabs/court_tab.dart:436` | Material dropdowns (very un-iOS) | Replace with a form row that opens a native menu (short lists). Time zone is long: keep a searchable Flutter sheet. | Keep M3 dropdown (or `DropdownMenu`). |
| P4 | C | `lib/features/settings/notifications_page.dart:292` (mute a matter), `lib/features/admin/people_page.dart:127` (role), `lib/features/inbox/inbox_item_screen.dart:154` (category), `lib/features/matter_tabs/issue_detail.dart:148` (assignee), `lib/features/work/work_product_screen.dart:68` (export format) | `AppSheet.show` lists | Role, category, export format: native menu. Matter and assignee lists can be long: keep sheet. | Keep. |

### 3.4 Confirms and alerts (A/B)

| # | Freq | Where | Today | Recommendation (iOS) | Android |
|---|---|---|---|---|---|
| C1 | B | `lib/features/matter_tabs/tab_kit.dart:177` `confirmSheet` (9 calls: `matter_actions.dart:59,79,103`, `plan_tab.dart:115,134`, `closure_tab.dart:127,140`, `review_tab.dart:205`, `listening/stop_sheet.dart:43`) | Flutter bottom sheet with title, body, optional note and optional typed field | **Native alert** (`UIAlertController .alert`) for the plain ones, with destructive styling where `destructive: true`. Keep the Flutter sheet when it carries a `note` block or a long body. Delete matter (typed confirmation) can go native with a text field and `isEnabled` toggling; optional. | M3 `AlertDialog`, or keep the sheet. |
| C2 | B | `AlertDialog` via `showDialog`: `ui/external_link.dart:29` (Open this link?), `documents/document_actions.dart:85` (Delete document), `browser/task_panel.dart:142` (Let Lisa do this?), `browser/browser_list.dart:152`, `library/library_common.dart:65`, `settings/settings_common.dart:289`, `capture/share_inbox.dart:394`, `new_matter/new_matter_view.dart:93` (Discard?), `inbox/inbox_item_screen.dart:137`, `approvals/approval_screen.dart:236` (Already decided, with SelectableText) | Material `AlertDialog` (looks Android on iOS) | **Native alert** via `showAdaptiveConfirm` for all except `approval_screen.dart:236`, which shows a selectable note: keep Flutter, use `AlertDialog.adaptive`-style layout. | M3 `AlertDialog` (unchanged). |
| C3 | C | `lib/features/library/memory_tab.dart:81` (Edit standard, multi-line field) | `AlertDialog` with a `TextField` | Keep Flutter: move into an `AppSheet` with the field. A UIAlert text field is single-line. | Keep. |
| C4 | C | Permission-style asks in `lib/app/push_host.dart:76` and `lib/app/invite_prompt.dart:38` | `AppSheet.show<bool>` with custom bodies | Keep Flutter (they carry explanation copy), restyled sheet. | Keep. |

### 3.5 Date and time pickers (B)

| # | Where | Today | Recommendation (iOS) | Android |
|---|---|---|---|---|
| D1 | `lib/features/today/tasks_section.dart:209` (task due date) | Material `showDatePicker` | **Native UIDatePicker** (inline calendar) in a medium-detent sheet, via `showAdaptiveDate`. | Material `showDatePicker` (unchanged). |
| D2 | `lib/features/calendar/add_date_sheet.dart:72,82`, `lib/features/calendar/calendar_item_sheet.dart:125,135` | Material date then time | Native date or `.dateAndTime` picker in one sheet. | Unchanged. |
| D3 | `lib/features/matter_tabs/court_tab.dart:346` (hearing date), `lib/features/approvals/proposal_sheet.dart:88,94`, `lib/features/new_matter/steps_policy_objective.dart:113` (target date) | Material | Native. These pickers are opened from inside a Flutter bottom sheet; UIKit presents over the Flutter VC, which works. | Unchanged. |
| D4 | `lib/features/settings/brief_page.dart:173` (brief time) | `showTimePicker` | Native `.time` picker (wheels or inline). | Unchanged. |

Return date-only values as y/m/d and build the app's `CalendarDay`, so the date-only rule in `screen-context.md` holds.

### 3.6 Segmented controls, switches, other controls

| # | Freq | Where | Today | Recommendation (iOS) | Android |
|---|---|---|---|---|---|
| S1 | A | `SegmentedTabs` (`lib/ui/segmented_tabs.dart:25`): matter tabs `matter_screen.dart:355` (dense, about 10 tabs with counts, scrolling, More), approvals `approvals_screen.dart:138`, inbox `inbox_screen.dart:125`, library `library_screen.dart:49` | Custom Flutter segmented row | **Keep Flutter, restyle**: capsule track (radius = height/2), white lifted thumb with a soft shadow, animated slide between segments. Do not use UISegmentedControl: it cannot scroll, has no counts or overflow, and as a platform view inside the pinned `SliverPersistentHeader` of a `NestedScrollView` it hits the scroll and overlay bugs. Only More goes native (M12). | Same widget, M3 colours (it already reads as M3). |
| S2 | B | `lib/features/work/work_product_screen.dart:300` (`SegmentedButton`, Table / Document) | Material `SegmentedButton` | Restyled Flutter control (same as S1 thumb) on iOS; it sits in a scroll view, so no platform view. | Keep `SegmentedButton`. |
| S3 | C | `Switch.adaptive` in `settings/settings_common.dart:173`, `SwitchListTile.adaptive` in `work/work_screen.dart:96`, `listening/gaps_panel.dart:273` | `CupertinoSwitch` (pre-26 shape) on iOS | Keep. Optional: a small custom painter for the iOS 26 proportions. A UISwitch per settings row means many platform views in a list: not worth it. | M3 `Switch`. |
| S4 | C | `auth/recovery_codes_screen.dart:78` (`Checkbox`) | Material checkbox | iOS: checkmark row or switch. | Keep. |
| S5 | C | `ExpansionTile` in `memory_tab.dart:303`, `playbooks_tab.dart:169`, `court_tab.dart:517`, `approval_sections.dart:164` | Material | Theme it to drop the ripple and divider shift (G1 covers most of it). | Keep. |
| S6 | B | Search fields: `matters_screen.dart:219`, `documents_tab.dart:342`, `work_screen.dart:81`, `library/*`, `matter_picker.dart:124`, `capture/matter_picker_sheet.dart:139` | Outlined `TextField` with a search icon | Restyle on iOS to the system search look (filled capsule, 36 pt, `magnifyingglass`, clear button, Cancel). Plus G6 for the native edit menu. A native `UISearchBar` would put a platform view in scroll headers: no. | M3 `SearchBar` look or keep. |

### 3.7 Sheets with content, share, other

| # | Freq | Where | Today | Recommendation (iOS) | Android |
|---|---|---|---|---|---|
| H1 | A/B | `AppSheet.show` (40 calls), for example `app/account_sheet.dart:64`, `app/ask_sheet.dart:56`, `listening/stop_sheet.dart:24`, `matters/objective_sheet.dart:44`, `approvals/note_sheet.dart:13`, `approvals/proposal_sheet.dart:35`, `calendar/add_date_sheet.dart:21`, `matter_tabs/matter_actions.dart:260`, `matter_tabs/review_tab.dart:170`; raw `showModalBottomSheet` in `evidence/evidence_sheet.dart:38`, `matters/matter_picker.dart:14`, `capture/matter_picker_sheet.dart:44`, `listening/suggestions_sheet.dart:111` | Material bottom sheet, 16 pt top radius | **Keep Flutter** (these hold forms, Riverpod state and live data), restyled in one place (`AppSheet`): iOS 26 inset sheet (about 8 pt side and bottom inset, 34 to 38 pt radius at medium height, edge-to-edge and more opaque when tall), system grabber, background scale of the page behind. Hosting Flutter content in a native `UISheetPresentationController` would need a second FlutterViewController or engine. Not worth it. | Keep M3 sheet. |
| H2 | B | Share: `lib/ui/file_viewer.dart:40` (`shareFileWithOs`), used by `work/work_export.dart:66` (`downloadAndShare`: exports, matter export, activity) | `share_plus`, native already | Keep. **Fix:** pass `sharePositionOrigin` (the tapped button's rect). The app targets iPad and currently passes none. | Same. |
| H3 | A | `lib/app/lisa_orb.dart:51,58` (long-press opens Ask) | Custom gesture | Keep (brand gesture). Add haptics if not present. | Keep. |

## 4. Recommended approach

### 4.1 Shape: `lib/core/ui/adaptive/`

Two halves: a platform check, and one native channel.

- `adaptive_platform.dart`:
  - `bool useNativeIOS(BuildContext c)` returns `Theme.of(c).platform == TargetPlatform.iOS && NativeUi.available`.
  - `NativeUi.available` is true only on a real iOS runtime. Default it to false under `flutter test`, and inject it through a Riverpod provider or a static that tests can flip.
  - Key on `Theme.of(context).platform`, not `dart:io Platform`. Existing tests stay on the Material path, and an iOS-variant test can exercise the Flutter fallback deliberately.
- `native_ui_channel.dart`: one `MethodChannel('com.councilgpt.os/native_ui')` with:
  - `menu`, `actionSheet`, `alert`, `datePicker`
  - later perhaps `textPrompt`
  - a payload of `{rect, title, message, items: [{id, title, sfSymbol, destructive, checked, subtitle}], cancelLabel}`. It returns the picked id, or null on dismiss.
- **Public Dart API.** Each falls back to today's Flutter code, so call-site behaviour and copy stay identical:
  - `Future<String?> showAdaptiveMenu(BuildContext anchorContext, {required List<AdaptiveAction> actions, String? title, Offset? at})`. iOS: native menu, or an anchored action sheet if `performPrimaryAction` fails the spike. Android: M3 `MenuAnchor`/`showMenu` at the anchor. The fallback is `AppSheet.actions`.
  - `Future<String?> showAdaptiveActionSheet(...)`. iOS: `UIAlertController .actionSheet` with `sourceRect`. Android: `AppSheet.actions`.
  - `Future<bool> showAdaptiveConfirm(context, {title, body, confirmLabel, destructive, cancelLabel})`. iOS: `UIAlertController .alert`. Android: M3 `AlertDialog`.
  - `Future<DateTime?> showAdaptiveDate(...)`, `showAdaptiveTime(...)`, `showAdaptiveDateTime(...)`. iOS: `UIDatePicker` in a medium-detent sheet, or a popover on iPad. Android: Material pickers.
  - `AdaptiveMenuButton` widget: on iOS 26 runtime only, a 44 pt `UiKitView` hosting a `UIButton(configuration: .glass())` with `menu` and `showsMenuAsPrimaryAction`. Elsewhere, an `IconButton` that calls `showAdaptiveMenu`. Use it only in fixed bars (M1, M4), never in lists.
  - `AdaptiveAppBar`, `AdaptiveSegmentedTabs` style, `AppTabBar` iOS style, `AppSheet` iOS style, `AppToast` iOS style: Flutter-drawn restyles in the existing widgets. Do not fork them; `screen-context.md` forbids forking.
  - `AdaptiveAction(id, label, {IconData materialIcon, String sfSymbol, bool destructive, bool checked})` extends today's `SheetAction` with an SF Symbol name. `SheetAction` can gain an optional `sfSymbol` so `AppSheet.actions` callers migrate by swapping the function name.
- **Swift.** One `NativeUi.swift` registered in `didInitializeImplicitFlutterEngine` (`AppDelegate.swift:15`). It:
  - finds the presenting VC through `UIWindowScene.keyWindow?.rootViewController` and walks `presentedViewController`
  - always sets `popoverPresentationController.sourceView` and `sourceRect`
  - maps the rect from the FlutterView's coordinate space
  - completes the `FlutterResult` exactly once, including on dismiss (`UIAdaptivePresentationControllerDelegate`, the alert's cancel action, menu dismissal)
- **Theme one-liners now:** `splashFactory: NoSplash.splashFactory` on iOS (G1), `sharePositionOrigin` (H2).

### 4.2 Migration order (by what a lawyer sees most)

1. G1 ripple off on iOS; H2 share origin. Under 1 hour.
2. Channel plus `showAdaptiveMenu` and `showAdaptiveActionSheet`. Migrate M1 (matter More), M2 (document row), M12 (tab overflow), M3, M4, M5, M7.
3. `showAdaptiveConfirm`. Migrate C2 (all `AlertDialog`s) and the plain `confirmSheet` calls (C1).
4. `showAdaptiveDate/Time`. Migrate D1 to D4.
5. Pickers P1, P3, P4 to native menus; dropdowns replaced by menu rows.
6. Flutter restyles: tab bar capsule (G2), nav bar circles (G4), segmented thumb (S1, S2), inset sheets (H1), toast capsule (G5), search look (S6), `SystemContextMenu` (G6).
7. Later: `AdaptiveMenuButton` platform view for M1/M4 if the spike says the overlay route is not good enough. Revisit `cupertino_ui` Liquid Glass when it ships, to replace the hand-rolled glass in G2, G4 and S1.

### 4.3 Spikes before committing (half a day each)

1. **`performPrimaryAction` on a hidden UIButton.** Place a transparent `UIButton` with a UIMenu at the Flutter rect, call `performPrimaryAction()`, and see whether the pull-down opens. If it does, every menu (including list rows) opens natively from a Flutter tap with zero platform views. If not, list rows use the anchored action sheet. On iOS 26 that also originates from the tapped element, so the visual difference is small.
2. **One `UiKitView` glass button in the matter AppBar.** Check:
   - the push/pop transition (snapshot or hide during `ModalRoute.animation`)
   - an `AppSheet` or dialog over it (z-order)
   - scroll-edge blur behind it (fresnel reports `BackdropFilter` can blank native views)
   - VoiceOver
   - hot reload

### 4.4 Risks

- **Platform views in scrolling lists:** avoided by design. Only fixed bars may host one, and only after spike 2. Known engine bugs (#66333, #190815) and package bugs (adaptive_platform_ui #172, cupertino_native #9) all centre on overlap, transitions and scrolling.
- **Mixing Flutter blur with native glass** on one route can blank the native view (fresnel README). Keep the restyled Flutter bars and the native button apart, or skip the platform view.
- **Hot reload:** native menus, alerts and pickers are presented per call, so reload is unaffected. Changes to `NativeUi.swift` need a full rebuild. A platform view button keeps native state across reloads; restart if it misbehaves.
- **Widget tests:** with `useNativeIOS` false under `flutter test`, all 71 test files keep finding `BottomSheet`, `AlertDialog` and the existing texts. Add:
  - unit tests for the payload mapping (actions to channel args, result to id) using `TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler`
  - one widget test per helper with `NativeUi.available = true` and a mocked channel, asserting the call and the returned choice
  - native look checked with `integration_test` or by hand on the iOS 26/27 simulator (`5C20FBB5-...`, see `screen-context.md`); platform views do not render in widget tests
- **iPad:** every native sheet and menu needs a source rect. Missing one is a crash, not a cosmetic bug. Centralising this in `NativeUi.swift` removes the risk.
- **Accessibility:** native alerts, menus and pickers bring VoiceOver, Dynamic Type and Reduce Transparency from UIKit for free. Flutter restyles must keep the current `Semantics` and 44 pt targets, and honour Reduce Transparency: drop the blur and use opaque surfaces, which needs a small channel read or `MediaQuery.highContrast` as a proxy.
- **Dark mode:** native UI follows the trait collection automatically. Make sure the channel does not hard-code colours; pass the brand tint (`UIView.tintColor`) once at start-up.
- **Copy rules:** labels still come from Dart, so the "no em dash, plain lawyer language" rules stay enforced in one place.
- **Upstream churn:** in-SDK `material.dart`/`cupertino.dart` are due for formal deprecation in the November 2026 stable. The in-house layer is independent of that. Plan a separate `dart fix --code=migrate_design_widgets` pass.
- **Divergence:** iOS and Android paths can drift. Mitigation: one `AdaptiveAction` model, one helper per pattern, and the Material fallback is the code that exists today.

### 4.5 Effort (one engineer familiar with the app)

| Piece | Days |
|---|---|
| Ripple and share origin fixes | 0.1 |
| Spikes 1 and 2 | 1 |
| `NativeUi.swift` (menu, action sheet, alert, date/time) plus Dart channel, model, fallbacks, unit and widget tests | 2 to 3 |
| Migrate menus, action sheets, confirms and pickers (about 45 call sites in sections 3.2 to 3.5) | 2 to 3 |
| Simulator verification light/dark/iPad/VoiceOver, golden updates | 1 |
| **Native layer subtotal** | **6 to 9** |
| Flutter restyles: tab bar, nav bars, segmented, sheets, toast, search, `SystemContextMenu` | 3 to 5 |
| Optional `AdaptiveMenuButton` platform view hardening | 1 to 2 |

## 5. Sources

- Apple, Adopting Liquid Glass: https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass
- Apple, UIDesignRequiresCompatibility: https://developer.apple.com/documentation/bundleresources/information-property-list/uidesignrequirescompatibility
- Apple, upcoming requirements (Xcode 26 SDK since 2026-04-28): https://developer.apple.com/news/upcoming-requirements/
- Apple, UIContextMenuInteraction: https://developer.apple.com/documentation/uikit/uicontextmenuinteraction
- flutter/flutter#170310 (Liquid Glass in Cupertino, open P3, last activity 2026-10-17): https://github.com/flutter/flutter/issues/170310
- flutter/flutter#101479 (decoupling): https://github.com/flutter/flutter/issues/101479
- Flutter 3.44 (2026-05-20) and 3.47 (2026-08-12) release posts: https://flutter.dev/blog/whats-new-in-flutter-3-44 and https://flutter.dev/blog/whats-new-in-flutter-3-47
- Flutter iOS platform views docs (updated 2026-08-13): https://docs.flutter.dev/platform-integration/ios/platform-views
- `SystemContextMenu`: https://api.flutter.dev/flutter/widgets/SystemContextMenu-class.html
- `BackdropGroup`: https://api.flutter.dev/flutter/widgets/BackdropGroup-class.html
- `cupertino_ui` 1.1.3: https://pub.dev/packages/cupertino_ui
- adaptive_platform_ui issue #172: https://github.com/berkaycatak/adaptive_platform_ui/issues/172
- super_context_menu #564 (iOS 26 blur): https://github.com/superlistapp/super_native_extensions/issues/564
- Package pages linked in the table in 2.3 (pub.dev numbers from pub.dev pages and API, 2026-10-19).
- Community: dev.to, "Is iOS 26's Liquid Glass as big a deal for Flutter...", 2025-06-17: https://dev.to/subhanumajumder/is-ios-26s-liquid-glass-as-big-a-deal-for-flutter-as-were-making-it-out-to-be-55k2

Unverified items are marked in the text: `performPrimaryAction` behaviour, the free-glass list per plugin on a device, the `cupertino_ui` Liquid Glass ship date, and VoiceOver behaviour of the wrapper packages.
