# Phase 2 — from pitch demo to a product lawyers use for a month

Goal: after the pitch, real lawyers at design-partner firms sign in and use CouncilGPT on their own matters for ~a month and get value. **Real information only**: no fictional clients, deals or documents in the product. **Seamless A → Z.** **Few words**: labels over paragraphs, no explanatory copy where a lawyer already knows what to do. The UI must be best in class: load the `impeccable` skill (Skill tool, name `impeccable`) before designing, and read `C:\Users\thema\.claude\skills\liquid-glass-design\SKILL.md` for the Liquid Glass material. Use glass **only on chrome** (sidebar, top bars, command palette, sheets/popovers, floating toolbars) as a restrained translucent material over the warm paper background. Documents, tables and evidence stay crisp and opaque. Honour prefers-reduced-transparency and prefers-reduced-motion.

Read `docs/v5/UI-CONTRACT.md` first (stack, hooks, shared components, data model, rules). Additions:

## Shared server pieces (already built — use, don't fork)
- `lib/os/server.ts`
  - `requireUser(req)` accepts a normal PocketBase session token **or** an integration token `cgpt_…`, which resolves to the same user.
  - `requireMatter(req, matterId, {roles})` checks the matter boundary.
  - `audit({...})`, `handle(fn)`, `adminPb()`.
- `lib/os/tokens.ts`:
  - `issueToken(user, {name, kind:'personal'|'addin'|'oauth', days, client, scopes})` returns `{token, id, expires, prefix}`.
  - `userFromToken(raw)`, `revokeToken(id, userId)`.
  - `issueCode(userId, 'addin'|'oauth', data, minutes)` returns a one-time code.
  - `redeemCode(code, purpose)` returns `{user, data}` or null.
  - Collections: `api_tokens` (the owner can list/view their own), `pairing_codes`, `oauth_clients` (superuser only).
- `lib/os/engine.ts` has `quick(op, user, payload)`, which calls Lisa's synchronous quick API: `review | ask | redline | draft | email | playbook | search`. The contract is at the bottom of that file. Always authenticate first (`requireUser`/`requireMatter`) and pass `matter` when the lawyer picked one. The engine re-checks the matter's AI and residency policy and audits every call. It runs on the model gateway, is slow-ish (5–60 s), and needs no streaming. Show a calm, specific progress state ("Reading 14 pages…").
- The engine runs on http://127.0.0.1:8787 (already running). PocketBase is http://127.0.0.1:8091. The Next dev server is http://localhost:3100 and hot-reloads.

## Ownership (edit only your files)
- **A: Integrations.** Owns `app/api/mcp/**`, `app/.well-known/**`, `app/api/oauth/**`, `app/oauth/**`, `app/(os)/settings/**`, `components/os/settings/**`, `app/api/os/tokens/**`, `docs/v5/INTEGRATIONS.md`.
- **B: Office.** Owns `app/addin/**`, `app/addins/**` (manifest routes), `app/api/os/addin/**`, `components/os/addin/**`, `public/addins/**` (icons), `docs/v5/OFFICE.md`. Delete the old `public/word-addin/` (legacy v3).
- **C: Library and accounts.** Owns `app/(os)/library/**`, `components/os/library/**`, `app/api/os/library/**`, `app/setup/**`, `app/invite/**`, `app/api/os/people/**`, `components/os/admin/people.tsx`, plus a migration `infra/v5/pocketbase/pb_migrations/1790000500_library.js`. May edit `app/login/page.tsx` and `components/os/shell/sidebar.tsx` / `app-shell.tsx`, but only to add the Library nav item, gate demo accounts behind `NEXT_PUBLIC_DEMO_MODE === '1'`, and add a Settings link.
- A new migration goes in PocketBase via `docker compose -f docker-compose.v5.yml up -d --build pocketbase` (the data volume persists). Coordinate: only C adds a migration in this phase. A and B use the existing collections.
- Never run git. Never start or stop the engine or PocketBase except that PocketBase rebuild. Do not edit `lib/os/*` or `engine/**`; if you need a change there, describe it in your report.

## Browser testing
Use the claude-in-chrome tools. The Windows "Browser 1" is already selected for this session.
- Load the tools once with ToolSearch `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__form_input,mcp__claude-in-chrome__browser_batch,mcp__claude-in-chrome__read_console_messages,mcp__claude-in-chrome__tabs_close_mcp,mcp__claude-in-chrome__resize_window`.
- Create your **own** tab and close it when done.
- Sign in at http://localhost:3100/login as `j.smith@ashfordkeane.com` / `councilgpt-demo` (partner) or `m.chen@ashfordkeane.com` (admin). These accounts stay until real firm accounts replace them.
- If Chrome is unavailable, fall back to Playwright: `C:\Users\thema\AppData\Local\Temp\cgpt\qa\shots.mjs`.

## Real data only
The live matters are:
- **Project Helsinki — Heska** (`68rdcc2y0nwu5i0`): real SEC EDGAR exhibits.
- A second real deal, being loaded now.

The fictional "Meridian" matter will be removed. Do not reference Meridian in any new UI copy, placeholder or empty state. Use neutral real-world examples (e.g. "Change-of-control consents across the data room").
