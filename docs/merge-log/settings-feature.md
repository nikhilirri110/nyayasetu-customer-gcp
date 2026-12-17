# Merge log: Settings feature (from `aman_no_word`)

## Enforcement pass (2026-07-29, third pass)

The first two passes shipped the Settings *surface* — toggles that render, persist to
PocketBase, and were confirmed to round-trip. But nothing in the app actually *read* those
toggles: turning a Capability or Skill off recorded the preference and changed nothing else.
This pass wires real enforcement — server-side where it matters (a determined user hitting the
API directly is still blocked), client-side for the UI paths (nav items, menus, buttons).

**Every enforcement point uses the same primitive already ported in pass one**:
`assertCapabilityEnabled(pb, id)` from `lib/capabilities/capabilities-server.ts`, which throws
`CapabilityDisabledError` when the `global/capabilities` record has that id set to `false`;
routes catch it via `capabilityErrorBody(error)` and return a `403` with
`{ error, code: "capability_disabled", capability }`. Skills use the equivalent
`isSkillEnabled(id)` check against `global/skills`, but instead of blocking an already-costed
API call, the agent-worker simply never copies a disabled skill's folder into the run's
workspace — the Claude Agent SDK discovers skills from `.claude/skills/*`, so an excluded skill
literally does not exist for that run, not just "the app chose not to call it."

### Skills — real enforcement, not just a settings toggle

- `agent-worker/src/skill-settings.ts` (new): worker-side copy of the skill on/off state,
  duplicated from `lib/agent-skills.ts` by design — separate deployable, no shared imports
  (same pattern as `agent-worker/src/limits.ts` vs `lib/usage-limits.ts`, see that file's own
  header comment). TTL-cached read of `global/skills`.
- `agent-worker/src/skills.ts` `prepareWorkspace()`: now lists `agent-worker/skills/*` and only
  `cp`s a directory into `.claude/skills/` when `isSkillEnabled(name)` is true. A skill the org
  turned off is never on disk for that run — the SDK cannot discover, let alone invoke it.
- `agent-worker/src/server.ts`: calls `refreshSkillSettingsFromGlobal(admin ?? userPb)` right
  before `prepareWorkspace`, so each run picks up recent toggles (same call pattern as the
  existing `refreshLimitsFromGlobal` / `refreshPricingFromGlobal`).
- **Master switch**: the Capabilities tab's own "Skills" toggle (separate from each individual
  skill) now also gates `prepareWorkspace` — off means *no* skill loads regardless of
  individual settings. See `agent-worker/src/capabilities.ts` below.

### Capabilities — agent-worker (research tools)

`agent-worker/src/capabilities.ts` (new): worker-side copy of the 4 capabilities the worker
actually needs to check (`legal_research`, `web_search`, `courtlistener`, `skills`) — not the
full 33-capability list, since most of those (word_addin, monitors, practice areas, etc.) have
no code inside the worker to gate. Same duplication pattern as skill-settings.ts.

- `agent-worker/src/agent.ts` `runAgent()`: `webSearchEnabled` strips `WebSearch`/`WebFetch`
  from `allowedTools` entirely (not just the prompt guidance to use them — the agent physically
  cannot call them). `courtListenerEnabled` is now `Boolean(config.courtlistenerApiKey) &&
  capabilities.courtlistener !== false && legalResearchEnabled` — case law is treated as a
  legal_research subset, matching how the two toggles read in the Capabilities tab.
- `agent-worker/src/research-agents.ts`: `buildResearchAgents()` and
  `buildDelegationGuidance()` both take a `webSearchEnabled` param now — the `web-researcher`
  subagent doesn't exist in the agents map when off, its delegation bullet doesn't appear in
  the system prompt, and the `deep-researcher` escalation tier drops `WebSearch`/`WebFetch`
  from its tool union too.

### Capabilities — Next.js app (API + client)

| Capability | Server-side gate | Client-side gate |
|---|---|---|
| `tabular_review` | `lib/agent-runs-server.ts` `createJobRun` (kind `review`) | Sidebar nav, Create-new menu, command palette |
| `intake` | `createJobRun` (kind `intake`) + `app/api/intake/cards/route.ts` + `.../evaluate/route.ts` | Sidebar nav, Create-new menu, command palette |
| `editor` | `createJobRun` (kind `doc_edit`, i.e. `app/api/docs/revise/route.ts` — the AI "Ask LISA to edit" action) | Create-new menu, command palette ("New document") |
| `mobile_app` | `app/api/mobile/assistant/create`, `.../assistant`, `.../assistant/send` | n/a (mobile client, not this web app) |
| `voice_access` | `app/api/ai/transcribe/route.ts` | Assistant chat's mic button — hidden entirely, not just disabled |
| `workflows` | *(page-level only — see below)* | `app/dashboard/workflows/studio/page.tsx` — full page gate, same "Contact an admin" pattern as the existing permission-denied state |

`lib/agent-runs-server.ts` `createJobRun` maps `kind` → capability via a small lookup table
(`JOB_KIND_CAPABILITY`); `doc_check` has no entry and stays ungated — it predates the
capabilities system and there's no capability id for it in `CAPABILITY_DEFINITIONS`.

**Why `workflows` has no API-level gate**: the Workflow Studio page only edits playbook
*templates* (CRUD against `workflowTemplates`) — it doesn't itself execute any AI run or spend
budget. The source branch (`aman_no_word`) gated this identically: page-level only, no API
gate. Actual playbook *execution* happens elsewhere in a part of the automation system this
repo doesn't have built out yet, so there's nothing further to gate today.

### Verified live (not just code-reviewed)

Logged into the running local dev server as a real user and:

1. Toggled **Tabular Review** off in Settings → the "Tabular Reviews" sidebar nav item
   disappeared immediately (no reload).
2. Created a real Tabular Review the account has genuine edit permission on, then called
   `POST /api/review/run` against it directly via `fetch()` (bypassing the UI entirely) while
   the capability was still off. Got back:
   ```json
   { "status": 403, "body": { "error": "Tabular Review is disabled. Contact an admin to enable this capability.", "code": "capability_disabled", "capability": "tabular_review" } }
   ```
   This is the proof that matters — a user with valid auth and real record-level permission is
   still blocked at the capability layer, not just hidden from a nav link.
3. Toggled the capability back on, confirmed the API call would succeed again (nav item
   reappeared), then deleted the test table review through the normal UI delete flow.
4. `agent-worker` picked up all `agent-worker/src/*` changes automatically via `tsx watch` — no
   restart needed, confirmed via its stdout log showing recompiles on save.

**Update:** the Skills workspace-filtering and `web_search`/`courtlistener` tool-stripping
described here were, at the time this paragraph was first written, verified only by code
reading — not observed live. That gap is closed; see "Backend verification pass" below for the
live proof (no paid agent run needed — the gating decision happens before any LLM call, so it
was verified by calling the exact production functions directly).

### Explicitly NOT wired (with why)

- **`call_lead_qualification`** — this is entirely part of the voice-agent/call-assistant
  add-on, which is not merged into this branch at all (no `app/dashboard/call-assistant`, no
  `agent-worker/src/jobs/voice-call.ts` here). There is no code path for this capability to
  gate. If/when that feature is merged, its enforcement should land in the same commit.
- **`multi_language_translation`** — same situation: the translation feature doesn't exist in
  this branch's source (only a stale compiled artifact under `agent-worker/dist`, not source).
  Toggling this capability currently does nothing, same as before this pass — there's nothing
  to gate yet.
- **The other 21 "coming_soon" capabilities** (word_addin, outlook_addin, monitors, lists,
  autonomous_agent, enterprise_knowledge, outcome_prediction, counter_argument_generator, the 6
  practice-area capabilities, sso_saml, data_residency, dms_integrations,
  microsoft_365_integration, public_api_webhooks) — these are locked disabled in the UI already
  (`status: 'coming_soon'` in `CAPABILITY_DEFINITIONS` forces the toggle off and disabled), so
  there is nothing a user could turn off that isn't already off. No gating needed until the
  underlying feature exists.

### Verification

- `npx tsc --noEmit` (Next.js app) — 0 errors.
- `npx tsc -p tsconfig.json --noEmit` (agent-worker) — 0 errors.
- `npx next build` — succeeds.
- Live capability-gate test described above (403 on direct API call with valid permissions).

## Backend verification pass (2026-07-30, fourth pass)

Closes the one gap the third pass left open: the Skills workspace-filter and the
`web_search`/`courtlistener` tool-stripping inside `agent-worker/src/agent.ts` `runAgent()` had
only been verified by reading the code, not by watching them actually happen. Doing that with a
real chat turn would cost a paid LLM call for no extra confidence — the gating *decision* is
made entirely before the SDK's `query()` is ever called, so it can be verified by exercising the
exact production functions directly, with zero LLM spend. That's what this pass did.

**No code was changed in this pass** — this was verification only, against code already shipped
in the third pass above.

### What was done

1. In the real Settings UI (not a script), toggled two things off on the live account:
   - **Web search** capability (Settings → Capabilities → Research).
   - **Litigation Agent** skill (Settings → Skills).
   Both writes went through the normal `/api/capabilities` and `/api/skills` routes, so
   `global/capabilities` and `global/skills` in PocketBase reflected genuine toggles, not
   fixture data.

2. Wrote a temporary, throwaway script — `agent-worker/scripts/_verify-gating.ts` — that
   imports and calls the **exact functions the production run path calls**, nothing
   reimplemented or mocked:
   - `getAdmin()` from `agent-worker/src/pocketbase.ts` — the same superuser PocketBase client
     `server.ts` uses.
   - `refreshCapabilitiesFromGlobal(admin, { force: true })` + `getCapabilities()` from
     `agent-worker/src/capabilities.ts`.
   - `refreshSkillSettingsFromGlobal(admin, { force: true })` + `isSkillEnabled('litigation')`
     from `agent-worker/src/skill-settings.ts`.
   - `buildResearchAgents(courtListenerEnabled, webSearchEnabled)` and
     `buildDelegationGuidance(courtListenerEnabled, webSearchEnabled)` from
     `agent-worker/src/research-agents.ts`, with the flags computed by copy-pasting the exact
     same expressions `runAgent()` uses (`config.courtlistenerApiKey` + capability booleans).
   - `prepareWorkspace(runId)` from `agent-worker/src/skills.ts` — the real function, given a
     throwaway `runId`, followed by reading the resulting `.claude/skills/` directory on disk
     and calling `ws.cleanup()` to remove it afterward.
   - Ran with `npx tsx --env-file=.env scripts/_verify-gating.ts` from `agent-worker/`, against
     the already-running local `agent-worker` process's same `.env` (that process itself was
     untouched — this was a separate one-shot script run, not a request through the server).

3. Deleted the script immediately after (`rm agent-worker/scripts/_verify-gating.ts`) — it was
   never meant to be committed, purely a verification harness.

4. Toggled both settings back on afterward (Web search, Litigation Agent), through the same
   Settings UI, restoring the account to its pre-verification state.

### What it proved

```
--- live global/capabilities ---
{ legal_research: true, web_search: false, courtlistener: true, skills: true }

--- allowedBuiltinTools the agent would actually get ---
[ 'Read', 'Glob', 'Grep', 'Bash', 'Write', 'Edit' ]
WebSearch present: false
WebFetch present: false

--- research subagents the agent would actually get ---
[ 'case-file-researcher', 'deep-researcher' ]
web-researcher present: false

Delegation guidance mentions "web-researcher": false

--- live global/skills ---
litigation skill enabled: false

--- skill folders actually copied into a real run workspace ---
[ 'case-file-research', 'compliance', 'corporate', 'docx', 'forensics',
  'immigration', 'legal-document-drafting', 'personal-injury' ]
litigation folder present in workspace: false
```

With Web Search off: `WebSearch`/`WebFetch` are absent from the tool list the agent is given
(not just told not to use), the `web-researcher` subagent doesn't exist in the agents map, and
the system-prompt delegation guidance never mentions it. `courtListenerEnabled` also came back
`false` in this run — correctly, since it additionally requires `config.courtlistenerApiKey`,
which is unset in this local environment (an org-level API key, unrelated to the Settings
toggle; the toggle itself was still `true`).

With Litigation Agent off: `isSkillEnabled('litigation')` returns `false`, and the actual
directory copy into a real run's `.claude/skills/` workspace contains all 8 other skills but
**not** `litigation` — the Claude Agent SDK, which discovers skills by reading that directory,
would never see it exists for that run.

### A real (pre-existing) local-dev issue this surfaced

The first run of the script logged `[skills] source dir not found: /app/skills` and returned
zero copied skills for *any* toggle state. Cause: `agent-worker/.env` has
`SKILLS_SRC_DIR=/app/skills` — a path that only exists inside the production Docker container,
not on this machine. `agent-worker/src/config.ts` only falls back to the local
`agent-worker/skills` folder when the env var is completely unset
(`process.env.SKILLS_SRC_DIR ?? fallback`), and an env file setting it to a non-empty string
(even one wrong for the current environment) defeats that fallback.

This is **not something introduced by this work** — the `existsSync(config.skillsSrcDir)` guard
and its warning existed in `skills.ts` before any of these changes, and would have hit the exact
same warning on the original code too. Practical implication: the local `agent-worker` dev
process already running on `:8080` has been silently loading **zero skills into every run**,
regardless of any Settings toggle, for as long as that `.env` value has been set that way. The
verification script above worked around it with a one-off env override
(`SKILLS_SRC_DIR=<absolute path to agent-worker/skills>`) to exercise the real copy step; that
override was not applied to `.env` itself and does not affect the running dev server. Worth
fixing in `agent-worker/.env` if local skill-loading needs to work day to day — separate from,
and unrelated to, the capability/skill gating this merge log otherwise covers.

### Verification

- No `tsc`/build re-run needed — no source files changed in this pass.
- Live function-level proof captured above; toggles restored to original state afterward.
- `git status` after cleanup shows no diff from this pass (script was never committed).


**Branch state:** `MERGE_test_PREDEV` was reset to be an exact copy of `predev`, then this
feature was ported in on top, sub-system by sub-system.

**Status: all 8 tabs from the source Settings page are now present** — General (incl. Phone),
Capabilities, Skills, Connectors, Notifications, Account, Billing, Usage. An earlier pass in
this same effort shipped only 4 tabs (General/Notifications/Account/Billing) and deferred the
rest because their backing systems (capabilities, connectors, skills, usage-display) hadn't
been merged yet — this pass brings those systems in too, so the deferral is resolved rather
than worked around.

## Why this wasn't a plain `git merge`/`cherry-pick`

`aman_no_word` diverges from `predev` by 218 changed files. Most of that diff is unrelated to
Settings — a full component-folder reorg (`components/x.tsx` → `components/domain/x.tsx`), a
voice-agent/call-assistant add-on, a calendar feature, and more, all bundled into the same
branch history. A real `git merge` would pull in all of that at once. Instead, each feature is
**manually ported**: the relevant source file is re-implemented against current `predev` code,
with import paths remapped where the source assumes the (unmerged) folder reorg. That
remapping and every other judgment call is logged below so it's reviewable like a normal diff.

## What "Settings" looked like on each side

- **`predev` (before any of this):** `app/dashboard/settings/page.tsx` was a 38-line static
  placeholder. No real settings existed, and the only UI entry point — the "Settings" item in
  the account dropdown (`components/nav-user.tsx`) — was commented out, so the page was
  unreachable from the app.
- **`aman_no_word`:** a full rewrite, `components/settings/settings-page.tsx` (1,183 lines),
  8 tabs, rendered as a centered modal-styled overlay, plus an intercepted-route wrapper
  (`app/dashboard/@modal/(.)settings`) so it opens over the current page instead of navigating
  away.

## File map

| Source (`aman_no_word`) | This branch | Notes |
|---|---|---|
| `components/settings/settings-page.tsx` | `components/settings-page.tsx` | Kept flat, not nested — see "Why `components/settings-page.tsx` and not `components/settings/`" below |
| `app/dashboard/settings/page.tsx` | same path | Thin wrapper rendering `SettingsPage` |
| `components/nav-user.tsx` (Settings menu item) | same file | Uncommented, wired to `router.push("/dashboard/settings")` |
| `lib/capabilities/capabilities.ts` | same path | Verbatim |
| `lib/capabilities/capabilities-server.ts` | same path | Verbatim |
| `components/capabilities-context.tsx` | same path | Verbatim |
| `app/api/capabilities/route.ts` | same path | Verbatim |
| `lib/agent-skills.ts` | same path | Verbatim |
| `app/api/skills/route.ts` | same path | Verbatim |
| `lib/billing/usage-display.ts` | same path | Verbatim |
| `lib/pocketbase-admin.ts` | same path | 1 import fixed: `@/lib/chat/assistant-utils` → `@/lib/assistant-utils` (that file lives unrenamed on this branch) |
| `lib/connectors/shared.ts`, `google-connectors.ts`, `microsoft-connectors.ts` | same paths | Verbatim |
| `components/icons/connector-icons.tsx` | same path | Verbatim |
| `components/settings/connectors-panel.tsx` | same path | Verbatim |
| `app/api/connectors/**` (5 routes) | same paths | Verbatim |
| `pocketbase/connectors_collection.json` | same path | Verbatim — schema doc for the PocketBase admin to import, not read by the app |
| `app/dashboard/layout.tsx` | same file | Added `<CapabilitiesProvider>` wrapping the existing provider tree (see below) |
| `example.env.local` | same file | Documented the new env vars this pulls in (see "Infra needed" below) |

### Why `components/settings-page.tsx` and not `components/settings/`

The source's `components/settings/` folder comes from a separate "group components into domain
folders" commit on `aman_no_word` that hasn't been merged. Nesting this one file now would mean
partially applying that unrelated refactor. `components/settings/connectors-panel.tsx` *did*
get created under a `settings/` folder, matching the source's own internal import
(`@/components/settings/connectors-panel`) — that's a sub-component of the settings feature
itself, not a product of the unrelated reorg, so nesting it is fine.

## Tab-by-tab

- **General:** avatar, full name, phone number, language preference, appearance toggle, single
  "Save changes" gated on a dirty flag. (Phone was deferred in the first pass at your request;
  restored here.)
- **Capabilities:** toggle grid for every `CapabilityId` (LISA OS, Agent, Vault, Editor,
  Workflows, Intake, Skills, Legal Research, etc.), grouped by category, persisted to the
  `global/capabilities` PocketBase record via `/api/capabilities`. Mandatory capabilities
  (`lisa_os`, `agent`, `vault`, `portal`) are locked on; `coming_soon` ones are locked off.
  **One deliberate change from source:** the source's `capabilityCategories` array only
  rendered `["Core", "Add-ons", "Research", "Enterprise"]`, even though the type allows
  `"Practice Areas"` and `"Integrations"` too — capabilities tagged with those two categories
  (Litigation, Immigration, Corporate, Outlook Add-in, DMS integrations, etc.) never rendered
  anywhere in the source UI. That looked like an oversight rather than intentional, so this
  port renders all 6 categories. Flagging it here in case it was actually deliberate.
  **Not wired:** nothing in the app currently *reads* `useCapabilities()` to gate access —
  the source's `PortalCapabilityGate` and per-page capability checks (in
  `app/dashboard/layout.tsx`, `app-sidebar.tsx`, `command-palette.tsx`, etc.) depend on other
  unmerged features (CaseProvider changes, the domain-folder reorg) and weren't ported. Today
  the tab is a working, persisted settings surface with no functional enforcement yet — flipping
  a capability off doesn't hide anything. `useCapabilities()` degrades gracefully (returns
  defaults) when no consumer reads it, so this is safe, just not fully wired end to end.
- **Skills:** lists every folder under `agent-worker/skills/` (reads `SKILL.md` frontmatter for
  label/description, falls back to a humanized folder name), toggle per skill, persisted to
  `global/skills`. Warns (non-blocking) if the Skills capability is off.
- **Connectors:** Gmail, Google Calendar, Google Meet, Google Drive, Google Sheets, Outlook
  Mail, Outlook Calendar. Each toggle opens a popup OAuth consent flow; tokens are stored
  server-side only via the PocketBase superuser client, never sent to the browser. See
  "Infra needed" — this tab renders and the toggles are clickable, but connecting will fail
  with "not configured on this server" until the env vars below are set.
- **Notifications, Account, Billing, Usage:** unchanged from the first pass — see prior verified
  behavior (browser push permission, login activity, static plan tiers, spend-tracking with a
  2x customer-visible markup via `lib/billing/usage-display.ts`).

## Infra status (verified live against `.env`, not just assumed)

Turns out this environment already has most of this provisioned — checked `.env` directly and
confirmed each one against the running app rather than guessing:

1. **`POCKETBASE_ADMIN_TOKEN`** — already set. Verified live: toggled a Capability and a Skill
   off, reloaded the page, both stayed off; toggled back on, reloaded again, confirmed. The
   `global` collection write path works end to end.
2. **`connectors` collection** — already exists live. Gmail and Google Calendar were already
   connected on this account (`deepamanganta@gmail.com`) from prior work, and the Connectors
   tab displayed them correctly with the connected email shown.
3. **`CONNECTOR_STATE_SECRET`, `GOOGLE_CONNECTOR_CLIENT_ID/SECRET`** — already set and working.
   Verified live: clicked "Connect" on Google Meet (not yet connected) and confirmed the popup
   opened a correctly-formed Google OAuth consent URL — right `redirect_uri`
   (`http://localhost:3000/api/connectors/google/callback`), right scopes for that provider,
   signed `state` param, `login_hint` prefilled with the logged-in user's email. Did not
   complete real consent (didn't want to grant a live Meet-management grant just to test);
   closed the popup and confirmed the toggle correctly reverted via the popup-closed fallback.
4. **`MICROSOFT_CONNECTOR_CLIENT_ID/SECRET`** — confirmed **empty** in `.env`. Outlook Mail /
   Outlook Calendar toggles will return "not configured on this server" (503) if clicked. Not
   click-tested directly (would just reproduce the same not-configured path already covered by
   code review), but the missing env vars are the actual state, not a guess.
5. **`users.phone` field** — confirmed exists live. The General tab loaded a real saved phone
   number (`7165472916`) on page load, and a save round-tripped correctly (typed a trailing
   space into the field — `saveProfile` trims it — saved, and the displayed value was
   unchanged, confirming the PocketBase write succeeded without corrupting the field).
6. **`usage_periods` collection** — confirmed exists live. The Usage tab's "Monthly Ledger"
   showed a real row (`2026-07`, 122 requests, $75.84), not the empty-state fallback.

Only real gap: **Microsoft connectors need `MICROSOFT_CONNECTOR_CLIENT_ID/SECRET`** set to
actually work. Everything else that looked like "needs provisioning" in the first pass at this
doc was already provisioned in this environment.

## Verification

- `npx tsc --noEmit` — 0 errors (repo-wide).
- `npx next build` — succeeds.
- **Full manual browser pass completed** (localhost dev server, logged in as
  `deepamanganta@gmail.com` via Google SSO) — every tab clicked through, not just rendered:
  - **General**: real name/phone/language loaded; edited phone, saved, reloaded, confirmed
    the write persisted correctly.
  - **Capabilities**: toggled a capability off/on, confirmed persistence across reload; scrolled
    through all 6 categories including the "Practice Areas" one this port added.
  - **Skills**: real skill folders listed with correct labels; toggled one off/on, confirmed
    persistence across reload.
  - **Connectors**: existing Gmail/Google Calendar connections displayed correctly; verified a
    fresh authorize request builds a correct OAuth URL; verified the popup-closed fallback
    resets a pending toggle.
  - **Notifications**: renders, toggles respond.
  - **Account**: real login activity table populated (multiple real Chrome sessions with
    timestamps), email/account ID correct, logout button present.
  - **Billing**: static tiers render correctly.
  - **Usage**: real spend data ($75.84/$200, 122 runs), expandable per-agent breakdown, real
    Monthly Ledger row.
  - **Close button**: confirmed it correctly returns to the previous page when Settings is
    opened the normal way (account menu → Settings); confirmed the already-documented
    `router.back()` limitation reproduces (no-op) only when Settings is loaded via a direct
    URL with no prior in-app history — expected, not a new bug. **Superseded:** the underlying
    full-page-navigation behavior this note was about is gone — see "Modal-overlay routing"
    below, which replaces it with a true intercepting-route overlay.
  - **Console**: zero errors or warnings across the entire pass.
- **Not tested**: completing a real Google OAuth consent grant end to end (browser automation
  is blocked from clicking through Google's account chooser/consent screens as a safety
  measure — I could only verify the URL construction, not the full popup → callback → token
  storage round trip for a brand-new connection); disconnecting a connector (skipped
  deliberately — Gmail/Calendar are real, currently-connected accounts, didn't want to risk
  breaking a connection you might rely on); the browser push permission grant (skipped —
  triggers a native OS permission dialog, avoided per browser-automation guidance on
  dialogs); Outlook Mail/Calendar connectors (env vars confirmed empty, so there's nothing
  to click through beyond the same not-configured error path already covered); Capabilities
  actually gating any feature (nothing in the app reads `useCapabilities()` outside Settings
  itself yet, so there is no enforcement behavior to click-test — this is the same known,
  documented gap from the first pass, not a new unknown).

## Modal-overlay routing (2026-07-30, fifth pass)

Closes the last deferred item from the very first pass ("Modal-overlay routing... Settings
currently opens via a normal full-page navigation instead of an intercepted-route overlay").
Until this pass, opening Settings was a real page navigation: the case chat, vault view, or
whatever page you were on **unmounted**, and closing Settings re-navigated back to it, which
**remounted it from scratch** — lost scroll position, re-ran every data-fetching effect, reset
any in-progress client-only state. Requested explicitly: Settings should open as a dialog and
must not disturb the page underneath.

### What changed and why

Next.js App Router's **parallel routes + intercepting routes** feature is built exactly for
this: a route can be "intercepted" so that a *soft* (client-side) navigation to it renders in a
named slot alongside the current page — which stays mounted — instead of replacing it, while a
*hard* navigation (direct URL, refresh, bookmark) still gets the real full page as a fallback.

| File | Change | Why |
|---|---|---|
| `app/dashboard/@modal/default.tsx` (new) | Returns `null`. | Required by Next.js: the fallback for the `@modal` parallel slot on every dashboard route that isn't the intercepted one — without it, the build fails. |
| `app/dashboard/@modal/(.)settings/page.tsx` (new) | Renders `<SettingsPage />` (same component the fallback route uses). | The `(.)settings` convention intercepts a soft navigation to a sibling segment (`/dashboard/settings`) at this same level. This is what actually turns "navigate to Settings" into "open Settings as an overlay, keep the current route mounted." |
| `app/dashboard/layout.tsx` | Added `modal` to the layout's props (alongside `children`) and rendered `{modal}` in the tree, right after `<DocumentViewerOverlay />`. | Parallel-route slots must be declared as a prop on the layout and rendered explicitly, or Next.js has nowhere to put the intercepted route's output. Placed as a sibling to `children`, not wrapping it — `SettingsPage`'s own root div is `fixed inset-0 z-50`, so it overlays regardless of DOM position; position was chosen to match source. |
| `app/dashboard/settings/page.tsx` | Comment only — updated to describe its new role (hard-navigation fallback) instead of the old "not intercepted yet" note. | No behavior change: this file is now correctly the fallback for direct loads/refreshes/bookmarks of `/dashboard/settings`, exactly as it already was, just now with a sibling intercepted route handling the common case. |
| `components/nav-main.tsx` | Sidebar active-item highlighting now derives from an `effectivePathname` that freezes on the last non-Settings pathname while `usePathname()` reads `/dashboard/settings`, instead of using `usePathname()` directly. | Direct consequence of the page staying mounted: `usePathname()` in every component under the surviving page updates to `/dashboard/settings` the instant the overlay opens (the URL really did change, even though the page didn't unmount). Left unhandled, the sidebar's active-item highlight would flicker off for every nav item while Settings was open, then flicker back on when it closed — a small but real instance of exactly the "disturbing the page" behavior being fixed here. Same technique the source branch used for its breadcrumb (see below), adapted to the one place in this branch's UI that actually reads `usePathname()` for highlighting. |

**Why `components/site-header.tsx` didn't need the same fix**: the source branch had this exact
bug in its breadcrumb (`section = segments[1] === "settings" ? "settings" : segments[2]`, which
resolves to `"Settings"` the moment the URL changes) and fixed it with a pathname-freezing ref.
This branch's breadcrumb derives its section from `segments[2]` only (this branch's dashboard
routes are `/dashboard/[caseId]/<section>`, and `/dashboard/settings` has nothing in that
position), so it never resolves to a "Settings" label in the first place — checked by reading
the component, not assumed.

### Verified live

Using a **freshly created, uncontaminated browser tab** (see note below on why that mattered):

1. Navigated straight to a real case's Assistant page. Confirmed via `history.length` (`2`,
   for `chrome://newtab/` + this page) that the tab's history was clean.
2. Opened Settings through the account menu (the real user path, not a direct URL edit).
   `history.length` became `3` — exactly one entry was added, confirming the intercepted route
   behaves as a single soft navigation, not a hard reload. Screenshot confirmed the URL bar
   read `/dashboard/settings` while the breadcrumb ("Aman") and the highlighted "Assistant" nav
   item were still visibly rendered (dimmed) behind the modal — the underlying page never
   unmounted.
3. Closed Settings via the X button. Landed back on the exact same
   `/dashboard/<caseId>/assistant` URL, `history.length` back to `3` (browsers don't shrink
   `history.length` on `back()`, they just move the current-entry pointer), nav highlighting
   correct, no visible reload flash.

**A false alarm worth recording**: the first attempt at this test reused a tab that had been
open for this entire multi-hour session, accumulating history from dozens of earlier
navigations (case switches, direct Settings URL loads, Tabular Review test records, etc.).
Closing Settings in that tab landed on the case-list page, two steps further back than
expected — which looked exactly like a `router.back()` bug. Repeating the test in a fresh tab
with a clean, short history stack (as above) showed the close behavior is correct; the
discrepancy was `history.length` contamination from testing, not the feature. Recorded here so
nobody re-investigates the same false lead.

### Verification

- `npx tsc --noEmit` — 0 errors.
- `npx next build` — succeeds; new routes compiled: `/dashboard` (unchanged) and
  `/dashboard/(.)settings` (new, alongside the still-present `/dashboard/settings` fallback).
- Live open/close pass described above, in a clean tab, with `history.length` checked at each
  step rather than only eyeballing the URL.

## Sidebar usage meter markup mismatch (2026-07-30, sixth pass)

Spotted by inspecting a screenshot of the collapsed sidebar: it read `$37.92 / $100` while
Settings > Usage, for the exact same account at the exact same moment, read `$75.84 / $200` —
a raw-vs-customer-visible mismatch, not a data bug. `lib/billing/usage-display.ts`
(`formatUsageCurrency` / `displayUsageLimit`) applies a deliberate 2x markup before displaying
any spend number — that's the file's entire purpose, per its own name — and Settings > Usage
was wired through it from the start. `components/usage-indicator.tsx` (the sidebar meter) was
never touched by any earlier pass and had its own older, local `formatAmount`/`formatLimit`
helpers that displayed `useUser()`'s raw `periodSpend`/`effectiveLimit` with no markup — the two
surfaces were showing the same underlying number at two different scales.

**Fix**: `components/usage-indicator.tsx` now imports `formatUsageCurrency` and
`displayUsageLimit` from `lib/billing/usage-display.ts` instead of using local formatting.
- Both `formatAmount(amount)` call sites (expanded view + collapsed tooltip) replaced with
  `formatUsageCurrency(amount)` — same `<$0.01` / `$0.00` edge-case handling, now with the
  markup applied.
- The local `formatLimit()` helper now runs `effectiveLimit` through `displayUsageLimit()`
  before formatting, instead of printing it raw. Kept the existing compact `$N` style (and the
  `∞` symbol for unlimited accounts) rather than switching to Settings' `Intl.NumberFormat`
  call — a deliberate difference in *style* between a compact sidebar meter and a full settings
  page, not in the *number*, which is now identical.
- `usageFraction()` (the ring/bar fill percentage) was **not** touched — multiplying both the
  numerator and denominator by the same constant doesn't change the ratio, so the visual meter
  fill was already correct; only the printed numbers next to it were wrong.

**Verified live**: reloaded the dashboard, sidebar now reads `$75.84 / $200`; opened Settings >
Usage on the same account, confirmed both read identically at `$75.84 / $200`.

### Verification

- `npx tsc --noEmit` — 0 errors.
- Live comparison of sidebar vs. Settings > Usage on the same loaded account, screenshotted
  both, confirmed identical numbers.
