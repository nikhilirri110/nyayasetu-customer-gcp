"use client"

import * as React from "react"
import type { Editor } from "@tiptap/react"
import { ChevronDown, ChevronUp, Replace, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { findMatches, type DocMatch } from "@/components/editor/find-replace"
import { cn } from "@/lib/utils"

/**
 * ⌘F find & replace bar for the doc view (unified-docs spec §2). Floats over
 * the top-right of the editor canvas; navigating selects the match in the
 * document (ProseMirror's native selection highlight) and scrolls to it.
 * Opens via ⌘/Ctrl+F or the toolbar's `open-doc-find` event.
 */
export function FindReplacePopover({ editor }: { editor: Editor | null }) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [replaceWith, setReplaceWith] = React.useState("")
  const [matches, setMatches] = React.useState<DocMatch[]>([])
  const [active, setActive] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement>(null)
  // First Enter selects the current match; subsequent Enters advance.
  const navigatedRef = React.useRef(false)

  const recompute = React.useCallback(
    (q: string) => {
      if (!editor) return
      // The dependency tree carries two copies of prosemirror-model (1.25.11 at
      // the root, 1.25.4 nested under prosemirror-state), so the Node types are
      // nominally different even though the runtime object is the same. Cast
      // until the duplicate is deduped in the lockfile.
      const found = findMatches(editor.state.doc as unknown as Parameters<typeof findMatches>[0], q)
      setMatches(found)
      setActive((prev) => (found.length ? Math.min(prev, found.length - 1) : 0))
    },
    [editor]
  )

  // Open on ⌘F / toolbar button.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && editor) {
        e.preventDefault()
        setOpen(true)
        setTimeout(() => inputRef.current?.select(), 0)
      }
      if (e.key === "Escape" && open) setOpen(false)
    }
    const onOpenEvent = () => {
      setOpen(true)
      setTimeout(() => inputRef.current?.select(), 0)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("open-doc-find", onOpenEvent)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("open-doc-find", onOpenEvent)
    }
  }, [editor, open])

  // Track doc edits while open.
  React.useEffect(() => {
    if (!open || !editor) return
    recompute(query)
    const onUpdate = () => recompute(query)
    editor.on("update", onUpdate)
    return () => {
      editor.off("update", onUpdate)
    }
  }, [open, editor, query, recompute])

  const goTo = React.useCallback(
    (index: number) => {
      if (!editor || !matches.length) return
      const wrapped = ((index % matches.length) + matches.length) % matches.length
      setActive(wrapped)
      const m = matches[wrapped]
      editor.chain().focus().setTextSelection(m).scrollIntoView().run()
      // Return focus to the input so Enter keeps cycling.
      setTimeout(() => inputRef.current?.focus(), 0)
    },
    [editor, matches]
  )

  const replaceOne = React.useCallback(() => {
    if (!editor || !matches.length) return
    const m = matches[Math.min(active, matches.length - 1)]
    editor
      .chain()
      .focus()
      .insertContentAt({ from: m.from, to: m.to }, replaceWith)
      .run()
    // Doc update handler recomputes; keep index pointing at the next match.
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [editor, matches, active, replaceWith])

  const replaceAll = React.useCallback(() => {
    if (!editor || !matches.length) return
    let chain = editor.chain().focus()
    // Back-to-front so earlier positions stay valid.
    for (const m of [...matches].reverse()) {
      chain = chain.insertContentAt({ from: m.from, to: m.to }, replaceWith)
    }
    chain.run()
  }, [editor, matches, replaceWith])

  if (!open || !editor) return null

  return (
    <div className="absolute right-4 top-2 z-40 w-80 rounded-lg border bg-background p-2 shadow-lg">
      <div className="flex items-center gap-1.5">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <Input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            navigatedRef.current = false
            recompute(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              if (!matches.length) return
              if (e.shiftKey) {
                goTo(active - 1)
              } else if (!navigatedRef.current) {
                navigatedRef.current = true
                goTo(active)
              } else {
                goTo(active + 1)
              }
            }
          }}
          placeholder="Find in document"
          className="h-7 flex-1 text-xs"
          autoFocus
        />
        <span className={cn("shrink-0 text-xs tabular-nums", matches.length ? "text-muted-foreground" : "text-destructive")}>
          {query ? `${matches.length ? active + 1 : 0}/${matches.length}` : ""}
        </span>
        <Button variant="ghost" size="icon" className="size-6" aria-label="Previous match" onClick={() => goTo(active - 1)} disabled={!matches.length}>
          <ChevronUp className="size-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="size-6" aria-label="Next match" onClick={() => goTo(active + 1)} disabled={!matches.length}>
          <ChevronDown className="size-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="size-6" aria-label="Close find" onClick={() => setOpen(false)}>
          <X className="size-3.5" />
        </Button>
      </div>
      {editor.isEditable && (
        <div className="mt-1.5 flex items-center gap-1.5">
          <Replace className="size-4 shrink-0 text-muted-foreground" />
          <Input
            value={replaceWith}
            onChange={(e) => setReplaceWith(e.target.value)}
            placeholder="Replace with"
            className="h-7 flex-1 text-xs"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                replaceOne()
              }
            }}
          />
          <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={replaceOne} disabled={!matches.length}>
            Replace
          </Button>
          <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={replaceAll} disabled={!matches.length}>
            All
          </Button>
        </div>
      )}
    </div>
  )
}
