# 04. UI/UX audit and redesign plan

Branch `v5-matter-os`, audited 2026-10-15. Method: code read only (no running app, no screenshots, no client data), plus web research on Harvey, Legora, Linear, Material 3, Apple HIG, View Transitions and agentic UI. Inputs: `PRODUCT.md`, `docs/v5/UI-CONTRACT.md`, `docs/v5/story.md`, the owner's design direction (liquid glass chrome, compressed copy, hide empty, generous spacing, Legora and Harvey as references).

The short version: the product already has good bones (one accent, a real token file, glass utilities with reduced-transparency fallbacks, URL-driven tabs, a working command palette). What makes it feel like "many screens" instead of "one app" is four things:

1. **Every navigation starts from zero.** `useLiveList` (`lib/os/hooks.ts`) has no cache. Every route mount sets `loading=true`, refetches with `getFullList`, and shows a skeleton, even when the same data was on screen a second ago. Nothing can morph between views because the destination is a skeleton at commit time.
2. **There is no transition layer.** No `loading.tsx`, no `template.tsx`, no View Transitions, `Suspense fallback={null}` in the layout. Route changes are hard cuts with a 2px top loader (`nextjs-toploader` in `app/layout.tsx`).
3. **Too many surfaces say the same thing.** "Lisa is working" appears six ways on Today alone; there are three right-hand sheets that can stack; three forked tab bars; two button systems; 28 distinct font sizes.
4. **Lisa drives the UI blind.** Voice calls `router.push` and immediately reports "Opened", with no confirmation the screen rendered, no highlight of what she touched, and no way for the lawyer to say "stop moving my screen".

Fixing (1) and (2) is mostly a week of work and is where the "Netflix feel" comes from. (3) and (4) are the product work.

---

## 1. Design principles

1. **The matter is the place.** Everything about a matter opens inside the matter, with its header in view. Leaving the matter is a deliberate act (sidebar, Back, ⌘K), never a side effect of clicking a work product or an approval.
2. **One fact, one home.** Each count, status and entry point lives in exactly one place. Everywhere else it is a link to that place, not a second rendering of it. If a section only restates the sidebar, it goes.
3. **Continuity over cuts.** What persists between two views moves (the matter title, the tab underline, the status dot). What does not persist fades. Lateral moves never slide; only drilling in and backing out has direction, and on desktop even that is a morph, not a slide.
4. **Instant first, complete second.** The chrome, the page title and the entity's identity render from cache in the next frame. Data fills in after, in place, with no layout shift. A skeleton is a failure of caching, not a loading strategy.
5. **Show Lisa's hands.** When Lisa acts on screen, the lawyer sees what she is about to touch before she touches it, can follow along, and can take the wheel at any moment. No fake cursors, no theatre.
6. **Quiet by default, loud only for judgment.** Colour means state (judgment, blocked, running). Motion means cause and effect. Nothing on screen animates on a timer.
7. **Every screen is addressable.** Every view, tab, selection and open document has a URL. The same address is used by a link, a keyboard shortcut, the command palette and Lisa.

---

## 2. Audit findings

### 2.1 Inventory: chrome

Mounted on every OS page by `components/os/shell/app-shell.tsx`:

| Element | File | Verdict |
|---|---|---|
| Floating glass sidebar, resizable 208 to 420px, collapsible to a 64px rail | `shell/app-shell.tsx`, `shell/sidebar.tsx` | Keep. Good. |
| Wordmark that swaps "CouncilGPT OS" and the firm name every 8s/5s with a flag-colour shimmer | `sidebar.tsx` `useBrandSwap`, `brand-shimmer` in `globals.css` | **Remove the timer swap.** It is the only thing on screen that moves by itself, it pulls the eye during reading, and no Apple/Google/Linear app animates its own logo. Show the firm name under the wordmark as static 11px text, shimmer once on sign-in only. |
| "Ask Lisa ⌘K" pill | `sidebar.tsx` | Keep. |
| Sidebar mic button "Talk to Lisa" | `sidebar.tsx` | **Remove.** The floating orb (`voice/lisa-pet.tsx`) is the voice entry point and is always on screen; Alt+L stays. Two voice buttons 300px apart is redundant. |
| Primary nav: Today, Inbox*, Calendar*, Matters, Approvals, Browser*, Library, Admin (* = feature flag) | `sidebar.tsx` `nav` | Restructure, see 3.1. Admin is shown to every role today. |
| "Your matters" list, top 12 by activity, with Lisa state dots | `sidebar.tsx` | Keep; add pinning (3.1). |
| User menu: Settings, Appearance, Switch demo user, Sign out | `sidebar.tsx` | Keep; Admin moves here. |
| Mobile top bar: menu, wordmark, Lisa button | `app-shell.tsx` `MobileBar` | Replace with bottom tab bar (section 9). |
| Floating Lisa orb, draggable to four corners; expands to a 360px panel; minimised caption mode | `voice/lisa-pet.tsx` (682 lines) | Keep; see section 5 and 6. |
| Full-window blue inset glow while voice is live | `voice/agent-glow.tsx` | **Replace.** The UI contract bans "glowing gradients"; a breathing 90px blue inner shadow over a document reader reads as an alert. See 6.4. |
| Evidence drawer provider | `evidence-drawer.tsx` | Keep; fold into the Inspector (3.3). |
| `nextjs-toploader` 2px bar | `app/layout.tsx` | Remove on OS routes once view transitions land; keep only on marketing/legacy. |

### 2.2 Inventory: pages and component counts

Counted as distinct visible blocks (sections, cards, toolbars) at desktop width with all firm flags on.

| Route | File | Blocks | Notes |
|---|---|---|---|
| `/today` | `app/(os)/today/page.tsx`, `components/os/today/*` | **13**: greeting, status line, filter chips (5), At a glance (2 day columns), Decisions, Your brief, Ready for approval, Completed by Lisa, Lisa is working, Tasks, What changed, Coming up, Lisa panel | 8 `useLiveList` subscriptions on the page plus 3 in `workflow.tsx`, plus the shell's 2 to 5. Densest screen in the app. |
| `/matters` | `app/(os)/matters/page.tsx` | 4: header, search, segmented filter, list (each row: name, number, client, Lisa line, 4 health minis, team, date, activity) | Row title is sans 16px semibold; the matter page title is serif 32px. Fine for a morph (see 5.4). |
| `/matters/new` | `onboarding/new-matter-wizard.tsx`, `steps.tsx`, `intake-panel.tsx` | Wizard + intake panel (right 424px) | Good; voice-driven. Out of scope except motion. |
| `/matters/[id]` | `matter/cockpit.tsx` + 20 files | Header (meta line, serif title, 2 to 4 policy chips, team avatars, screened chip, actions menu, goal with More, target date) + sticky bar (status, browser link, pause, next action) + **11 tabs** + objective composer + tab body. Overview alone has 5 stats and 7 sections. | All 11 tabs are statically imported in `cockpit.tsx`, including the d3 graph canvas, the review grid, the browser live view and the PDF original. |
| `/approvals` | `app/(os)/approvals/page.tsx` | List (380px) + detail; a hidden second mode at `?tab=proposals` | Proposed updates are not reachable from any visible control on this page. |
| `/inbox` | `app/(os)/inbox/page.tsx` | List (400px) + detail; j/k/e/# keys | Best keyboard model in the app. Make it the pattern for Approvals. |
| `/calendar` | `app/(os)/calendar/page.tsx`, `calendar/*` | Header, segmented view, event calendar, item sheet, add-date dialog | Overlaps Today's At a glance, Today's Coming up, the matter Court tab and Overview's Coming up. |
| `/library` | `library/*` | Header, sticky tab bar (5 tabs), 3 different Sheets | Its own fork of the tab bar. |
| `/browser` | `app/(os)/browser/page.tsx` | Header, "In your matters" chips, workspace | Global page for a matter-scoped capability. |
| `/work` | `app/(os)/work/page.tsx` | Header, search, 3 filters, checkbox, table | **Orphaned.** Removed from sidebar and ⌘K in `dd079e1` but the route still exists. |
| `/work/[id]` | `app/(os)/work/[id]/page.tsx` | Back link, paper document, right rail (verification, versions, approval, exports) | Opens outside the matter: the matter header, tabs and status vanish. Linked from 9 places. |
| `/admin` | `admin/governance-center.tsx` | 4 posture stats + 8 tabs | Third fork of the tab bar. |
| `/settings` | `settings/settings-view.tsx` | 8 anchored sections | Fine. |

### 2.3 Duplicated surfaces

| What | Where it appears today | Keep | Remove or link |
|---|---|---|---|
| "Lisa is working" | Sidebar dots, Ask Lisa pill icon state, Today status line, Today filter "In progress", Today "Lisa is working" section, Today `LisaPanel`, matter status bar | Sidebar dots, Today section, matter status bar | `LisaPanel` (`today/sections.tsx`) entirely; the "Lisa is working on N" clause in the status line |
| Approvals count | Sidebar badge, Today chip, Today section, matter Overview stat, Overview "Approvals waiting" section, `NextAction` button, matter list mini, sidebar matter count | Sidebar badge, Today section, `NextAction` | Overview stat **or** Overview section (keep the section, drop the stat) |
| Dates | Today At a glance, Today Coming up, Today "Due in 21 days" chip, Calendar page, matter Overview Coming up, matter Court tab | Today "Agenda" (merged), Calendar page, matter Court tab | Merge At a glance + Coming up into one Agenda block; Overview shows only the next date in the header (already does) |
| Briefs | Today brief card, matter Overview "Matter brief", Settings brief | All three, but the Today card collapses to one line when read | |
| Proposed updates | Approvals `?tab=proposals` (hidden), matter Court tab section | Approvals, as a visible filter | Court tab section becomes a link "3 proposed updates" |
| Lisa entry points | Sidebar pill, sidebar mic, orb, mobile bar button, Today LisaPanel, Overview objective composer, Lisa tab composer, Plan "Next objective" | Pill (⌘K), orb (voice), Lisa tab composer, Overview composer when no plan | Sidebar mic, LisaPanel, Plan "Next objective" (link to composer) |
| Tab bars | `matter/cockpit.tsx`, `library/library.tsx`, `admin/governance-center.tsx` (three forks, only Library has arrow-key support) | One `TabBar` in `components/os/ui.tsx` | The forks |
| Filter controls | `Segmented` (12 files), Today's hand-rolled chips, Work's native selects | `Segmented` for 2 to 5 options, `FilterChips` for counted filters | Native `<select>` in 16 files where a menu fits |
| Buttons | `Btn` (`matter/bits.tsx`, 27 files) and shadcn `Button` (32 files) | `Button` with the `Btn` sizes folded in as variants | `Btn` |
| Right-hand overlays | Issue sheet 780px, Document reader 900px (non-modal), Evidence drawer, Calendar item sheet, 3 Library sheets | One Inspector (3.3) | Six separate sheet implementations |
| Loading | 84 `animate-spin` spinners in 33 files, 61 raw `animate-pulse` divs, `Skel`, `SkeletonRows`, `ShellSkeleton` | One `Skeleton` primitive; spinners only inside buttons | Spinners as content placeholders |

### 2.4 Consistency

- **Type.** 28 distinct arbitrary sizes (`text-[13px]` 353 uses, `text-[12.5px]` 96, `text-[13.5px]` 90, `text-[11.5px]` 21, `text-[10px]` 19, `text-[9px]` 5, and 22 more). The contract says 11 / 12 / 13 / 14 plus serif 28 to 34. Half-pixel sizes render differently across Windows ClearType and macOS and are the main reason screens look "almost aligned". Target scale (Tailwind theme tokens, no arbitrary values):
  `2xs 11/16`, `xs 12/16`, `sm 13/20` (UI default), `base 14/22` (reading), `md 16/24` (row titles), `lg 20/28` (section heroes), `display 30/36 serif` (page and matter titles). Nothing below 11px.
- **Radius.** `rounded-xl` 168, `-lg` 120, `-md` 105, `-2xl` 16, plus `[18px]`, `[28px]`, `[5px]`, `[3px]`, `[1px]`. Target: controls 8px, cards and rows 12px, floating glass 18px, pills full. Three values.
- **Page width.** `max-w-[1240px]` in 11 places, the matter at 1320px, split views full-bleed. Formalise as `--page-narrow 860`, `--page 1240`, `--page-wide 1320`, `split`.
- **Empty states.** 31 `EmptyState` uses, and the "hide empty" rule is applied in some places (Today filters, Matters filters) but not others (Overview "None" stats rendered as a dash, Court tab sections, `DayColumn` "Nothing scheduled"). Rule: a section with no rows does not render; a page with no rows shows one `EmptyState` with one action.
- **Errors.** `toast.error` is the only error pattern (183 toast calls). Load failures on lists show an `EmptyState` titled "Couldn't load" in some pages and nothing in others (`useLiveList` errors are ignored on Today). Add an inline `InlineError` with Retry for list loads; toasts only for actions.
- **Motion.** Tokens exist (`--dur-1..4` 120/180/260/420, `--ease-out`, `--ease-glass`) but are used for hovers only. Page transitions: none. Tab change: `key={tab}` remount plus `animate-rise` (the whole panel re-mounts, so scroll and input state reset). The reduced-motion rule in `globals.css` kills every animation including opacity, which is stricter than needed.
- **Dependencies.** Both `framer-motion` and `motion` are installed; the OS uses `motion/react`, `framer-motion` is only imported by legacy v3 chat components (`components/ui/shadcn-io/shimmering-text`). Four unused effect components (`card-hover-effect`, `text-generate-effect`, `noise-background`, `multi-step-loader`) are imported nowhere.

### 2.5 Navigation today

- All OS pages are client components; data comes from PocketBase realtime hooks after mount. The layout is `async` and calls `connection()` (dynamic), with `<Suspense fallback={null}>` around children.
- No `loading.tsx` or `template.tsx` anywhere under `app/(os)`.
- Navigation uses `next/link` (prefetch on viewport) and `router.push`. Matter tabs are `?tab=` search params pushed with `scroll:false`, which is correct and keeps Back working.
- `next@16.2.12`, `react@19.2.8`. The installed docs (`node_modules/next/dist/docs/01-app/02-guides/view-transitions.md`, `.../next-config-js/viewTransition.md`) document `experimental: { viewTransition: true }` and `<Link transitionTypes>` (added in 16.2.0); `router.push` accepts `transitionTypes` too. Current nextjs.org docs say later releases need no flag; for 16.2.12 set the flag. Same-document view transitions are Baseline since Firefox 144 (Oct 2025), so Chrome, Edge, Safari 18+ and Firefox all animate; older browsers just cut.
- `motion@12.43` is installed and already used (orb, glow, plan, intake, Today sections).
- Voice: `lisa-pet.tsx` `PAGE_PATH` only knows today, matters, approvals, library, settings, admin. **Lisa cannot open Inbox, Calendar or Browser** through `navigate` (only indirectly via a server `open`). The ⌘K `PAGES` list has the same gap.

---

## 3. Information architecture

### 3.1 Sidebar

Target: five primary items for a lawyer, a pinned matter list, and nothing that is not about today's work.

| Item | Decision | Reason |
|---|---|---|
| Today | **Keep**, first | The morning page; story beat 7. |
| Inbox (flag `email_triage`) | **Keep** when on | Daily triage with its own badge and keyboard flow. |
| Matters | **Keep** | The index of the place where work lives. |
| Approvals | **Keep**, rename the badge to count everything waiting on *this* user (approvals + plan proposals + proposed updates + browser tasks waiting) | One queue for "Lisa stopped for you". |
| Library | **Keep** | Firm knowledge; used weekly, not hourly, so it sits last. |
| Calendar (flag `calendar`) | **Merge into Today** in Phase 3; keep the `/calendar` route and ⌘K entry | Lawyers keep their calendar in Outlook. What CouncilGPT adds (hearings, deadlines, clashes) belongs on Today as an Agenda with Day / Week toggle. Until then keep it, last in the work group. |
| Browser (flag `browser`) | **Remove from sidebar** | It is a matter capability (each matter has its own browser). Waiting tasks move into the Approvals badge and Today's queue; the personal browser stays reachable at `/browser` via ⌘K and from the Lisa voice tool. |
| Admin | **Move to the user menu**, admins and partners with a policy role only | Governance is not a daily lawyer destination; showing it to associates is noise. |
| Work Product | Already removed. **Delete `/work`** and redirect to `/matters` | Orphan route. |
| Your matters | **Keep**, add **Pinned** (drag or "Pin" in `MatterMenu`) above **Recent** (top 5 by activity); "All matters" link | A partner on 100+ matters (see commit `0ab0aec`) cannot use a top-12-by-activity list. |
| Ask Lisa pill | **Keep** | |
| Mic | **Remove** | Orb covers it. |

Resulting order: `Today · Inbox · Matters · Approvals · Library`, then Pinned, Recent, and the user menu (Settings, Admin, Appearance, Sign out).

### 3.2 Matter tabs

Today: Overview, Court and tasks, Plan, Issues, Documents, Graph, Review grid, Work product, Lisa, Browser, Activity (11, with three flag-gated).

| Tab | Decision | Reason |
|---|---|---|
| Overview | **Keep**. Trim to: Next action strip, Judgments, Plan (compact), What changed, Recent activity. Drop the 5-stat row (the header and tabs already carry those counts as badges) or keep at most 3 stats that link. | Overview should answer "where does it stand" in one screen without scrolling. |
| Plan | **Keep** | The approval locus ("Review plan"). |
| Issues | **Keep** | Core. |
| Documents | **Keep**, and **absorb Graph** as a view toggle `List · Folders · Map` | The graph is a lens on the documents and the people in them, not a destination. Voice `tab: "graph"` maps to `tab=documents&view=map`. |
| Review grid | **Keep**, rename "Review" | Legora's Tabular Review is the reference; shorter label. |
| Work product | **Keep**, rename "Work". Work product opens **inside the matter** (3.4). | |
| Lisa | **Keep**, and **absorb Browser**: the matter browser becomes a docked live pane inside the Lisa tab, opened from a task card in the thread or from the header's "Lisa is browsing" link | Lisa's browser is Lisa doing work for the matter; it belongs next to her thread, not as an 11th tab. |
| Activity | **Keep**, last | The audit trail is a trust feature (story beat 10). |
| Court and tasks | **Rename "Court"**, show only for litigation practice areas or when the matter has hearings; for transactional matters its Tasks and Dates render in Overview | Today it shows whenever any of five workflow flags is on, which puts a "Court" tab on M&A matters. |

Result: 8 tabs on a litigation matter, 7 on a deal. Plus number keys `1` to `8` to switch, shown in the tab tooltip.

Keep all old `?tab=` values working through an alias map in `matter/nav.ts` (`graph → documents&view=map`, `browser → lisa&pane=browser`, `court` stays). The voice tool enum in `lib/os/voice-tools.ts` is generated from the same map.

### 3.3 One Inspector instead of six sheets

Today a lawyer can open an issue (780px sheet), click a citation (evidence drawer on top), click "open source" (document reader, 900px, non-modal) and end up with three stacked right-edge panels with three close buttons.

Replace with one **Inspector**: a right-hand pane with a stack and a breadcrumb.

- URL: `?inspect=issue:abc,evidence:def` (a stack, last item visible). Back pops the stack; Esc closes the whole thing.
- At 1280px and wider it **docks** (pushes the content, resizable with `react-resizable-panels`, already installed, width remembered), so the issue register stays visible beside the issue. Linear's issue peek and Harvey's Vault side panel work the same way. Below 1280px it overlays as a sheet; below 768px it is a full-screen sheet with drag-to-dismiss (`vaul`, installed).
- Contents: issue, evidence, document (text with highlights; "Original" toggles to PDF), calendar item, library item, approval preview.
- Files: new `components/os/inspector/` (provider, stack, pane); migrate `matter/issue-panel.tsx`, `matter/documents-tab.tsx` `DocumentReader`, `evidence-drawer.tsx`, `calendar/item-sheet.tsx`, `library/{clauses,documents,playbooks}.tsx` sheets.

### 3.4 Work product lives in the matter

Move `/work/[id]` to `/matters/[id]/work/[wp]`, rendered under the same matter header and sticky bar (collapsed), with the Work tab active. `/work/[id]` becomes a redirect that looks up the matter. The 9 `href={/work/...}` call sites switch to a helper `workHref(wp)`. This keeps principle 1 and gives the shared-element morph a stable header to anchor to.

Approvals reached from inside a matter (`NextAction`, Overview) open `/approvals?matter=<id>&id=<approval>` filtered to that matter, with a "Back to <matter>" chip, instead of the global queue.

---

## 4. Screen-by-screen changes

### Shell
- `components/os/shell/sidebar.tsx`: new nav array per 3.1; remove `useBrandSwap` timer and the Mic button; Admin into the user menu behind a role check; Pinned + Recent matter groups; collapse toggle on `[`.
- `components/os/shell/command.tsx`: generate `PAGES` from the screen registry (6.1) so Inbox, Calendar, Browser appear; add "Recent" group (last 5 screens visited); add verbs ("Pin matter", "Switch to dark", "Open Activity"); show the matter-binding chips only after the user types (today they are always shown and push the results down by 44px).
- `components/os/shell/app-shell.tsx`: give the sidebar `viewTransitionName: 'sidebar'` and the main column `'page'`; replace `ShellSkeleton` with the same sidebar layout and a skeleton of the target page type; mobile bottom bar (section 9).
- `app/layout.tsx`: drop `NextTopLoader` for `(os)` routes.

### Today (`app/(os)/today/page.tsx`, `components/os/today/*`)
- Order: greeting + one status line, then **Needs you** (Decisions, Approvals, Proposed updates and Browser tasks waiting, in one ranked list with keyboard j/k, Enter to open in the Inspector, `a` to approve where allowed), then **Agenda** (merge `AtAGlance` and `DeadlineList`, today + tomorrow + next hearing), then **Since yesterday** (What changed + Completed by Lisa, merged and grouped by matter), then **Lisa is working** only when non-empty.
- Remove `LisaPanel`. Remove `TasksSection` from the second tier; tasks show in Agenda when due.
- Filter chips become the section headers' counts (clicking a count filters), one row fewer.
- Brief card collapses to one line ("Your 7:30 brief, 4 items") once opened.
- Target: 13 blocks down to 5.

### Matters (`app/(os)/matters/page.tsx`)
- Wrap each row title in a shared `ViewTransition name={`matter-title-${id}`}` and the status dot in `matter-dot-${id}` (5.4).
- Health minis: show only non-zero ones as compact chips ("2 high · 1 judgment"), drop the 4-column grid of mostly dashes.
- Add `j/k` + Enter, and `/` to focus search.
- Add Pinned section at the top when the user has pins.

### Matter cockpit (`components/os/matter/cockpit.tsx`, `header.tsx`, `nav.ts`)
- Seed the header from `useShellData().matterById(id)` so the title, number, client and status render on the first frame; `MatterDataProvider` fills the rest. Show `CockpitSkeleton` only for the tab body.
- Header: collapse the policy chips into one "Policy" chip with a popover (region, classification, client AI, sends); keep "Privileged" visible since it changes behaviour. Team avatars and "screened" stay.
- Tabs per 3.2, built on the shared `TabBar` with roving tabindex, arrow keys, `aria-controls`, and a sliding underline (`motion` `layoutId="matter-tab-underline"`).
- Tab body: replace `key={nav.tab}` remount + `animate-rise` with a `ViewTransition key={tab}` crossfade (5.4); keep each tab's state mounted for the last 2 visited tabs (React `<Activity>` in 19.2) so switching back is instant and scroll position survives.
- `next/dynamic` for `GraphTab` (d3), `ReviewTab` grid, `BrowserWorkspace`/`live-view`, `doc-original` (PDF), with prefetch on tab hover/focus.
- `NextAction`: approvals link goes to the matter-filtered approvals.

### Overview (`matter/overview.tsx`)
- Drop the 5-stat row or reduce to 3 linked stats (High priority, Needs judgment, Scope reviewed).
- Hide any section with nothing in it (Approvals waiting, Coming up, What changed).
- Matter brief: one paragraph with "Open" into the Inspector, not a page change.

### Documents (`matter/documents-tab.tsx`)
- View toggle `List · Folders · Map` (Map = current graph canvas).
- Document opens in the Inspector; title morphs from the row into the Inspector header.

### Issues (`matter/issues-tab.tsx`, `issue-panel.tsx`)
- Issue opens in the docked Inspector; register stays visible and the selected row stays highlighted; `j/k` move selection and the Inspector follows (Linear peek model).

### Lisa (`matter/lisa-tab.tsx`, `lisa-composer.tsx`)
- Browser task cards inline in the thread; "Watch" opens a docked live pane (`browser/live-view.tsx`) to the right of the thread, with "Take over" in the pane header.
- Streaming answer: new message enters with fade + 4px rise; citations appear as they verify (chip fades from muted to primary), no layout jump.

### Approvals (`app/(os)/approvals/page.tsx`, `components/os/approvals/*`)
- Visible segmented filter: `Waiting · Proposed updates · Decided`, replacing the hidden `?tab=proposals`.
- Inbox-style keys: `j/k`, Enter, `a` approve (with the same confirm the button has), `r` return.
- `?matter=` filter with a "Back to matter" chip.
- Decided items: approve animates the row out (height collapse 180ms) and selection moves to the next item.

### Inbox (`app/(os)/inbox/page.tsx`)
- Already the reference for list/detail. Only add motion (row exit on archive, detail crossfade on selection) and the shared Inspector for linked matters.

### Calendar (`app/(os)/calendar/page.tsx`)
- Phase 2: item sheet into the Inspector. Phase 3: Today Agenda becomes the default view; `/calendar` keeps the month grid.

### Library (`components/os/library/*`)
- Shared `TabBar`; three sheets into the Inspector.

### Browser (`app/(os)/browser/page.tsx`)
- Out of the sidebar. Page stays for personal web work.

### Work (`app/(os)/work/*`)
- `/work` deleted (redirect to `/matters`). `/work/[id]` becomes `/matters/[id]/work/[wp]` (3.4); the right rail (verification, versions, approval, exports) stays, sticky.

### Admin and Settings
- Admin out of the primary nav; shared `TabBar`; posture stats unchanged.
- Settings: no structural change; it is the target of the "connect" deep link and works.

### Primitives (`components/os/ui.tsx`, `app/globals.css`)
- Add `TabBar`, `FilterChips`, `Skeleton` (with delay and minimum duration), `InlineError`, `Inspector`.
- Fold `Btn` into `components/ui/button.tsx` variants.
- Type, radius and width tokens per 2.4, then an ESLint rule (`no-restricted-syntax` on `text-\[`, `rounded-\[`) to stop regressions.

---

## 5. Motion system

### 5.1 Tokens

Keep the existing names in `app/globals.css` and tighten the values. Mirror them in `lib/os/motion.ts` for `motion/react`.

| Token | Value | Use |
|---|---|---|
| `--dur-0` | 80ms | press feedback, checkbox, toggle thumb |
| `--dur-1` | 120ms | hover, focus ring, colour changes, number changes |
| `--dur-2` | 180ms | tab underline, popover, menu, tooltip, list item exit, crossfades |
| `--dur-3` | 240ms | Inspector and sheets in, dialog in, list item enter, route content in |
| `--dur-4` | 320ms | shared-element morph (matter open, document title into Inspector) |
| `--dur-5` | 480ms | orb to panel morph, first-paint reveals only |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` (existing) | everything that enters |
| `--ease-in` | `cubic-bezier(0.3, 0, 0.8, 0.15)` (M3 emphasized-accelerate) | everything that exits |
| `--ease-move` | `cubic-bezier(0.2, 0, 0, 1)` (M3 emphasized/standard) | things that move from A to B (morphs, underline, docking) |
| `--ease-glass` | `cubic-bezier(0.32, 0.72, 0, 1)` (existing) | sidebar width, Inspector dock width |
| spring `snappy` | `{ type: 'spring', stiffness: 420, damping: 34 }` | orb, drag release, palette open |
| spring `smooth` | `{ type: 'spring', stiffness: 260, damping: 32 }` | orb to panel morph |

Rules: exits are about 60% of the matching enter; nothing over 320ms blocks input; no bounce anywhere except the orb on drag release; movement distance 4 to 8px for reveals, never full-screen slides on desktop. These sit inside M3's short4 to medium2 band (200 to 300ms), which is the right range for a dense productivity app.

### 5.2 Implementation approach

- **View Transitions (React `<ViewTransition>`, Next 16.2 integration)** for anything that crosses a navigation: route content, matter open, tab switch, work product open. Enable `experimental.viewTransition: true` in `next.config.ts` (16.2.12 still documents the flag). Route navigations, `router.push` from voice and `startTransition` all trigger it; background realtime `setState` does not, which is exactly right (Lisa's live updates never cause page-level animation).
- **`motion/react`** for in-page physics: the orb, the tab underline (`layoutId`), list presence for realtime inserts and removals, the palette. Use `LazyMotion` + `m` with `domAnimation` (about 4.6kb + 15kb instead of 34kb), load `domMax` only in the voice chunk for drag and layout. Remove `framer-motion` from `package.json` once the legacy v3 chat is retired.
- **CSS only** for hovers, focus, skeleton shimmer.
- New files: `components/os/motion/route-transition.tsx`, `shared.tsx` (`SharedTitle`, `SharedDot`), `tab-panel.tsx`, `presence-list.tsx`; CSS in a `@layer motion` block in `globals.css`.

Constraints found in the code that the plan accounts for:
1. **A morph only forms if the destination renders in the same commit.** Our pages fetch after mount, so without a cache the matter header is a skeleton when the snapshot is taken and the title just fades. Hence the live-list cache (7.2) and seeding the header from shell data are prerequisites, not optimisations.
2. **`backdrop-filter` glass in snapshots.** The sidebar and the sticky bar are glass. Give them their own `view-transition-name` with `animation: none` so they are never part of the cross-fade (also anchors them, as the Next guide recommends for headers).
3. **Pointer events during a transition.** Set `::view-transition { pointer-events: none }` and keep route transitions at or under 240ms so a fast second click is never lost.

### 5.3 Transitions

| Moment | Spec |
|---|---|
| **Route change between sections** (Today to Matters) | Sidebar and orb anchored. Old page content fades out 120ms `--ease-in`; new fades in 200ms `--ease-out` with a 4px rise. No horizontal movement. The active sidebar pill slides to the new item (`layoutId="nav-active"`, 180ms `--ease-move`). |
| **Matter open from a list row** (Matters, Today, sidebar Recent) | Shared element: row title (`matter-title-<id>`) morphs into the serif page title, status dot (`matter-dot-<id>`) into the status bar dot, 320ms `--ease-move`, with a 3px blur at 30% to hide the font change (sans 16 to serif 32). The rest of the list fades out 120ms; header meta, chips and tabs fade in 200ms after 80ms. Back reverses it. From the sidebar, only the content fades (the sidebar item stays put). |
| **Tab switch** | Underline slides (`layoutId`, 180ms `--ease-move`). Panel crossfades 150ms (`ViewTransition key={tab} name="matter-panel"`), no rise, no remount of the last two tabs. Header and sticky bar never move. |
| **Inspector open** (issue, document, evidence) | Docked: content column narrows and the pane widens together, 240ms `--ease-glass`. Overlay: pane enters from 24px right with fade, 240ms; exits 160ms. The clicked row's title morphs into the Inspector header (`share="morph"`). Stack push: next card slides in 16px from the right over the previous one, 200ms; pop reverses. |
| **Work product open** | Row title morphs into the document title (`wp-title-<id>`), the paper surface fades in 200ms. |
| **Dialog / ⌘K** | Scale 0.98 to 1 + fade, 180ms `snappy`; exit 120ms fade only. |
| **List item enter** (Lisa adds an issue, an approval lands) | Height 0 to auto + fade, 240ms; then a background tint of `--run-soft` that decays over 1.2s, so "this just changed" is visible without a toast. Cap at 50 items; tables above that only get the tint, never layout animation. |
| **List item exit** (approved, archived) | Fade + height collapse 180ms `--ease-in`; neighbours close the gap with `layout` 180ms. |
| **Skeleton** | Appears only after 150ms of waiting; once shown, stays at least 300ms; crossfades to content 150ms. Static shimmer (one slow 1.6s sweep), not pulse. |
| **Numbers** (counts, scope %) | Crossfade old to new 120ms; no counting animations. |
| **Lisa orb states** | `ready`: static, one 4s breath only when idle on Today. `listening`: scale follows mic level, 1.00 to 1.06, smoothed 80ms. `thinking`: slow internal rotation 2.4s loop. `speaking`: scale follows output level. `muted`: desaturated, static. Orb to panel: one shared `layoutId="lisa"` so the orb grows into the panel (480ms `smooth` spring) instead of the current separate scale-out / scale-in. Panel to mini caption: same `layoutId`. |
| **Lisa acting on screen** | See 6.3. |
| **Reduced motion** | Replace the current "kill everything" rule. Keep opacity crossfades at 120ms (they carry meaning and are safe); remove every translate, scale, blur, layout and morph (shared elements become a plain crossfade); orb is a static disc with a colour per state; no list tints longer than 400ms; view transitions: `::view-transition-group(*) { animation-duration: 0s }` with the root crossfade kept at 120ms. Respect `prefers-reduced-transparency` (already done for glass). |

---

## 6. Voice-drivable UI

Lisa already navigates with `router.push` from `components/os/voice/lisa-pet.tsx` `runTool`. The weaknesses: route strings are hand-built in a dozen places, the tool reports success before the screen exists, the lawyer cannot see what Lisa is pointing at, and there is no way to stop her moving the screen.

### 6.1 One screen model

New `lib/os/screen.ts`:

```ts
export type Screen =
  | { page: 'today'; view?: 'needs' | 'agenda' }
  | { page: 'inbox'; id?: string; queue?: string }
  | { page: 'matters'; filter?: string }
  | { page: 'matter'; id: string; tab?: MatterTab; view?: string; inspect?: InspectRef[] }
  | { page: 'work'; matter: string; id: string }
  | { page: 'approvals'; id?: string; matter?: string; filter?: 'waiting' | 'proposed' | 'decided' }
  | { page: 'calendar' | 'library' | 'browser' | 'settings' | 'admin'; section?: string };

export function toUrl(s: Screen): string;      // the only place URLs are built
export function fromUrl(url: string): Screen;  // the only place URLs are parsed
```

The sidebar, ⌘K `PAGES`, context menus, `useCockpitNav`, every `href={/matters/...}` and the voice tool enums (`VOICE_PAGES`, `MATTER_TABS` in `lib/os/voice-tools.ts`) derive from it. That closes the current gap where voice cannot open Inbox, Calendar or Browser, and keeps old URLs working through `fromUrl` aliases.

### 6.2 Navigate and wait

`useScreenNav().go(screen, { by: 'lisa' | 'user' })` returns a promise that resolves when the destination has mounted **and** its primary data is loaded: each screen calls `useScreenReady(screenKey, ready)`. Voice tools await it (timeout 4s) and only then tell Lisa "Opened Documents, 24 files, the SPA is selected". This replaces `waitForForm` polling and the optimistic "Opened" message. Lisa tool calls pass `transitionTypes: ['lisa']`, so a navigation Lisa makes can animate slightly slower (route fade 240ms instead of 200ms) to be easier to follow.

### 6.3 Show Lisa's hands: the focus ring

- Every actionable entity rendering carries `data-entity="issue:<id>"` (rows, cards, tabs, buttons that a tool can press).
- A `LisaFocus` store (in `voice-bridge.tsx`) holds `{ entity, verb, label }`. Before a tool acts, it sets focus: the target scrolls into view (`block: 'center'`, smooth unless reduced motion), gets a 2px ring in Lisa's colour with a small caption chip ("Lisa: opening the SPA"), dwells 500ms, then the action runs. The ring fades 1.2s after.
- If the target is not on screen (a different tab), the tab itself gets the ring first, then the row.
- `aria-live="polite"` announces "Lisa opened Documents" for screen readers.
- **No synthetic mouse cursor.** OpenAI's agent and Claude in Chrome draw cursors because they act inside other people's DOMs; inside our own app we know the semantics, so highlighting the element itself is clearer and less theatrical. Copilot Vision "Highlights" is the closer precedent.

### 6.4 Follow mode and take over

- While a voice session is live, **Follow Lisa** is on by default: her navigations and focus rings drive the screen.
- If the lawyer scrolls, clicks or types anywhere outside the Lisa panel during a Lisa sequence, follow pauses and a pill appears at the top centre: "You're driving. Lisa will ask before moving the screen. **Follow Lisa**". The voice layer gets a silent `[screen]` note so Lisa asks ("Shall I open the plan?") instead of navigating. This is the "Take over / hand back" model from ChatGPT agent, applied to our own UI.
- A toggle in the voice panel header persists the preference (`localStorage`, per user).
- Replace the full-window blue glow (`agent-glow.tsx`) with a 2px top-edge line in Lisa's colour that is solid while she is acting, 40% while listening, and absent when idle. The focus ring and the line share the colour, so "blue means Lisa is touching this" is learned in one session.
- After a voice session ends, a chip "Back to where you were" returns to the screen the lawyer was on when it started.

### 6.5 Screen snapshots for Lisa

Each screen publishes a structured snapshot through `useScreenSnapshot()` (visible list ids and titles in order, selection, open Inspector stack). The existing `[screen]` context message sends it compactly, so "open the second one" or "the one from Thursday" resolve without a search round trip.

---

## 7. Performance

### 7.1 Budgets (p75, field data, desktop on firm networks; mobile in brackets)

| Metric | Budget | Basis |
|---|---|---|
| INP | **≤ 150ms** (≤ 200ms) | Core Web Vitals "good" is 200ms; a keyboard-first app should beat it |
| LCP, cold load of `/today` | **≤ 2.0s** (≤ 2.5s) | CWV good is 2.5s |
| CLS | **≤ 0.05** | Skeletons sized like content |
| Click to visible response on navigation | **≤ 100ms**: active state on the clicked item in the same frame, chrome and entity identity from cache by the next frame | RAIL "response" 100ms |
| Click to complete data on a revisit | **≤ 150ms** (served from cache, revalidated in background) | |
| Click to complete data, first visit | **≤ 400ms**, progress shown after 150ms | Doherty threshold (400ms) |
| Route transition duration | ≤ 240ms; morph ≤ 320ms | 5.1 |
| Frame budget during transitions | ≤ 10ms of script per frame; no layout animation on tables over 50 rows | RAIL animation |
| JS per route (gzip) | Shell ≤ 180KB; each page chunk ≤ 80KB; graph, PDF, review grid and live browser view lazy | |
| Realtime subscriptions per screen | ≤ 6 (Today has about 13 today) | |

### 7.2 Work to hit them

1. **Live-list cache.** Turn `useLiveList` and `useLiveRecord` into readers of a module-level store keyed by the existing `key` string (`collection|filter|sort|expand|limit`): return cached items immediately with `loading=false`, revalidate in the background, share one PocketBase subscription per key across components, keep entries 5 minutes after the last reader unmounts. About 150 lines; no new dependency. This alone makes Back and tab-revisits instant and is the prerequisite for morphs.
2. **Seed from the shell.** The cockpit header, Today greeting counts and the approvals list render from `ShellData` on the first frame.
3. **Fewer subscriptions on Today.** One server aggregate `GET /api/os/today` for the queue counts plus three subscriptions (issues needing judgment, approvals, plans), instead of eleven.
4. **Split the cockpit.** `next/dynamic` for the heavy tabs; prefetch the chunk on tab hover or focus, and when voice resolves a `navigate` to that tab.
5. **Prefetch on intent.** `router.prefetch` for matter rows on hover (desktop) and for the target of every Lisa navigation before the focus dwell, so the 500ms dwell hides the load.
6. **Instrument.** `useReportWebVitals` in `app/(os)/layout.tsx` to the existing analytics, plus a custom `nav-ready` mark from `useScreenReady`, so "route switch under 100ms perceived" is measured, not asserted.

---

## 8. Accessibility

- **Tabs.** The cockpit and Admin tab bars have no arrow-key support, no roving tabindex and no `aria-controls` (only Library has arrow keys). The shared `TabBar` fixes all three. Number keys 1 to 8 for matter tabs.
- **Route focus.** On every navigation, focus moves to the page `h1` (`tabIndex={-1}`) and `document.title` is set per page (only the cockpit sets it today), so screen readers announce the new page. When Lisa navigates, focus does **not** move (it would yank a keyboard user); the live region announces instead.
- **Minimum text 11px**, no half-pixel sizes; `text-muted-foreground/50` and `/70` on real values (the matter list zero-state minis, tab counts) fail 4.5:1. Use `muted-foreground` at full strength and lighter weight instead of opacity.
- **Targets.** WCAG 2.2 2.5.8: 24px minimum; the sidebar "New matter" plus (14px icon, 2px padding) and inline "More" toggles are under it.
- **Keyboard layer.** `?` shows the shortcut sheet; `g` then `t/m/a/i/l` for sections (Linear's model); `j/k` + Enter in every list; `[` collapses the sidebar; Esc closes the Inspector one level at a time; ⌘K everywhere; Alt+L voice.
- **Voice.** Captions already exist in the mini mode; make sure every Lisa action has a text equivalent in the panel log, and the focus ring is never the only signal.
- **Motion.** Reduced-motion spec in 5.3; the wordmark timer removal also removes the only auto-playing motion, which WCAG 2.2.2 (Pause, Stop, Hide) would otherwise require a control for.
- **Transparency and contrast.** Already handled for glass (`prefers-reduced-transparency`, `prefers-contrast`); extend the same fallback to the new top-edge Lisa line and the focus ring.

---

## 9. Mobile (390px and up)

Lawyers will use this on a phone for three things: approve, check what needs them, and talk to Lisa. Design for those, not for the review grid.

- **Bottom tab bar** replacing the hamburger: `Today · Matters · Lisa · Approvals · Inbox`. The orb docks into the centre slot instead of floating and dragging over content; tapping it starts voice, long-press opens the command palette. Safe-area insets.
- **Navigation is a stack** on mobile: matter open, work product open and Approvals detail use the directional slide (`transitionTypes: ['nav-forward' | 'nav-back']`, 60px offset, 240ms), which is the native expectation on a phone and is not used on desktop. Edge-swipe back is the browser's.
- **Matter tabs**: the first four visible in a scrolling segmented bar, the rest in a "More" sheet; sticky bar shrinks to name + status.
- **Inspector**: full-screen sheet with drag-to-dismiss (`vaul`).
- **Today**: Needs you and Agenda only; Since yesterday collapsed behind a row.
- **Review grid and graph**: read-only on phones with a "Open on desktop" note; do not try to make them work at 390px.
- **Approvals**: approve and return are full-width 48px buttons pinned to the bottom of the detail, with the consequence summary above.

---

## 10. Phased plan

Estimates are engineer-days for one senior front-end engineer working with Claude; they include tests and review, not QA on the pilot server.

### Phase 1: quick wins (one week, about 6.5 days)

| # | Change | Files | Days |
|---|---|---|---|
| 1 | Live-list cache with background revalidation and shared subscriptions | `lib/os/hooks.ts` | 1.0 |
| 2 | Enable view transitions; anchored sidebar; route crossfade; `pointer-events` guard; new reduced-motion block; drop top loader on OS routes | `next.config.ts`, `app/globals.css`, `app/(os)/layout.tsx`, `app/layout.tsx`, `shell/app-shell.tsx` | 0.75 |
| 3 | Seed cockpit header from shell data; matter title + dot shared elements from Matters and Today | `matter/cockpit.tsx`, `header.tsx`, `app/(os)/matters/page.tsx`, `today/sections.tsx` | 1.0 |
| 4 | Shared `TabBar` (roving tabindex, arrows, sliding underline); tab panel crossfade without remount; used by cockpit, Library, Admin | `components/os/ui.tsx`, `matter/cockpit.tsx`, `library/library.tsx`, `admin/governance-center.tsx` | 1.0 |
| 5 | Sidebar: remove wordmark timer and mic; Admin to user menu by role; add Inbox, Calendar, Browser to `PAGE_PATH` and ⌘K `PAGES` (bug fix) | `shell/sidebar.tsx`, `shell/command.tsx`, `voice/lisa-pet.tsx` | 0.5 |
| 6 | Today: remove `LisaPanel`; merge At a glance and Coming up into Agenda; hide empty sections | `app/(os)/today/page.tsx`, `today/*` | 0.75 |
| 7 | Delete `/work` list (redirect); Approvals: visible Proposed updates filter | `app/(os)/work/page.tsx`, `app/(os)/approvals/page.tsx` | 0.25 |
| 8 | `Skeleton` with 150ms delay / 300ms minimum; replace content spinners (keep in-button spinners) | `components/os/ui.tsx`, the 33 files with `animate-spin` | 0.75 |
| 9 | Lisa focus ring v1 for `navigate` and `open_document`; top-edge line replaces the glow | `voice/voice-bridge.tsx`, `voice/lisa-pet.tsx`, `voice/agent-glow.tsx` | 0.5 |

Exit check: open a matter from Matters and the title visibly travels into place; Back is instant with no skeleton; Lisa saying "open the documents tab" rings the tab before switching.

### Phase 2: structure (three weeks, about 14 days)

| Change | Days |
|---|---|
| `lib/os/screen.ts` screen model; migrate links, ⌘K, context menus, voice enums | 2.0 |
| Navigate-and-wait (`useScreenReady`), follow mode, take-over pill, "Back to where you were" | 2.0 |
| Inspector (docked at 1280px+, stack, URL state) replacing six sheets | 3.5 |
| Matter tabs 11 to 7/8: Graph into Documents, Browser into Lisa, Court conditional, aliases | 2.0 |
| `/work/[id]` to `/matters/[id]/work/[wp]` with redirect and morph | 1.0 |
| Split cockpit with `next/dynamic`; prefetch on hover and on Lisa intent; web-vitals instrumentation | 1.0 |
| Type, radius and width tokens; migrate arbitrary values; lint rule; fold `Btn` into `Button` | 2.0 |
| Realtime list presence (enter, exit, change tint) on Issues, Approvals, Inbox, Today | 0.5 |

### Phase 3: the single-app feel (three to four weeks, about 16 days)

| Change | Days |
|---|---|
| Today rebuilt around one ranked **Needs you** queue with keyboard triage; `/api/os/today` aggregate | 4.0 |
| Calendar folded into Today Agenda (Day / Week); `/calendar` keeps the month view | 2.0 |
| Mobile: bottom bar with docked orb, stack navigation with directional slides, mobile Approvals | 4.0 |
| Orb to panel `layoutId` morph; orb state animations tied to audio levels; `LazyMotion` split; remove `framer-motion` and the unused effect components | 1.5 |
| Screen snapshots for Lisa (`useScreenSnapshot`) and ordinal references ("the second one") | 1.5 |
| Keyboard layer (`g` sequences, `?` sheet, list keys everywhere) | 1.5 |
| Visual regression: Playwright screenshots of every screen on the synthetic Ashford Keane firm, light and dark, 390 / 1280 / 1680 widths | 1.5 |

Total: about 36 engineer-days across roughly eight weeks.

---

## 11. What not to do

- No horizontal page slides on desktop for lateral navigation. They read as a phone app and slow down a lawyer moving between Today and a matter twenty times an hour.
- No animated counters, typewriter text, sparkles or gradient shimmer on Lisa's output (`text-generate-effect` and friends stay deleted).
- No cursor puppetry for Lisa; highlight the element.
- No new animation library. `motion` and native view transitions cover everything above.
- No redesign of the marketing site in this plan; it is owner-curated.

---

## References

- Next.js 16.2 installed docs: `node_modules/next/dist/docs/01-app/02-guides/view-transitions.md`, `.../05-config/01-next-config-js/viewTransition.md`, `.../02-components/link.md` (`transitionTypes`, v16.2.0)
- Next.js view transitions guide: https://nextjs.org/docs/app/guides/view-transitions
- Same-document view transitions Baseline (Firefox 144): https://web.dev/blog/same-document-view-transitions-are-now-baseline-newly-available
- Motion layout animations: https://motion.dev/docs/react-layout-animations ; bundle size: https://motion.dev/docs/react-reduce-bundle-size
- Material 3 motion tokens: https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-motion.scss ; transition patterns: https://material.io/design/motion/the-motion-system.html
- Apple HIG motion: https://developer.apple.com/design/human-interface-guidelines/motion
- Harvey design approach: https://www.harvey.ai/en-US/blog/how-we-approach-design-at-harvey ; design system refresh: https://help.harvey.ai/release-notes/design-system-refresh
- Legora Tabular Review: https://support.legora.com/en/articles/270134-tabular-review
- Linear navigation and shortcuts: https://linear.app/enablement/guide/navigating-linear ; sync engine: https://linear.app/blog/scaling-the-linear-sync-engine ; redesign: https://linear.app/blog/how-we-redesigned-the-linear-ui
- ChatGPT agent take over: https://help.openai.com/en/articles/11752874-chatgpt-agent
- Claude in Chrome permissions: https://support.claude.com/en/articles/12902446-claude-in-chrome-permissions-guide
- Copilot Vision Highlights: https://blogs.windows.com/windowsexperience/2025/06/12/copilot-vision-on-windows-with-highlights-now-available-in-us/
- AG-UI protocol: https://docs.copilotkit.ai/ag-ui
- Figma follow / spotlight: https://help.figma.com/hc/en-us/articles/360040322673
- Core Web Vitals: https://web.dev/articles/vitals ; RAIL: https://web.dev/articles/rail ; Doherty threshold: https://lawsofux.com/doherty-threshold/
- Clio Legal Trends benchmarks: https://clio.com/resources/legal-trends/benchmarks/
- Netflix animation refresh (secondary source): https://www.whats-on-netflix.com/news/netflix-introduces-new-animations-in-tv-app-how-to-turn-them-off/
