"use client"

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react"
import { generateHTML, generateJSON } from "@tiptap/core"
import { ArrowRight, Loader2, MessageSquareText, Sparkles, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ChatSkeleton } from "@/components/skeletons"
import { useCase } from "@/components/case-context"
import Collaboration from "@tiptap/extension-collaboration"
import CollaborationCaret from "@tiptap/extension-collaboration-caret"
import { CommentsPanel } from "@/components/editor/comments-panel"
import { DocChatPanel } from "@/components/editor/doc-chat-panel"
import { DocCheckBanner, type DocCheckIssue } from "@/components/editor/doc-check-banner"
import { EditorToolbar } from "@/components/editor/editor-toolbar"
import { FindReplacePopover } from "@/components/editor/find-replace-popover"
import { getEditorExtensions } from "@/components/editor/extensions"
import { PresenceAvatars } from "@/components/editor/presence-avatars"
import { useCollabDoc, collabEnabled } from "@/components/editor/use-collab-doc"
import { useEditorDoc } from "@/components/editor/use-editor-doc"
import { RedlineReview } from "@/components/editor/redline-review"
import { applyRedlineDecisions, computeRedline, type RedlineBlock } from "@/lib/redline"
import { awaitRunCompletion } from "@/lib/agent-run-wait"
import pb from "@/lib/pocketbase"
import { cn } from "@/lib/utils"

function hasBlockContent(json: JSONContent | null | undefined): boolean {
  return !!json && Array.isArray(json.content) && json.content.length > 0
}

export interface EditorPaneHandle {
  /** Current serialized HTML — used by the page shell's Export/Save-to-Files actions. */
  getHTML: () => string
  /** Current plain text — used by the page shell's .txt export. */
  getText: () => string
  /** Current tiptap JSON — used by the page shell's .docx export. */
  getJSON: () => JSONContent | null
  /** Replaces the live content (restore from a version snapshot) and persists it. */
  replaceContent: (json: JSONContent) => void
  /** Renames the underlying `editor_docs` record (delegates to useEditorDoc's setTitle,
   *  which optimistically updates state and re-throws on failure after toasting). */
  renameTitle: (title: string) => Promise<void>
  /** Flushes any pending edits to the backend. */
  flushSave: () => Promise<void>
}

export interface EditorPaneProps {
  docId: string
  /** Tightens paddings/min-height for hosting inside the assistant artifact panel. */
  compact?: boolean
  /** Fires whenever the loaded doc's title is known/changes (initial load, rename). */
  onTitleChange?: (title: string) => void
  /** Same surface, not editable: hides the toolbar + AI bar and locks the doc
   *  (used for case roles without document-edit permission). */
  readOnly?: boolean
}

/**
 * The tiptap editing surface shared by the full `/editor/[docId]` page and the
 * assistant artifact panel's compact "editor" mode. Owns `useEditorDoc` (load +
 * autosave) and the tiptap `Editor` instance; callers that need imperative
 * access (export, rename) go through the ref rather than reaching into tiptap
 * directly, so this component stays the single owner of editor state.
 */
export const EditorPane = forwardRef<EditorPaneHandle, EditorPaneProps>(function EditorPane(
  { docId, compact = false, onTitleChange, readOnly = false },
  ref
) {
  const router = useRouter()
  const { selectedCase } = useCase()
  const { doc, status, saveState, setTitle, scheduleSave, flush } = useEditorDoc(docId)

  // Realtime co-editing (unified-docs spec §3). Active whenever a collab URL
  // is configured and auth succeeds; 'offline' keeps the Yjs editor (local
  // edits merge on reconnect), only 'failed' falls back to legacy autosave.
  const wantCollab = !compact && collabEnabled()
  const collab = useCollabDoc(wantCollab ? docId : undefined)
  const collabActive = wantCollab && collab.status !== "failed" && !!collab.provider

  // If collab fails over mid-session (e.g. token expiry on reconnect), the
  // replacement editor must NOT be seeded from `doc.content` — that's the
  // snapshot fetched at page load, so everything typed during the collab
  // session would silently revert (and the next autosave would persist the
  // stale copy). Track the live content while collab is active and seed the
  // fallback editor from it instead.
  const lastCollabJsonRef = useRef<JSONContent | null>(null)
  useEffect(() => {
    lastCollabJsonRef.current = null
  }, [docId])

  // See app/dashboard/[caseId]/editor/[docId]/page.tsx's prior comment (now
  // moved here): the header-actions-style callers reach the live editor
  // instance through this ref rather than a dependency, so recreating it on
  // every keystroke-driven tiptap update doesn't cascade into their memoized
  // callbacks.
  const editorRef = useRef<Editor | null>(null)

  const editor = useEditor(
    {
      extensions: collabActive
        ? [
            // Yjs owns content + history in collab mode (see extensions.ts).
            ...getEditorExtensions({ collab: true }),
            Collaboration.configure({ document: collab.provider!.document }),
            CollaborationCaret.configure({
              provider: collab.provider!,
              user: { name: collab.user.name, color: collab.user.color },
            }),
          ]
        : getEditorExtensions(),
      // A brand-new doc is created with `content: { type: 'doc', content: [] }`
      // — a doc node with zero block children. ProseMirror's schema requires
      // the top node to hold `block+`, and while tiptap won't throw on this,
      // an editor whose doc has no textblock has nowhere valid to place a
      // cursor, so typing silently does nothing. Falling back to `""` makes
      // tiptap build a proper single-empty-paragraph doc instead; the next
      // autosave persists that corrected shape. In collab mode content comes
      // exclusively from the Y.Doc (the server seeds it from stored JSON).
      content: collabActive
        ? undefined
        : hasBlockContent(lastCollabJsonRef.current)
          ? lastCollabJsonRef.current!
          : hasBlockContent(doc?.content)
            ? doc!.content
            : "",
      editorProps: {
        attributes: {
          class: cn(
            "prose prose-sm max-w-none focus:outline-none",
            compact ? "min-h-[200px]" : "min-h-[60vh]"
          ),
        },
      },
      onUpdate: collabActive
        ? ({ editor }) => {
            // No autosave in collab mode (the server persists the Y.Doc) —
            // just keep the failover seed current.
            lastCollabJsonRef.current = editor.getJSON()
          }
        : ({ editor }) => {
            scheduleSave(editor.getJSON(), editor.getText())
          },
      // Avoids an SSR/hydration mismatch warning from tiptap under Next.js.
      immediatelyRender: false,
    },
    // Recreate the editor instance once the doc has loaded (and again if the
    // route/docId changes, or collab connects/fails over) so `content`/
    // extensions pick up the right source — tiptap only reads them at
    // creation time.
    [doc?.id, collabActive, collab.provider]
  )

  editorRef.current = editor

  // Right rail: comments or the doc-scoped Ask-LISA chat (mutually exclusive).
  const [rail, setRail] = useState<"none" | "comments" | "chat">("none")
  const showComments = rail === "comments"

  // ── "Ask LISA to edit" — instruction bar + redline review ──
  const [asking, setAsking] = useState(false)
  const [instruction, setInstruction] = useState("")
  const [revising, setRevising] = useState(false)
  const [reviewBlocks, setReviewBlocks] = useState<RedlineBlock[] | null>(null)
  const [rejected, setRejected] = useState<Set<number>>(new Set())
  // What the current review was diffed against / proposes. Local editing is
  // locked during review, but in collab mode REMOTE collaborators keep
  // editing the shared doc — accept must detect that drift instead of
  // replacing the whole document with a diff built on stale content.
  const reviewBaseHtmlRef = useRef<string>("")
  const reviewRevisedHtmlRef = useRef<string>("")

  // Cheap stable hash of the loaded content — dedupe key for the proactive
  // Haiku doc check (spec §4).
  const contentHash = useMemo(() => {
    if (!doc?.content) return ""
    const s = JSON.stringify(doc.content)
    let h = 5381
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
    return `v${Math.abs(h)}-${s.length}`
  }, [doc?.content])

  const handleFixIssue = useCallback((issue: DocCheckIssue) => {
    setAsking(true)
    setInstruction(`Fix this issue: ${issue.title}${issue.detail ? ` — ${issue.detail}` : ""}`)
  }, [])

  // Read-only while a revision is in flight (the diff is computed against the
  // HTML captured at request time, so further edits would silently be lost
  // once the review is accepted) and while reviewing (the editor's own
  // content is hidden in favor of RedlineReview).
  useEffect(() => {
    editor?.setEditable(!readOnly && !reviewBlocks && !revising)
  }, [editor, readOnly, reviewBlocks, revising])

  const cancelAsk = useCallback(() => {
    setAsking(false)
    setInstruction("")
  }, [])

  // Turn a model-proposed full-document HTML revision into the redline review.
  // Shared by the instruction bar and the doc chat's "Review changes" button.
  const startRevisionReview = useCallback((rawRevisedHtml: string, baseHtml?: string) => {
    const currentEditor = editorRef.current
    if (!currentEditor || !rawRevisedHtml) return
    // SECURITY: rawRevisedHtml is LLM output (untrusted-ish) and
    // RedlineReview renders block HTML via dangerouslySetInnerHTML. Round-
    // trip it through the tiptap schema BEFORE diffing: generateJSON parses
    // it with ProseMirror's schema-constrained DOM parser, which drops any
    // node/mark/attribute the editor's schema doesn't recognize (script
    // tags, event-handler attributes, iframes, etc.) — the same sanitizing
    // path already-trusted HTML takes when imported elsewhere in this app
    // (see lib/edit-as-doc.ts) — and generateHTML re-serializes only what
    // survived. computeRedline/RedlineReview then only ever see schema-safe
    // HTML, never the model's raw response text.
    const extensions = getEditorExtensions()
    const sanitizedRevisedHtml = generateHTML(generateJSON(rawRevisedHtml, extensions), extensions)
    // Diff against the editor's CURRENT content (not the HTML captured at
    // request time) so edits made while the model worked aren't lost.
    const base = baseHtml ?? currentEditor.getHTML()
    reviewBaseHtmlRef.current = base
    reviewRevisedHtmlRef.current = sanitizedRevisedHtml
    setReviewBlocks(computeRedline(base, sanitizedRevisedHtml))
    setRejected(new Set())
  }, [])

  const handleReviseSubmit = useCallback(async () => {
    const trimmed = instruction.trim()
    const currentEditor = editorRef.current
    if (!trimmed || revising || !currentEditor) return

    const currentHtml = currentEditor.getHTML()
    setRevising(true)
    try {
      // Sonnet-tier revision on the background agent-worker (unified-docs §4);
      // the run outlives this tab and streams its result through PocketBase.
      const res = await fetch("/api/docs/revise", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${pb.authStore.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ docId, html: currentHtml, instruction: trimmed }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data?.error || "Failed to revise document")
      }
      const outcome = await awaitRunCompletion(pb, data.runId as string)
      if (outcome.status !== "completed") {
        throw new Error(outcome.error || "Revision failed")
      }
      const rawRevisedHtml =
        typeof (outcome.contentJson as { html?: string } | null)?.html === "string"
          ? (outcome.contentJson as { html: string }).html
          : ""
      if (!rawRevisedHtml) throw new Error("Revision came back empty")

      startRevisionReview(rawRevisedHtml, currentHtml)
      setAsking(false)
      setInstruction("")
    } catch (err) {
      console.error("Failed to revise document:", err)
      toast.error(err instanceof Error ? err.message : "Failed to revise document")
      // Leave `asking`/`instruction` as-is so the bar stays open for a retry
      // without the user having to retype it.
    } finally {
      setRevising(false)
    }
  }, [instruction, revising, docId, startRevisionReview])

  const handleSetRejected = useCallback((index: number, isRejected: boolean) => {
    setRejected((prev) => {
      const next = new Set(prev)
      if (isRejected) next.add(index)
      else next.delete(index)
      return next
    })
  }, [])

  const handleAcceptReview = useCallback(() => {
    const currentEditor = editorRef.current
    if (!reviewBlocks || !currentEditor) return

    // Collaborators may have edited the shared doc while this review was on
    // screen (local editing is disabled, remote isn't). Accepting would
    // whole-document-replace and erase their work — recompute the redline
    // against the live content instead and let the user confirm again.
    const liveHtml = currentEditor.getHTML()
    if (liveHtml !== reviewBaseHtmlRef.current) {
      reviewBaseHtmlRef.current = liveHtml
      setReviewBlocks(computeRedline(liveHtml, reviewRevisedHtmlRef.current))
      setRejected(new Set())
      toast.info("The document changed while you reviewed — the comparison has been refreshed. Please accept again.")
      return
    }

    const finalHtml = applyRedlineDecisions(reviewBlocks, rejected)
    const json = generateJSON(finalHtml, getEditorExtensions())
    currentEditor.commands.setContent(json)
    // `setContent` emits an update event (and thus `onUpdate` -> `scheduleSave`)
    // by default, but that's an implicit side effect of an option this call
    // doesn't set explicitly. Don't rely on it: call the save path directly
    // with the content just set, so the accepted revision is guaranteed to
    // persist even if tiptap's default `emitUpdate` behavior ever changes.
    scheduleSave(currentEditor.getJSON(), currentEditor.getText())
    setReviewBlocks(null)
    setRejected(new Set())
  }, [reviewBlocks, rejected, scheduleSave])

  const handleRejectAll = useCallback(() => {
    setReviewBlocks(null)
    setRejected(new Set())
  }, [])

  useEffect(() => {
    if (doc?.title !== undefined) onTitleChange?.(doc.title)
  }, [doc?.title, onTitleChange])

  useImperativeHandle(
    ref,
    () => ({
      getHTML: () => editorRef.current?.getHTML() ?? "",
      getText: () => editorRef.current?.getText() ?? "",
      getJSON: () => editorRef.current?.getJSON() ?? null,
      replaceContent: (json: JSONContent) => {
        const currentEditor = editorRef.current
        if (!currentEditor) return
        currentEditor.commands.setContent(json)
        scheduleSave(currentEditor.getJSON(), currentEditor.getText())
      },
      renameTitle: (title: string) => setTitle(title),
      flushSave: () => flush(),
    }),
    [flush, setTitle, scheduleSave]
  )

  if (status === "loading") {
    return compact ? (
      <div className="flex h-full items-center justify-center py-12">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    ) : (
      <ChatSkeleton />
    )
  }

  if (status === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 py-12 text-center">
        <p className="text-sm text-muted-foreground">Couldn&apos;t load this document.</p>
        {!compact && selectedCase?.id && (
          <Button variant="outline" size="sm" onClick={() => router.push(`/dashboard/${selectedCase.id}/vault`)}>
            Back to Files
          </Button>
        )}
      </div>
    )
  }

  const saveLabel = collabActive
    ? collab.status === "connected"
      ? "Synced"
      : collab.status === "connecting"
        ? "Connecting…"
        : "Offline — edits will sync when reconnected"
    : saveState === "saved"
      ? "Saved"
      : saveState === "saving"
        ? "Saving…"
        : saveState === "failed"
          ? "Save failed — retrying on next edit"
          : "Unsaved changes"

  return (
    <div className="flex h-full flex-col">
      {!readOnly && !reviewBlocks && <EditorToolbar editor={editor} compact={compact} />}
      {!compact && !readOnly && !!contentHash && (
        <DocCheckBanner docId={docId} contentHash={contentHash} onFix={handleFixIssue} />
      )}
      <div
        className={cn(
          "flex shrink-0 items-center gap-2 border-b bg-background text-xs",
          compact ? "px-2 py-1" : "px-3 py-1",
          readOnly && !collabActive && "hidden"
        )}
      >
        <div className="min-w-0 flex-1">
          {readOnly ? (
            <span className="text-muted-foreground">Read-only</span>
          ) : reviewBlocks ? (
            <span className="text-muted-foreground">Reviewing suggested edits…</span>
          ) : asking ? (
            <div className="flex items-center gap-2">
              <Input
                autoFocus
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    handleReviseSubmit()
                  } else if (e.key === "Escape") {
                    e.preventDefault()
                    cancelAsk()
                  }
                }}
                disabled={revising}
                placeholder="Tell LISA what to change…"
                className="h-7 flex-1 text-xs"
              />
              {revising ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
              ) : (
                <>
                  <Button
                    type="button"
                    size="icon"
                    className="size-7 shrink-0"
                    disabled={!instruction.trim()}
                    aria-label="Submit edit instruction"
                    title="Submit"
                    onClick={handleReviseSubmit}
                  >
                    <ArrowRight className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0"
                    aria-label="Cancel"
                    title="Cancel"
                    onClick={cancelAsk}
                  >
                    <X className="size-3.5" />
                  </Button>
                </>
              )}
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
              onClick={() => setAsking(true)}
            >
              <Sparkles className="size-3.5" />
              Ask LISA to edit
            </Button>
          )}
        </div>
        {!compact && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("size-6", rail === "chat" && "bg-accent text-primary")}
              aria-label="Ask LISA about this document"
              title="Ask LISA about this document"
              onClick={() => setRail((r) => (r === "chat" ? "none" : "chat"))}
            >
              <Sparkles className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("size-6", showComments && "bg-accent text-primary")}
              aria-label="Comments"
              title="Comments"
              onClick={() => setRail((r) => (r === "comments" ? "none" : "comments"))}
            >
              <MessageSquareText className="size-3.5" />
            </Button>
          </>
        )}
        {collabActive && <PresenceAvatars provider={collab.provider} selfId={collab.user.id} />}
        <span
          className={cn(
            "shrink-0",
            (collabActive ? collab.status === "offline" : saveState === "failed")
              ? "text-destructive"
              : "text-muted-foreground"
          )}
        >
          {saveLabel}
        </span>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {!compact && <FindReplacePopover editor={editor} />}
        {reviewBlocks ? (
          <RedlineReview
            blocks={reviewBlocks}
            rejected={rejected}
            onSetRejected={handleSetRejected}
            onAccept={handleAcceptReview}
            onRejectAll={handleRejectAll}
            compact={compact}
          />
        ) : compact ? (
          <div className="h-full overflow-y-auto">
            <div className="px-3 py-4">
              <div className="rounded-lg border bg-card px-4 py-5 shadow-sm">
                <EditorContent editor={editor} />
              </div>
            </div>
          </div>
        ) : (
          // Word-like page canvas (unified-docs spec §2): a centered A4-width
          // sheet on a muted backdrop; .doc-page carries the page-guide lines
          // and the print stylesheet (globals.css) so print/PDF output shows
          // just the sheet. Comments rail docks to the right (spec §3).
          <div className="flex h-full">
            <div className="h-full min-w-0 flex-1 overflow-y-auto bg-muted/50">
              <div className="mx-auto w-fit max-w-full px-4 py-8">
                <div className="doc-page min-h-[1123px] w-[794px] max-w-full border bg-card px-[76px] py-[84px] shadow-md">
                  <EditorContent editor={editor} />
                </div>
              </div>
            </div>
            {showComments && doc && (
              <CommentsPanel
                editor={editor}
                docId={docId}
                docTitle={doc.title}
                caseId={doc.caseId}
                readOnly={readOnly}
                onClose={() => setRail("none")}
              />
            )}
            {rail === "chat" && doc && (
              <DocChatPanel
                docId={docId}
                docTitle={doc.title}
                caseId={doc.caseId}
                onProposeRevision={(html) => startRevisionReview(html)}
                onClose={() => setRail("none")}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
})
