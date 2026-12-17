# Legora Foundation & App Shell Implementation Plan (Phase 2.1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Re-theme the app to a Legora-neutral design system (warm neutrals, forest-green accent) and upgrade the shell: restructured sidebar, desktop breadcrumb bar with action slot, ⌘K command palette, route loading skeletons, shared page-shell primitives.

**Architecture:** Token-first — rewrite the theme layer in `app/globals.css` so every shadcn component re-skins at once; then structural shell work in `components/` and route `loading.tsx` files. No route paths change; only labels and visuals.

**Tech Stack:** Next.js 16 app router, Tailwind v4 (`@theme inline` tokens), shadcn/ui + Radix, cmdk (`components/ui/command.tsx`), PocketBase client, lucide-react.

**Spec:** `docs/superpowers/specs/2026-07-03-legora-foundation-shell-design.md`

## Global Constraints

- Accent is **deep forest green**: light `oklch(0.42 0.09 155)`, dark `oklch(0.62 0.10 155)`. Used only for primary buttons, active nav, focus rings, selection tint.
- Neutral scale per the spec's token table (exact values in Task 1). Dark background is charcoal `oklch(0.185 0.004 95)` — never `#000`.
- `--radius: 0.5rem`.
- **Route paths do not change** (`/vault`, `/review` URLs stay); nav labels become “Files” and “Tabular Reviews”.
- App code: `@/` path alias, no `.js` import suffixes; client components need `"use client"`.
- Do not restyle page internals beyond what tasks specify — tabular review/intake/assistant internals are later sub-projects.
- After every task: `bunx tsc --noEmit` clean and `bun run lint` no new errors.
- Commit trailer on every commit:
  `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`
- These are visual tasks with no unit-test infrastructure for components (repo vitest covers lib logic only) — each task's verification is typecheck + the final visual pass (Task 8). Do not invent component tests.

---

### Task 1: Design tokens — Legora-neutral theme

**Files:**
- Modify: `app/globals.css` (token blocks at lines ~7–219, refinements block at ~1248–1345)
- Modify: `app/layout.tsx:51` (toploader color)

**Interfaces:**
- Produces: the CSS custom properties every later task styles against (`--primary` = forest green etc.). No API surface.

- [ ] **Step 1: Replace the `@theme inline` shadow scale (globals.css:48–57)**

```css
  /* Quiet elevation — hairline borders carry most separation */
  --shadow-input: 0px 1px 2px rgba(0, 0, 0, 0.04), 0px 0px 0px 1px rgba(0, 0, 0, 0.05);
  --shadow-sm: 0px 1px 2px rgba(0, 0, 0, 0.04);
  --shadow-md: 0px 4px 12px rgba(0, 0, 0, 0.08);
  --shadow-lg: 0px 8px 24px rgba(0, 0, 0, 0.10);
  --shadow-xl: 0px 12px 32px rgba(0, 0, 0, 0.12);
```
(Keep all five names — existing components reference them.)

- [ ] **Step 2: Replace the whole `:root` block (lines 60–122)**

```css
:root {
  /* Legora-neutral design system — light */
  --radius: 0.5rem;

  --background: oklch(0.99 0.002 95);      /* warm white */
  --foreground: oklch(0.205 0.005 95);     /* warm near-black */

  --card: #ffffff;
  --card-foreground: oklch(0.205 0.005 95);
  --popover: #ffffff;
  --popover-foreground: oklch(0.205 0.005 95);

  --primary: oklch(0.42 0.09 155);         /* deep forest green */
  --primary-foreground: #ffffff;

  --secondary: oklch(0.965 0.003 95);
  --secondary-foreground: oklch(0.205 0.005 95);
  --muted: oklch(0.965 0.003 95);
  --muted-foreground: oklch(0.552 0.005 95);
  --accent: oklch(0.955 0.004 120);        /* faint green-tinted hover fill */
  --accent-foreground: oklch(0.205 0.005 95);

  --destructive: oklch(0.55 0.19 25);

  --border: oklch(0.922 0.004 95);
  --input: oklch(0.922 0.004 95);
  --ring: oklch(0.42 0.09 155);

  /* Muted, professional chart palette */
  --chart-1: oklch(0.42 0.09 155);  /* green */
  --chart-2: oklch(0.55 0.10 250);  /* slate blue */
  --chart-3: oklch(0.70 0.12 70);   /* amber */
  --chart-4: oklch(0.55 0.12 300);  /* violet */
  --chart-5: oklch(0.55 0.15 25);   /* red */

  --sidebar: oklch(0.975 0.003 95);
  --sidebar-foreground: oklch(0.28 0.005 95);
  --sidebar-primary: oklch(0.42 0.09 155);
  --sidebar-primary-foreground: #ffffff;
  --sidebar-accent: oklch(0.94 0.004 110);
  --sidebar-accent-foreground: oklch(0.205 0.005 95);
  --sidebar-border: oklch(0.922 0.004 95);
  --sidebar-ring: oklch(0.42 0.09 155);
  --sidebar-muted: oklch(0.955 0.003 95);
  --sidebar-muted-foreground: oklch(0.552 0.005 95);
}
```

- [ ] **Step 3: Replace the whole `.dark` block (lines 124–184)**

```css
.dark {
  /* Legora-neutral design system — dark (charcoal, never true black) */
  --background: oklch(0.185 0.004 95);
  --foreground: oklch(0.93 0.003 95);

  --card: oklch(0.225 0.004 95);
  --card-foreground: oklch(0.93 0.003 95);
  --popover: oklch(0.225 0.004 95);
  --popover-foreground: oklch(0.93 0.003 95);

  --primary: oklch(0.62 0.10 155);
  --primary-foreground: oklch(0.16 0.02 155);

  --secondary: oklch(0.26 0.004 95);
  --secondary-foreground: oklch(0.93 0.003 95);
  --muted: oklch(0.26 0.004 95);
  --muted-foreground: oklch(0.68 0.004 95);
  --accent: oklch(0.28 0.008 130);
  --accent-foreground: oklch(0.93 0.003 95);

  --destructive: oklch(0.62 0.19 25);

  --border: oklch(1 0 0 / 8%);
  --input: oklch(1 0 0 / 10%);
  --ring: oklch(0.62 0.10 155);

  --chart-1: oklch(0.62 0.10 155);
  --chart-2: oklch(0.65 0.10 250);
  --chart-3: oklch(0.75 0.12 70);
  --chart-4: oklch(0.65 0.12 300);
  --chart-5: oklch(0.62 0.15 25);

  --sidebar: oklch(0.205 0.004 95);
  --sidebar-foreground: oklch(0.85 0.003 95);
  --sidebar-primary: oklch(0.62 0.10 155);
  --sidebar-primary-foreground: oklch(0.16 0.02 155);
  --sidebar-accent: oklch(0.27 0.006 120);
  --sidebar-accent-foreground: oklch(0.93 0.003 95);
  --sidebar-border: oklch(1 0 0 / 8%);
  --sidebar-ring: oklch(0.62 0.10 155);
  --sidebar-muted: oklch(0.26 0.004 95);
  --sidebar-muted-foreground: oklch(0.68 0.004 95);
}
```

- [ ] **Step 4: Remove global side-effect selectors**

Delete these blocks entirely (find them by content, line numbers are pre-edit):
1. Lines ~199–202 — `button, a, input, select, textarea { transition: all … }` (keep the focus-visible rule below it).
2. The “PROFESSIONAL UI REFINEMENTS” table globals (~1258–1283): `table { … }`, `thead { … }`, `thead th { … }`, `tbody tr { … }`, `tbody td { … }`, `tbody tr:last-child { … }` — components/ui/table.tsx already styles tables.
3. `button:not([disabled]):not(.ghost):hover { @apply shadow-md; }` (~1296–1299).
4. `a, button, [role="button"] { @apply transition-all duration-200; }` (~1317–1320).
5. `[data-slot="card"]:hover { @apply shadow-md transition-shadow duration-200; }` (~1333–1336).

Keep: focus-visible rule, `[role="main"] ul` reset, badge rule, input-group rules, dialog overlay blur (change `backdrop-blur-sm` → `backdrop-blur-[2px]`), `::selection` (inherits the new green automatically), scrollbars, hljs, keyframes, touch targets.

- [ ] **Step 5: Re-color the toploader**

In `app/layout.tsx:51`: `color="#3b82f6"` → `color="#2e7d54"`.

- [ ] **Step 6: Verify + commit**

Run: `bunx tsc --noEmit && bun run lint` — clean. Start `bun run dev` briefly and confirm the app boots with the new palette (no CSS parse errors in terminal).

```bash
git add app/globals.css app/layout.tsx
git commit -m "feat(theme): Legora-neutral token system with forest-green accent"
```

---

### Task 2: Markdown style consolidation

**Files:**
- Modify: `app/globals.css` (delete `.markdown-content` rules, ~lines 706–815)
- Modify: `components/markdown-renderer.tsx` (the only `.markdown-content` consumer)

- [ ] **Step 1: Retarget the consumer**

In `components/markdown-renderer.tsx`, replace every `markdown-content` class usage with `prose` (keep any other classes on the same element).

- [ ] **Step 2: Delete the `.markdown-content` block from globals.css**

Remove all rules whose selector starts with `.markdown-content` (the “ChatGPT-style enhancements” section, ~110 lines). `[data-streamdown]`/`.streamdown` rules stay — that markup is generated by the streamdown library and cannot use `.prose`.

- [ ] **Step 3: Verify + commit**

`grep -rn "markdown-content" app components` → no hits. `bunx tsc --noEmit && bun run lint` clean. Visually spot-check one chat message with markdown (final pass re-checks).

```bash
git add app/globals.css components/markdown-renderer.tsx
git commit -m "refactor(theme): fold markdown-content styles into prose"
```

---

### Task 3: Sidebar restructure

**Files:**
- Modify: `components/app-sidebar.tsx`
- Modify: `components/nav-main.tsx` (active style + flat items)
- Delete: `public/sidebarbg.jpg`, `public/sidebarbgLight.jpg`
- Create: `components/create-new-menu.tsx`

**Interfaces:**
- Consumes: `useCase()` (`selectedCase`), `useSidebar()`, existing `CaseSwitcher`, `NavUser`, `UsageIndicator`.
- Produces: `<CreateNewMenu />` (sidebar block, no props); sidebar Search row calls `useCommandPalette().setOpen(true)` — that hook arrives in Task 5, so in THIS task the Search row dispatches `window.dispatchEvent(new CustomEvent("open-command-palette"))` (Task 5 listens for it; until then the row is inert but harmless).

- [ ] **Step 1: Create `components/create-new-menu.tsx`**

```tsx
"use client"

import { Plus, MessageSquarePlus, MicIcon, Table2Icon, UploadIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useCase } from "@/components/case-context"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenuButton } from "@/components/ui/sidebar"

/** Legora-style "+ Create new" sidebar action. Each entry routes into the
 * active case; the pages open their create dialog when `?new=1` is present. */
export function CreateNewMenu() {
  const router = useRouter()
  const { selectedCase } = useCase()
  const base = selectedCase ? `/dashboard/${selectedCase.id}` : null

  const items = [
    { label: "New chat", icon: MessageSquarePlus, href: base && `${base}/assistant/new` },
    { label: "New intake session", icon: MicIcon, href: base && `${base}/intake?new=1` },
    { label: "New tabular review", icon: Table2Icon, href: base && `${base}/review?new=1` },
    { label: "Upload files", icon: UploadIcon, href: base && `${base}/vault?upload=1` },
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          tooltip="Create new"
          className="h-9 gap-2.5 font-medium text-sidebar-foreground border border-sidebar-border bg-card shadow-sm hover:bg-sidebar-accent"
        >
          <Plus className="size-[18px] shrink-0" />
          <span className="group-data-[collapsible=icon]:hidden">Create new</span>
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            disabled={!item.href}
            onClick={() => item.href && router.push(item.href)}
          >
            <item.icon className="size-4" />
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
```

- [ ] **Step 2: Rewrite `components/app-sidebar.tsx` structure**

Changes, keeping everything not mentioned (logo row, `UsageIndicator`, `NavUser`, collapse button, `SidebarRail`, case-restoration effect):
1. Delete the three background `<div>`s (photo layers + `bg-black/40` scrim, lines ~149–171) and the wrapping `relative z-10` div (children move up one level; keep the `h-full flex flex-col` classes on a plain wrapper if needed).
2. In `buildNavMain`, flatten the nav — remove the “Tools” group; items become: `Assistant` (BrainIcon), `Files` → `${base}/vault` (FolderIcon from lucide), `Tabular Reviews` → `${base}/review` (Table2Icon), `Intake` → `${base}/intake` (MicIcon). Delete the commented-out Playbooks/More blocks and unused icon imports.
3. Below `SidebarHeader`, before `CaseSwitcher`, add a menu with the create button and search row:

```tsx
<SidebarMenu className="px-2 pt-1 gap-1">
  <SidebarMenuItem>
    <CreateNewMenu />
  </SidebarMenuItem>
  <SidebarMenuItem>
    <SidebarMenuButton
      tooltip="Search"
      className="h-9 gap-2.5 font-normal text-sidebar-foreground/70 hover:text-sidebar-foreground"
      onClick={() => window.dispatchEvent(new CustomEvent("open-command-palette"))}
    >
      <SearchIcon className="size-[18px] shrink-0" />
      <span className="group-data-[collapsible=icon]:hidden flex-1 text-left">Search</span>
      <kbd className="group-data-[collapsible=icon]:hidden ml-auto rounded border border-sidebar-border bg-sidebar-muted px-1.5 font-mono text-[10px] text-sidebar-muted-foreground">⌘K</kbd>
    </SidebarMenuButton>
  </SidebarMenuItem>
</SidebarMenu>
```
(import `SearchIcon` from lucide-react and `CreateNewMenu`.)
4. Add a Support entry to the footer above `NavUser`:

```tsx
<SidebarMenuItem>
  <SidebarMenuButton asChild tooltip="Support" className="text-sidebar-foreground/70 hover:text-sidebar-foreground">
    <a href="mailto:support@councilgpt.com"><LifeBuoy className="size-4" /><span>Support</span></a>
  </SidebarMenuButton>
</SidebarMenuItem>
```

- [ ] **Step 3: Legora active style + flat list in `components/nav-main.tsx`**

The nav no longer has groups, but keep the collapsible branch (harmless). Change both `SidebarMenuButton` classNames' active state to green-on-soft-fill:

```
data-[active=true]:bg-sidebar-accent data-[active=true]:text-primary data-[active=true]:font-medium
```
(replacing the current `data-[active=true]:font-medium data-[active=true]:text-sidebar-foreground`). Change `isItemActive` to prefix matching so detail routes highlight their section:

```ts
const isItemActive = React.useCallback((url: string) => {
  if (!pathname || !url || url === "#") return false
  return pathname === url || pathname.startsWith(url + "/")
}, [pathname])
```

- [ ] **Step 4: Delete the background images**

```bash
git rm public/sidebarbg.jpg public/sidebarbgLight.jpg
```
Then `grep -rn "sidebarbg" app components` → no hits.

- [ ] **Step 5: Query-param dialog openers (3 small edits)**

- `app/dashboard/[caseId]/intake/page.tsx`: in `IntakePage`, add
  ```tsx
  const searchParams = useSearchParams()
  useEffect(() => {
    if (searchParams.get("new") === "1" && canCreate) setCreateOpen(true)
  }, [searchParams, canCreate])
  ```
  (import `useSearchParams` from `next/navigation`).
- `app/dashboard/[caseId]/review/page.tsx`: same pattern targeting its create-dialog state (find the state that the "New Tabular Review" button sets).
- `app/dashboard/[caseId]/vault/page.tsx`: same pattern for `upload=1` targeting the upload dialog state (find the state the "New → Upload Files" menu item sets).

- [ ] **Step 6: Verify + commit**

`bunx tsc --noEmit && bun run lint` clean. Dev-server smoke: sidebar shows Create new / Search / case switcher / flat nav with new labels; active item is green on soft fill; no photos.

```bash
git add components/app-sidebar.tsx components/nav-main.tsx components/create-new-menu.tsx "app/dashboard/[caseId]/intake/page.tsx" "app/dashboard/[caseId]/review/page.tsx" "app/dashboard/[caseId]/vault/page.tsx"
git commit -m "feat(shell): Legora-style sidebar — create menu, search row, flat nav"
```

---

### Task 4: Desktop breadcrumb bar + header action slot

**Files:**
- Create: `components/header-actions.tsx`
- Modify: `components/site-header.tsx` (full rewrite)
- Modify: `app/dashboard/layout.tsx` (wrap with provider)

**Interfaces:**
- Produces: `HeaderActionsProvider` (context), `useHeaderActions(node: React.ReactNode)` — a hook detail pages call to inject right-slot content (auto-clears on unmount), and `HeaderActionsSlot` used by the header. Also `useHeaderTitle(title?: string)` for detail pages to push an item title into the breadcrumb (Phase 2.2+ consumers; nothing calls it yet in this sub-project).

- [ ] **Step 1: Create `components/header-actions.tsx`**

```tsx
"use client"

import * as React from "react"

type HeaderCtx = {
  actions: React.ReactNode
  setActions: (node: React.ReactNode) => void
  itemTitle: string | null
  setItemTitle: (title: string | null) => void
}

const Ctx = React.createContext<HeaderCtx | null>(null)

export function HeaderActionsProvider({ children }: { children: React.ReactNode }) {
  const [actions, setActions] = React.useState<React.ReactNode>(null)
  const [itemTitle, setItemTitle] = React.useState<string | null>(null)
  return <Ctx.Provider value={{ actions, setActions, itemTitle, setItemTitle }}>{children}</Ctx.Provider>
}

function useHeaderCtx(): HeaderCtx | null {
  return React.useContext(Ctx)
}

/** Detail pages inject header-right content; cleared automatically on unmount. */
export function useHeaderActions(node: React.ReactNode) {
  const ctx = useHeaderCtx()
  const setActions = ctx?.setActions
  React.useEffect(() => {
    if (!setActions) return
    setActions(node)
    return () => setActions(null)
  }, [setActions, node])
}

/** Detail pages push their item title into the breadcrumb. */
export function useHeaderTitle(title?: string) {
  const ctx = useHeaderCtx()
  const setItemTitle = ctx?.setItemTitle
  React.useEffect(() => {
    if (!setItemTitle) return
    setItemTitle(title ?? null)
    return () => setItemTitle(null)
  }, [setItemTitle, title])
}

export function useHeaderState() {
  const ctx = useHeaderCtx()
  return { actions: ctx?.actions ?? null, itemTitle: ctx?.itemTitle ?? null }
}
```

- [ ] **Step 2: Rewrite `components/site-header.tsx`**

```tsx
"use client"

import { SidebarIcon } from "lucide-react"
import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { useSidebar } from "@/components/ui/sidebar"
import { useCase } from "@/components/case-context"
import { useHeaderState } from "@/components/header-actions"

const SECTION_LABELS: Record<string, string> = {
  assistant: "Assistant",
  vault: "Files",
  review: "Tabular Reviews",
  intake: "Intake",
}

export function SiteHeader() {
  const { toggleSidebar } = useSidebar()
  const pathname = usePathname()
  const { selectedCase } = useCase()
  const { actions, itemTitle } = useHeaderState()

  // /dashboard/[caseId]/<section>/<maybe id>
  const segments = pathname?.split("/").filter(Boolean) ?? []
  const section = segments[2]
  const sectionLabel = section ? SECTION_LABELS[section] : undefined
  const onDetail = Boolean(segments[3]) && segments[3] !== "new"
  const base = selectedCase ? `/dashboard/${selectedCase.id}` : "/dashboard"

  return (
    <header className="bg-background sticky top-0 z-40 flex h-12 w-full shrink-0 items-center gap-2 border-b px-3">
      <Button
        className="size-8 md:hidden"
        variant="ghost"
        size="icon"
        onClick={toggleSidebar}
        aria-label="Toggle sidebar"
      >
        <SidebarIcon />
      </Button>
      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap">
          {selectedCase && (
            <BreadcrumbItem className="max-w-48 truncate">
              {sectionLabel ? (
                <BreadcrumbLink href={`${base}/assistant`}>{selectedCase.name}</BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{selectedCase.name}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          )}
          {selectedCase && sectionLabel && <BreadcrumbSeparator />}
          {sectionLabel && (
            <BreadcrumbItem>
              {onDetail && itemTitle ? (
                <BreadcrumbLink href={`${base}/${section}`}>{sectionLabel}</BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{sectionLabel}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          )}
          {onDetail && itemTitle && (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem className="max-w-64 truncate">
                <BreadcrumbPage>{itemTitle}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ml-auto flex items-center gap-2">{actions}</div>
    </header>
  )
}
```
(The logout button moves out of the header — it already exists in `NavUser`; verify `components/nav-user.tsx` has a logout item, and if it does NOT, add one there in this step.)

- [ ] **Step 3: Wire the provider in `app/dashboard/layout.tsx`**

Wrap `HeaderActionsProvider` around the `SidebarProvider` subtree (inside `CollaborationProvider`), import from `@/components/header-actions`.

- [ ] **Step 4: Verify + commit**

`bunx tsc --noEmit && bun run lint` clean. Dev smoke: desktop shows the slim breadcrumb bar (`Case / Files` etc. per page); mobile still gets the sidebar toggle.

```bash
git add components/header-actions.tsx components/site-header.tsx app/dashboard/layout.tsx components/nav-user.tsx
git commit -m "feat(shell): desktop breadcrumb bar with header action slot"
```

---

### Task 5: ⌘K command palette

**Files:**
- Create: `components/command-palette.tsx`
- Modify: `app/dashboard/layout.tsx` (mount)
- Modify: `app/dashboard/[caseId]/vault/page.tsx` (honor `?file=<id>`)

**Interfaces:**
- Consumes: `useCase()` (`selectedCase`, `cases`, `setSelectedCase`), `CommandDialog` etc. from `components/ui/command.tsx`, `pb` from `@/lib/pocketbase`; listens for the `"open-command-palette"` CustomEvent from Task 3.
- Produces: `<CommandPalette />` (mounted once, self-contained state).

- [ ] **Step 1: Create `components/command-palette.tsx`**

```tsx
"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  BrainIcon, FolderIcon, Table2Icon, MicIcon, FileTextIcon,
  MessageSquarePlus, UploadIcon, Briefcase,
} from "lucide-react"
import pb from "@/lib/pocketbase"
import { useCase } from "@/components/case-context"
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput,
  CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command"

type FileHit = { id: string; name: string }

export function CommandPalette() {
  const router = useRouter()
  const { selectedCase, cases, setSelectedCase } = useCase()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [files, setFiles] = React.useState<FileHit[]>([])

  // ⌘K / Ctrl-K + the sidebar Search row's custom event
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener("keydown", onKey)
    window.addEventListener("open-command-palette", onOpen)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("open-command-palette", onOpen)
    }
  }, [])

  // Debounced file search in the active case (>=2 chars)
  React.useEffect(() => {
    if (!open || !selectedCase || query.trim().length < 2) {
      setFiles([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const safe = query.trim().replace(/"/g, "")
        const res = await pb.collection("documents").getList<FileHit>(1, 8, {
          filter: `caseId = "${selectedCase.id}" && name ~ "${safe}"`,
          fields: "id,name",
          sort: "-updated",
        })
        setFiles(res.items)
      } catch {
        setFiles([])
      }
    }, 250)
    return () => clearTimeout(t)
  }, [open, query, selectedCase])

  const go = (href: string) => {
    setOpen(false)
    setQuery("")
    router.push(href)
  }
  const base = selectedCase ? `/dashboard/${selectedCase.id}` : null

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Jump to pages, cases, and files">
      <CommandInput placeholder="Search pages, cases, files…" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        {base && (
          <CommandGroup heading="Pages">
            <CommandItem onSelect={() => go(`${base}/assistant`)}><BrainIcon />Assistant</CommandItem>
            <CommandItem onSelect={() => go(`${base}/vault`)}><FolderIcon />Files</CommandItem>
            <CommandItem onSelect={() => go(`${base}/review`)}><Table2Icon />Tabular Reviews</CommandItem>
            <CommandItem onSelect={() => go(`${base}/intake`)}><MicIcon />Intake</CommandItem>
          </CommandGroup>
        )}
        {files.length > 0 && base && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Files">
              {files.map((f) => (
                <CommandItem key={f.id} value={`file-${f.id}-${f.name}`} onSelect={() => go(`${base}/vault?file=${f.id}`)}>
                  <FileTextIcon />
                  <span className="truncate">{f.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {cases.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Cases">
              {cases.slice(0, 8).map((c) => (
                <CommandItem
                  key={c.id}
                  value={`case-${c.id}-${c.name}`}
                  onSelect={() => {
                    setSelectedCase(c)
                    go(`/dashboard/${c.id}/assistant`)
                  }}
                >
                  <Briefcase />
                  <span className="truncate">{c.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {base && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Actions">
              <CommandItem onSelect={() => go(`${base}/assistant/new`)}><MessageSquarePlus />New chat</CommandItem>
              <CommandItem onSelect={() => go(`${base}/review?new=1`)}><Table2Icon />New tabular review</CommandItem>
              <CommandItem onSelect={() => go(`${base}/intake?new=1`)}><MicIcon />New intake session</CommandItem>
              <CommandItem onSelect={() => go(`${base}/vault?upload=1`)}><UploadIcon />Upload files</CommandItem>
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  )
}
```
Note: check the actual `documents` schema field linking to cases before finalizing the filter — grep `collection("documents")` usages (e.g. in `lib/extract-document-text.ts` / vault page) and use the real field name (`caseId` vs `case_id`) and adjust.

- [ ] **Step 2: Mount it in `app/dashboard/layout.tsx`**

Render `<CommandPalette />` as a sibling of `<AppSidebar />` inside the providers.

- [ ] **Step 3: Vault honors `?file=<id>`**

In `app/dashboard/[caseId]/vault/page.tsx`, extend the Task-3 `useSearchParams` effect: when `file` param is present and documents are loaded, find that document and invoke the SAME open/preview handler the row menu uses (locate the existing per-row preview handler and call it; then `router.replace` the URL without the param to avoid re-triggering).

- [ ] **Step 4: Verify + commit**

`bunx tsc --noEmit && bun run lint` clean. Dev smoke: ⌘K opens; pages/cases navigate; typing ≥2 chars lists matching files; selecting one lands on vault and opens its preview.

```bash
git add components/command-palette.tsx app/dashboard/layout.tsx "app/dashboard/[caseId]/vault/page.tsx"
git commit -m "feat(shell): global ⌘K command palette (pages, cases, files, actions)"
```

---

### Task 6: Route skeletons + non-blocking auth gate

**Files:**
- Create: `components/skeletons.tsx`
- Create: `app/dashboard/[caseId]/assistant/loading.tsx`, `app/dashboard/[caseId]/assistant/[threadId]/loading.tsx`, `app/dashboard/[caseId]/vault/loading.tsx`, `app/dashboard/[caseId]/review/loading.tsx`, `app/dashboard/[caseId]/review/[id]/loading.tsx`, `app/dashboard/[caseId]/intake/loading.tsx`, `app/dashboard/[caseId]/intake/[id]/loading.tsx`
- Modify: `app/dashboard/layout.tsx` (auth-gate skeleton)

**Interfaces:**
- Produces: `ListGridSkeleton`, `TableSkeleton`, `ChatSkeleton`, `ShellSkeleton` from `@/components/skeletons`.

- [ ] **Step 1: Create `components/skeletons.tsx`**

```tsx
import { Skeleton } from "@/components/ui/skeleton"

/** Card-grid list pages (vault/review/intake lists). */
export function ListGridSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-9 w-36" />
      </div>
      <Skeleton className="h-9 w-full max-w-md" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-lg" />
        ))}
      </div>
    </div>
  )
}

/** Data-table detail pages (tabular review detail). */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-7 w-56" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>
      <div className="rounded-lg border">
        <Skeleton className="h-10 w-full rounded-b-none" />
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-11 w-full rounded-none border-t" />
        ))}
      </div>
    </div>
  )
}

/** Chat surfaces (assistant landing/threads, intake detail). */
export function ChatSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-6 pt-16">
      <Skeleton className="ml-auto h-16 w-2/3 rounded-lg" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-4/6" />
      </div>
      <Skeleton className="ml-auto h-12 w-1/2 rounded-lg" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  )
}

/** Whole-shell frame shown while the dashboard validates auth. */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-svh">
      <div className="hidden w-56 shrink-0 border-r bg-sidebar p-3 md:block">
        <Skeleton className="mb-6 h-8 w-28" />
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </div>
      <div className="flex-1">
        <div className="flex h-12 items-center border-b px-4">
          <Skeleton className="h-4 w-64" />
        </div>
        <ChatSkeleton />
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Create the seven `loading.tsx` files**

Each is a default export returning the right skeleton:
- `assistant/loading.tsx` + `assistant/[threadId]/loading.tsx` → `<ChatSkeleton />`
- `vault/loading.tsx`, `review/loading.tsx`, `intake/loading.tsx` → `<ListGridSkeleton />`
- `review/[id]/loading.tsx` → `<TableSkeleton />`
- `intake/[id]/loading.tsx` → `<ChatSkeleton />`

Example (`app/dashboard/[caseId]/vault/loading.tsx`):
```tsx
import { ListGridSkeleton } from "@/components/skeletons"
export default function Loading() {
  return <ListGridSkeleton />
}
```

- [ ] **Step 3: Auth gate paints the shell skeleton**

In `app/dashboard/layout.tsx`, replace the `"Validating authentication..."` return (lines 49–55) with `return <ShellSkeleton />` (import from `@/components/skeletons`).

- [ ] **Step 4: Verify + commit**

`bunx tsc --noEmit && bun run lint` clean. Dev smoke: hard-refresh a dashboard page → shell skeleton instead of the text flash; navigating between sections shows skeletons on slow loads.

```bash
git add components/skeletons.tsx app/dashboard/layout.tsx "app/dashboard/[caseId]"
git commit -m "feat(shell): route loading skeletons + non-blocking auth gate"
```

---

### Task 7: PageHeader + ListShell primitives, adopted by the three list pages

**Files:**
- Create: `components/page-shell.tsx`
- Modify: `app/dashboard/[caseId]/vault/page.tsx`, `app/dashboard/[caseId]/review/page.tsx`, `app/dashboard/[caseId]/intake/page.tsx` (header/search markup only — tables, dialogs, data logic untouched)

**Interfaces:**
- Produces:
  ```tsx
  function PageHeader(props: { title: string; description?: string; actions?: React.ReactNode }): JSX.Element
  function ListShell(props: {
    search: { value: string; onChange: (v: string) => void; placeholder?: string }
    isEmpty: boolean          // no items at all
    isFiltered: boolean       // items exist but search matched none
    emptyState: React.ReactNode
    noMatchState?: React.ReactNode
    children: React.ReactNode // the grid/table when there are results
  }): JSX.Element
  ```

- [ ] **Step 1: Create `components/page-shell.tsx`**

```tsx
"use client"

import * as React from "react"
import { Search } from "lucide-react"
import { Input } from "@/components/ui/input"

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

export function ListShell({
  search,
  isEmpty,
  isFiltered,
  emptyState,
  noMatchState,
  children,
}: {
  search: { value: string; onChange: (v: string) => void; placeholder?: string }
  isEmpty: boolean
  isFiltered: boolean
  emptyState: React.ReactNode
  noMatchState?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="space-y-4">
      {!isEmpty && (
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
            placeholder={search.placeholder ?? "Search…"}
            className="pl-9"
          />
        </div>
      )}
      {isEmpty ? emptyState : isFiltered ? (noMatchState ?? emptyState) : children}
    </div>
  )
}
```

- [ ] **Step 2: Adopt in the three list pages**

For each of vault / review-list / intake-list pages: replace the hand-rolled title/`<h1>`/description block with `<PageHeader title=… description=… actions={…} />` (actions = the existing role badge + Share/Refresh/New buttons, moved verbatim), and the hand-rolled search input + empty-state branching with `<ListShell …>` wrapping the existing grid/table. Do NOT touch dialogs, data fetching, or the tables/cards themselves. Intake/review keep their differentiated “none yet” vs “no match” nodes (they already exist — pass them through).

- [ ] **Step 3: Verify + commit**

`bunx tsc --noEmit && bun run lint` clean. Dev smoke: all three list pages render with identical header rhythm, search still filters, empty states still differentiated.

```bash
git add components/page-shell.tsx "app/dashboard/[caseId]/vault/page.tsx" "app/dashboard/[caseId]/review/page.tsx" "app/dashboard/[caseId]/intake/page.tsx"
git commit -m "feat(shell): shared PageHeader + ListShell adopted by list pages"
```

---

### Task 8: Visual regression pass (controller-led)

No new files planned — this task finds and fixes what the re-theme broke. Performed by the session controller with browser access, not a headless subagent.

- [ ] **Step 1:** `bun run dev`, log in, then screenshot in BOTH light and dark: assistant landing, an open chat thread, vault (with the upload dialog open), review list, review detail (table with data), intake list, intake detail. 
- [ ] **Step 2:** Fix everything that regressed from Task 1's global-selector removal (likely: tables that relied on the global `tbody tr` styling, buttons that relied on the global hover shadow) and any palette misfires (contrast, green misuse). Iterate until every screen reads clean in both modes.
- [ ] **Step 3:** Full gates: `bunx tsc --noEmit && bun run lint && bunx vitest run` all green.
- [ ] **Step 4:** Commit fixes:
```bash
git add -A && git commit -m "fix(theme): visual regression fixes from Legora re-theme"
```

---

## Self-review notes

- Spec §1 → Tasks 1–2; §2 → Task 3; §3 → Task 4; §4 → Task 5; §5 → Task 6; §6 → Task 7; verification → Task 8 + per-task gates. Toploader re-color folded into Task 1.
- `useHeaderTitle` ships in Task 4 with no consumer in this sub-project (spec: detail pages adopt it in 2.2/2.3) — intentional, documented in its Interfaces block.
- The `documents` schema field-name check in Task 5 Step 1 is a deliberate verify-before-use instruction, not a placeholder.
