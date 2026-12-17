# CouncilGPT OS mobile app (v5 Matter OS) — design

Date: 2026-10-18 · Branch: `v5-matter-os` · Status: approved to build (user delegated all product calls to Claude, 2026-10-18)

## 1. Intent

A native iOS and Android app for CouncilGPT OS (v5, "Matter OS"), at the same craft level as the web app and alongside Harvey and Legora mobile. A lawyer can do on the phone everything they can do on the web. The app is shaped around the few moments a lawyer actually reaches for the phone, and the rest stays reachable in one or two taps.

It is a new, separate app from the existing Flutter "LISA" app (`../mobile`, bundle `com.councilgpt.mobile`, talks to the retired v3/v4 `/api/mobile/*` on `lisa.councilgpt.com`). Nothing in that app is touched or shared at runtime.

Success: the user (and then a practising lawyer) uses it for a week of real matter work and gives honest feedback; it is on TestFlight and Play internal testing.

## 2. What lawyers use a phone for (research, Oct 2026)

- Harvey Mobile (Sep 2025, iOS + Android): partners and senior lawyers between meetings, in transit, between hearings. Voice dictation, document scanning into Vault, call and meeting transcription saved to Vault, query history synced with desktop. ([harvey.ai](https://www.harvey.ai/blog/work-from-anywhere-with-harvey))
- Legora Mobile (Feb 2026): resume Assistant work from desktop, open documents and ask for summaries with citations; drafting, Tabular Review and Workflows are explicitly "best on desktop". ([legora.com](https://legora.com/product/mobile-app))
- Clio Mobile: time entries, scan documents, client messages with notifications, calendar and tasks.
- ABA surveys (long-running): lawyers' phone use is dominated by email, calendar and quick communication; in court, email (54%), calendaring (40%), messaging (32%), research (22%); document creation on a phone is rare (under 5%).
- Our own launch pack (`docs/launch/04-ui-ux-plan.md` §9, `06-feature-gaps-and-roadmap.md`): "approve, check what needs them, talk to Lisa"; a phone app with push is the recommended first habit feature.

Design consequence (Claude's call): the phone is for **deciding, capturing and asking**, not for building. Five moments get first-class, one-tap treatment:

1. **Decide**: approve, return or reject what Lisa is waiting on (push → detail → approve in under 10 seconds).
2. **Catch up**: Today ("what needs me, what Lisa did, what is due") before walking into a meeting.
3. **Ask Lisa**: by voice (advanced voice mode) or text, in a matter or across matters, with sources.
4. **Capture**: scan a paper document, share an email attachment from Mail or Outlook, record a client call or meeting, straight into a matter (and into new-matter intake).
5. **Stay on top of dates**: hearings, deadlines and clashes, with reminders.

Everything else the web does is present (parity), but heavy desktop surfaces (tabular review grid, matter graph, document editing) are readable and actionable on a phone rather than re-implemented as editors.

## 3. Goals, non-goals, anti-goals

Goals
- Full functional parity with the v5 web app for a lawyer and a firm admin (inventory in §6), against the same backend, the same permissions and the same audit trail.
- Native feel on both platforms: 60/120 fps, platform back gestures, haptics, share sheet, push, Face ID / fingerprint lock, Dynamic Type, dark mode.
- Advanced voice mode with Lisa (Gemini Live via the existing `voice` gateway), including Lisa opening documents and navigating the app.
- Every file type the web accepts can be uploaded from the phone (Files, Photos, camera, document scanner, share sheet).
- Works with both regions (US, India). A firm's own server URL can be entered under Advanced on sign-in; on such a server, sign-in, reads, writes and uploads work, while push and universal links are unavailable and voice works only if that server runs the voice gateway (Claude's call: no push relay in v1).
- Shippable: TestFlight and Play internal testing builds.

Non-goals (this release)
- Platform-owner console (`/platform/*`), the Word and Outlook add-ins, the marketing pages, `/setup` (first-firm creation). These stay web-only.
- Editing documents in a rich editor on the phone (web has a document editor; phone gets view, comment via Lisa, upload new version).
- Taking over Lisa's web browser with touch input (phone can watch, answer Lisa and stop the task).
- Offline editing. The phone caches what it last showed for read-only offline viewing; writes need a connection.
- Tablet-specific layouts beyond what adaptive phone layouts give (iPad runs the phone layout with wider margins).

Anti-goals (it fails even if it works)
- A chat app. Matters, approvals and sources lead; Lisa lives inside them (PRODUCT.md principle 2).
- Anything that weakens the web's security posture: tokens in plain storage, approvals without the payload being visible, notifications that leak privileged content on a lock screen.
- AI theatre: glowing gradients, sparkles, confidence percentages. Quiet and exact.
- The em dash character anywhere in UI copy.
- Shipping a build that depends on backend code not yet deployed to both regions.

## 4. Naming and separation (Claude's call)

| Thing | Old app | New app |
|---|---|---|
| Folder | `councilgpt/mobile` (own repo) | `lisa/os-mobile/` on `v5-matter-os` (ships with the backend it needs) |
| Dart package | `councilgpt` | `councilgpt_os` |
| Bundle / application ID | `com.councilgpt.mobile` | `com.councilgpt.os` |
| Home-screen name | LISA | CouncilGPT |
| Store listing name | LISA | CouncilGPT OS |
| Backend | `lisa.councilgpt.com` `/api/mobile/*` | `app.us.councilgpt.com` / `app.in.councilgpt.com` / custom, `/api/os/*` |
| Android upload key | `~/lisa-release.jks` | new `~/councilgpt-os-release.jks` |
| Firebase app registrations | `com.councilgpt.mobile` | new registrations for `com.councilgpt.os` |

## 5. Stack (Claude's call, building on what exists)

- **Flutter** (stable 3.47 installed), Dart 3. Reasons: the team already ships Flutter, release signing and store flows exist, one codebase for both stores, and Flutter's rendering gives the custom, crafted UI the brief asks for.
- State: Riverpod 3. Routing: go_router with `StatefulShellRoute` for the tab bar (each tab keeps its own stack).
- Backend: the PocketBase Dart SDK for auth store, reads and realtime (through the site's `/pb` proxy and `/pb/api/realtime`), and plain HTTPS for every write (`/api/os/*` with `Authorization: Bearer <pb token>`), exactly mirroring web's "reads from PocketBase, writes through osApi" rule.
- Secure storage: `flutter_secure_storage` (Keychain / Keystore) for the token; app lock with `local_auth`.
- Files: `file_picker`, `image_picker`, a native document scanner (VisionKit on iOS, ML Kit on Android), a share-sheet receiver (iOS Share Extension + Android intent filter), native viewers for PDF and images, Quick Look / Android intents for Office files, and `share_plus` for exports.
- Voice: `record` (PCM16 16 kHz stream with echo cancellation) and a streaming PCM player for 24 kHz output; `web_socket_channel` to `/voice/ws`.
- Push: Firebase Cloud Messaging (both platforms; APNs through FCM).
- Typography: Geist, Geist Mono and Newsreader bundled as assets (same as web). Colours from `app/globals.css` translated from OKLCH to sRGB.

## 6. Functional scope (parity map)

Navigation: bottom bar `Today · Matters · [Lisa] · Approvals · Inbox`. The centre slot is the Lisa orb: tap starts advanced voice mode, long-press opens Ask Lisa (text) and a command search. Calendar, Work, Library, Browser, Admin and Settings live in an account sheet opened from the avatar at the top of each tab. Every list screen supports pull to refresh and updates live from realtime.

| Web | Mobile |
|---|---|
| `/login` (email code, password, authenticator, first-time authenticator setup, recovery codes) | Same flows. Region chooser (US / India), defaulting from device locale; firm server URL under Advanced. |
| `/invite/[code]` (accept invite, password reset) | Universal/App Links open the app's invite screen; falls back to web. |
| `/today` | Today: Needs you (approvals, judgments, questions), Agenda (today's hearings, deadlines, tasks), Lisa working / finished, Since yesterday (collapsed), the brief, tasks (check off, add). |
| `/matters` | Matters list: search, filters (mine, status, practice, archived), live Lisa state per matter. |
| `/matters/new` | New matter: start from a recorded call (live), an uploaded recording, dropped/scanned/shared files, or blank; Lisa pre-fills the form with source quotes; lawyer confirms. |
| `/matters/[id]` cockpit tabs | Matter screen: header (name, client, Lisa state, health) and a scrolling segmented bar; first four tabs (Overview, Lisa, Documents, Issues), the rest (Plan, Court, Work, Review, Graph, Browser, Activity, Closure) in "More". |
| Overview | Objective, health, next deadline, what Lisa is doing, set or change objective. |
| Plan | Steps with status glyphs, progress, policy reason; approve, pause, resume, cancel, revise with skip list. |
| Issues | Register grouped by severity; issue detail with readings, council verdict, evidence quotes (tap to open source at the cited passage); resolve, accept, dismiss, reopen, assign. |
| Documents | Folders, search, status; upload (Files, Photos, camera, scanner), share-in, Drive import, open (PDF/images native, Office via Quick Look), versions, upload new version, delete. |
| Lisa (matter chat) | Thread with citations and suggested actions; text or voice; attach files (uploaded as sources first). |
| Court | Hearings, hearing prep (start, view), hearing notes (dictate). |
| Work (matter) and `/work`, `/work/[id]` | Work product viewer: rendered markdown with citation chips, verification record, versions, approval state; export docx/pdf/pptx/xlsx/csv/md to the share sheet. |
| Review (tabular) | Read-only table as stacked cards per document with column answers and citations; start a review run. |
| Graph | Read-only list of entities and relationships with an "Open on desktop" note. |
| Browser (matter + `/browser`) | Task list; start a task; live view (JPEG frames over `/browser/ws`); answer Lisa's questions; stop. No touch takeover. |
| Activity | Audit events, filter, hash-verified badge, export CSV to share sheet. |
| Closure, archive, data exit | Same actions with confirmation sheets. |
| `/inbox` | Inbox: leads, matter mail, quarantine, other; read; draft reply with Lisa; import into a matter; act on leads. |
| `/calendar` | Agenda and month views; hearings, deadlines, tasks, Google/Outlook events, clash flags; partner firm view; add a date; add to device calendar (ICS). |
| `/approvals` | Queue and detail with the full payload and consequence summary above pinned full-width Approve / Return / Reject; edit email fields before approving; partner-only items say who must approve. |
| `/library` | Playbooks, clauses, templates, precedents, firm memory, search; upload a template; draft from a template into a matter. |
| `/admin` | Firm admin (admins only): people (invite, role, deactivate), model governance and policies (view and toggle), compliance controls, audit verify, evaluations (read), firm intake, billing (opens Stripe portal), data exports. |
| `/settings` | Profile, avatar, password, two-step sign-in, phone line (PIN, number), mail and calendar connections (OAuth through the system browser), brief and reminders, notification preferences, app lock, region/server, connected apps (list, revoke), sign out. Add-in and Claude Code setup pages link to web. |
| Lisa voice (web orb) | Advanced voice mode: full-screen or minimised pill that persists across navigation; live transcript; interruptible; speaker/earpiece routing; keeps running with the screen locked as a background audio session. The phone runs the **whole** client tool set exactly like web (`lib/os/voice-tools.ts`, `components/os/voice/use-lisa-voice.ts`): server tools via `POST /api/os/voice/tool`, UI tools on device (navigate, open document/approval/matter, fill new-matter form fields from `VOICE_FORM_FIELDS`), `ask_lisa` jobs, and sending a camera/photo image into the conversation. |

New, mobile-only
- **Push notifications** (see §7).
- **Share to CouncilGPT**: from Mail, Outlook, Files, Photos; pick a matter (recent first) or "New matter from these files".
- **Document scanner** with auto edge detection, multi-page to one PDF.
- **Record a call or meeting** into intake or a matter (uses existing `/api/os/intake/transcribe` with `live=1` chunks).
- **App lock** with Face ID / fingerprint, and privacy blur in the app switcher.

## 7. Backend additions (in this repo)

The v5 backend has no push and no device registry. Add, without changing any web behaviour:

1. PocketBase migration `infra/v5/pocketbase/pb_migrations/<next>_devices.js`: collection `devices` (user, firm, platform ios|android, token, app_version, locale, last_seen, push_enabled, prefs json). Rules: a user reads and deletes only their own rows; writes go through the API.
2. `POST /api/os/devices` (register/refresh token), `DELETE /api/os/devices/:id` (sign-out), `POST /api/os/devices/:id` (prefs).
3. A push dispatcher in the engine (Claude's calls on who and what):
   - **Approvals**: new pending approval → matter team members (`matters.team`, minus `walled_users`) whose role satisfies `required_role` (`any` = every team member). Only matters the user is on, so a partner on 100+ matters gets only their matters; per-kind and per-matter mute in Settings.
   - **Lisa replies**: `messages` role `lisa` reaching `complete` or `failed` → the user who asked (`messages.user`), only if the app is not in the foreground on that thread.
   - **Plan steps** reaching `waiting_judgment` or `blocked` → matter team.
   - **Deadline reminders**: reuse the existing reminder job (`engine/src/workflow/reminders.ts`: 3 days and 1 day before, hearings and filings, users with `deadline_reminders` on, sent-once via `deadlines.reminders_sent`). It sends a push alongside the email; no new lead-time setting. Hearings are `deadlines` rows with `kind = 'hearing'`.
   - **Inbox leads** and **browser tasks waiting on an answer** → the owning user.
   - Sends FCM HTTP v1 with `FCM_SERVICE_ACCOUNT_JSON` and `FCM_PROJECT_ID` from site env (added to `deploy/env.schema` as optional); no-op when unset. Dedupe per (user, record, kind). Tokens FCM reports invalid are deleted.
4. **Lock-screen privacy** (Claude's call, both regions): the push payload carries only the kind, a generic title ("An approval needs you", "Lisa has answered", "Hearing tomorrow") and opaque record ids. No matter names, client names, document text or email content passes through Google or Apple. The app shows details after open (and after app lock). A firm admin setting can opt in to including the matter's short reference; default off, so the India site's data-residency stance holds.
5. Mobile clients send no Origin header, which existing `sameOriginOnly`, the voice ticket and the browser ticket already allow. The `/pb` proxy (`app/pb/api/[...path]/route.ts`) passes any collection; access is decided by PocketBase rules, and in production `/pb/api/realtime` and `/pb/api/files` go straight to PocketBase (`docker-compose.prod.yml`). So this is a rules review: the app reads only what web reads, as the same user, so no rule changes are expected; verify per collection.
6. Deep links: `https://<site>/m/...` Universal/App Links mapping to app routes, with the web serving the same paths as a redirect to the real page (apple-app-site-association and assetlinks.json served by the Next app per site).

Deploy rule: these ship to both sites before any store build points at them. Per `docs/v5/DEPLOY.md`, shipping means merging `v5-matter-os` into `matter-os-in` (first, for database changes) and then `matter-os-us`; the `devices` migration restarts PocketBase. FCM secrets go into each server's `.env.prod`.

## 8. Design language

- Same system as web (`app/globals.css`, `docs/v5/UI-CONTRACT.md`): warm paper background, charcoal ink, one accent (deep forest green), status palette ok/run/judgment/blocked, brass Lisa diamond. Newsreader for matter names, objectives and document titles; Geist for UI; Geist Mono for references and numbers.
- Dark mode is a first-class theme (web has one).
- Density: hairline dividers, 8/12/16 rhythm, 44pt minimum targets, 48pt pinned decision buttons.
- Motion: platform push/pop; 120 ms for presses, 240 ms for surfaces; sheets with drag-to-dismiss; haptics on approve/return, pull-to-refresh trigger and voice start/stop. Respect Reduce Motion.
- Skeletons, not spinners; every list has empty, loading, error and offline states written in plain language.
- Glyph language and labels identical to web (`STEP_META`, severity, verified mark) so a lawyer sees the same thing on both.
- Accessibility: Dynamic Type up to XXL without truncating decisions; VoiceOver/TalkBack labels; colour never the only signal.

## 9. Architecture of the app

```
os-mobile/lib/
  app/            bootstrap, theme, router, shell (tab bar + Lisa orb)
  core/           api (HTTP + error mapping), pb (client, auth store, realtime), region, storage, lock, push, deep links, files, formatting
  data/           typed models mirroring lib/os/types.ts, repositories per collection, live list/record providers
  features/       auth, today, matters (cockpit + each tab), approvals, inbox, calendar, work, library, browser, admin, settings, voice, capture (scan/share/record), search
  ui/             design system widgets (Pill, StatusDot, StepGlyph, SeverityBadge, VerifiedMark, CitationChip, LisaMarkdown, Sheet, Skeleton, EmptyState, DecisionBar, SegmentedTabs)
```

- **Live data**: a `liveList(collection, filter, sort, expand)` provider subscribes to PocketBase realtime for the collection and refetches debounced (150 ms), mirroring web `useLiveList`. Subscriptions are released when the screen leaves; reconnect with backoff; refetch on app resume.
- **Errors**: 401 → refresh once, then sign out; 403 → "you don't have access" in place (never sign out); 402 → spending-limit message; network → offline banner with cached data.
- **Filters**: never build an OR filter over many ids (PocketBase dies past ~3.5k chars); chunk at 50 like web.
- **Citations**: `[[E:id]]` rendered as numbered chips opening the evidence sheet with the quote highlighted in the source text.
- **Caching**: last successful response per query kept on disk (encrypted at rest by the OS file protection class) for offline read and instant first paint.

## 10. Testing and verification

- Unit tests for API mapping, models, filter chunking, citation parsing, voice protocol framing.
- Widget tests for the design system and the decision flows (approval detail, plan approve).
- Integration: run against the local v5 stack (`docker-compose.v5.yml`, demo firm Ashford Keane LLP) on the iOS Simulator and an Android emulator; walk every row of §6 and screenshot it.
- Backend: vitest for the devices API and the dispatcher's selection and privacy rules; `tsc --noEmit` as the type gate (ESLint config checks nothing).

## 11. Release

- Version `1.0.0+1`. App icon and splash from `public/brand/` marks on paper and ink.
- iOS: new bundle `com.councilgpt.os` with Push, Associated Domains, App Groups (share extension), Background Modes (audio). Build with `flutter build ipa`; upload via Xcode Organizer (this Mac has no distribution certificate configured; the user signs in to Xcode once).
- Android: new upload keystore, `flutter build appbundle`, Play Console internal testing track.
- Firebase: register the two new apps in the existing CouncilGPT Firebase project; APNs key uploaded; service account for the sites' engines.
- Store listing text, privacy labels (no tracking; data: email, name, files, audio, all linked to the user's firm account), privacy policy URL.
- **Decided by the user (2026-10-18):** Claude may deploy the backend to production: merge to `matter-os-in` first, verify, then `matter-os-us`, and set FCM secrets over SSH, checking with the user right before each merge. First testers are the user and an outside practising lawyer on the **US site** (`app.us.councilgpt.com`): iOS through external TestFlight (Apple beta review needs a reviewer account on app.us that can sign in with a password, so a reviewer user in a demo firm is part of release), Android through the Play internal testing track.
- Steps that need the user's accounts (Apple ID in Xcode, App Store Connect record, Play Console app, Firebase console APNs key, site env secrets) are written as a checklist in `os-mobile/RELEASE.md` and handed to the user; Claude does everything up to them.

## 12. Left to the builder

Package choices within the stack above, exact screen layouts within the design language, the order of building screens, test fixtures, and the specific copy (plain lawyer language, no em dashes).
