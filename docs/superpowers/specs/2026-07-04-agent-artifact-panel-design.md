# Phase 2.4 — Assistant artifact side panel

**Date:** 2026-07-04
**Status:** Approved under the blanket Phase-2 go-ahead. Fourth of five sub-projects.

## Goal

Legora-style split view in the assistant: documents the agent creates or references open in a **side-by-side artifact panel** next to the conversation (reference screenshots 5/7), instead of the full-screen overlay that hides the chat. The overlay remains for everywhere else and as the "expand" target.

## Design

- **`components/assistant-artifact-panel.tsx`**: hosts the 2.2 viewer's `ViewerContent` (reused — no new render logic) with a slim header: file-type icon + truncated name, actions: Download (blob helper from 2.2), "Open full screen" (closes the panel, opens the same doc in the DocumentViewer overlay), Close. Legora-neutral chrome (hairline left border, bg-background).
- **Layout:** inside the assistant chat page (`components/assistant-chat.tsx`), the conversation area becomes a `ResizablePanelGroup` (same primitive the intake detail uses): left = existing conversation column, right = artifact panel (defaultSize ~45%, min 30%, max 60%), separated by the standard `ResizableHandle`. The group only renders the right panel when an artifact is open; otherwise the chat renders exactly as today.
- **Open triggers:** the existing in-chat file-card preview action (the "eye" button and card click that today call `useDocumentViewer().open`) route to the artifact panel **on `lg`+ viewports** (use the existing mobile/desktop detection; also treat <1024px as overlay). Small screens keep the overlay. Vault/review/drawer surfaces are NOT touched — overlay stays their behavior.
- **State:** `artifactDoc: ViewerDoc | null` local to the chat component; opening a different doc replaces the panel content (no tabs in the panel — the overlay has tabs; keep the panel single-doc simple). Panel closes on chat/thread switch.
- **No worker/protocol changes**; plan cards, file cards, activity timeline stay as-is.

## Out of scope

Clarifying-question card protocol (needs worker support), chat monolith refactor, editor (2.5).

## Verification

tsc/vitest green; live pass: open a generated DOCX from a chat card → split panel; resize; expand to overlay; close; small-viewport fallback to overlay; dark+light.
