# Phase 2.1 — Legora-neutral design foundation & app shell

**Date:** 2026-07-03
**Status:** Approved. First of five Phase-2 sub-projects (foundation → files drawer/viewer → tabular review → agent UI → editor).

## Goal

Move the app from the current "Apple HIG" look (bright blue accent, large radii, sidebar photos, hardcoded hex, no desktop breadcrumbs, no route skeletons) to a Legora-grade professional shell: flat warm-neutral surfaces, near-black text, hairline borders, one restrained deep-green accent, instant-feeling navigation. Later sub-projects inherit these tokens and shell primitives.

## Decisions (user-approved)

- **Visual direction:** full Legora-neutral. Sidebar photos removed.
- **Accent:** deep forest green, used sparingly (primary buttons, active nav, focus rings).
- **Shell scope:** everything — sidebar restructure, desktop breadcrumb top bar, ⌘K command palette, route `loading.tsx` skeletons, removal of global hover side-effects.
- **Approach:** token-first migration — rewrite the theme layer so all shadcn components inherit the look at once; no page-by-page dual-look period.

## Design

### 1. Design tokens (`app/globals.css`)

Replace the light/dark palettes with an OKLCH warm-neutral scale + forest green accent. Starting values (tunable during the visual pass, relationships are binding):

| Token | Light | Dark |
|---|---|---|
| `--background` | `oklch(0.99 0.002 95)` warm white | `oklch(0.185 0.004 95)` charcoal (NOT true black) |
| `--card` / `--popover` | `#ffffff` | `oklch(0.225 0.004 95)` |
| `--muted` / `--secondary` | `oklch(0.965 0.003 95)` | `oklch(0.26 0.004 95)` |
| `--border` / `--input` | `oklch(0.922 0.004 95)` | `oklch(1 0 0 / 8%)` |
| `--foreground` | `oklch(0.205 0.005 95)` | `oklch(0.93 0.003 95)` |
| `--muted-foreground` | `oklch(0.552 0.005 95)` | `oklch(0.68 0.004 95)` |
| `--primary` (forest green) | `oklch(0.42 0.09 155)` | `oklch(0.62 0.10 155)` |
| `--ring` | primary | primary |
| `--destructive` | `oklch(0.55 0.19 25)` | `oklch(0.62 0.19 25)` |

- `--radius: 0.5rem` (down from 0.75). Shadow scale collapses to two quiet levels: `--shadow-sm: 0 1px 2px rgb(0 0 0 / 0.04)`, `--shadow-md: 0 4px 12px rgb(0 0 0 / 0.08)`. Sidebar token set re-derived from the neutral scale.
- Chart palette re-tuned to muted variants; status colors (badges) desaturated.
- **Remove global element-selector side-effects:** the global `button:hover` lift/shadow, `a/button transition-all`, `tbody tr` / `thead th` global styling. Components own their hover states.
- **Consolidate markdown styling:** `.prose`, `.markdown-content`, and `[data-streamdown]` triplicate rules merge into one shared block (keep `.prose-legal` as a distinct legal-document mode).
- Fonts stay Geist Sans/Mono. Keep: custom scrollbars (thinned), dialog backdrop-blur (reduced), selection color (green-tinted), 44px mobile touch targets, streaming caret + activity-collapse keyframes, hljs themes.

### 2. Sidebar (`components/app-sidebar.tsx` + nav components)

Flat neutral surface (photos + scrim deleted). Structure top-to-bottom:

1. Logo row + collapse toggle.
2. **"+ Create new"** button → dropdown: New chat, New intake session, New tabular review, Upload files (each navigates to the right page/dialog for the active case; disabled without a case).
3. **Search** row → opens the ⌘K palette.
4. Case switcher, restyled compact (existing `case-switcher.tsx` component, re-skinned not rewritten).
5. Per-case nav (renamed): **Assistant**, **Files** (was Vault), **Tabular Reviews** (was Review), **Intake**. Flat list — the "Tools" collapsible group is removed. Active item: green text + soft neutral fill (Legora style), not a filled blue block.
6. Footer: Support link placeholder + `nav-user`.

Route paths do NOT change (`/vault`, `/review` URLs stay); only labels change.

### 3. Desktop top bar (`components/site-header.tsx`)

The header becomes visible on all breakpoints: slim (~48px) bar with a breadcrumb trail — `{Case name} / {Page}` and, on detail routes, `/ {Item title}`. A **right-hand action slot** implemented via a small React context (`HeaderActionsProvider` + `useHeaderActions(node)`): detail pages inject Share buttons / role badges; nothing injected → slot renders nothing. Mobile keeps the sidebar toggle behavior.

### 4. ⌘K command palette (new `components/command-palette.tsx`)

Global cmdk dialog mounted in the dashboard layout, opened by ⌘K / Ctrl-K or the sidebar Search row. Groups:
- **Pages** — Assistant, Files, Tabular Reviews, Intake for the active case.
- **Cases** — switch case (from `CaseProvider`'s case list).
- **Files** — fuzzy search the active case's `documents` collection by name (PB query, debounced ≥2 chars); selecting opens the existing preview drawer or the vault filtered view.
- **Actions** — New chat, New tabular review, New intake session, Upload files.

### 5. Loading & transitions

- `loading.tsx` for every dashboard route segment (assistant landing/thread, vault, review list/detail, intake list/detail) built from three shared skeleton primitives in `components/skeletons.tsx`: `ListGridSkeleton`, `TableSkeleton`, `ChatSkeleton`.
- The dashboard layout's blocking full-screen "Validating authentication..." text is replaced by the shell skeleton (sidebar + header frame with content skeleton) so the frame paints immediately.
- `nextjs-toploader` stays, re-colored to the green accent.

### 6. Shared page-shell primitives (new `components/page-shell.tsx`)

- `PageHeader`: title, optional description, actions area — replaces the hand-rolled `<h1>` blocks.
- `ListShell`: search input + responsive card grid + differentiated empty states ("none yet" with CTA vs "no search match").
Vault, Review list, and Intake list pages are refactored onto these two primitives in this sub-project (their internals — tables, dialogs — are untouched; that's sub-projects 2–3).

### 7. Out of scope

Files drawer + document viewer (2.2), tabular-review internals (2.3), assistant/agent chat internals (2.4), tiptap editor (2.5), mobile-specific redesign beyond what the token change gives for free.

## Verification

- `bunx tsc --noEmit`, `bun run lint`, root vitest suite still green.
- Live visual pass: run the dev server, screenshot every main page (assistant landing, chat thread, vault, review list + detail, intake list + detail) in light AND dark via browser automation; fix regressions the re-theme causes (the global-selector removal is the risky part — hover/table styling on existing pages must be re-checked).
