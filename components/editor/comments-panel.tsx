"use client"

// Threaded comments rail for the doc view (unified-docs spec §3). Anchors are
// `comment` marks in the doc; this panel owns the doc_comments records and
// live-updates via PocketBase realtime so collaborators see each other's
// comments as they land.

import * as React from "react"
import type { Editor } from "@tiptap/react"
import { formatDistanceToNow } from "date-fns"
import { Check, Loader2, MessageSquarePlus, Reply, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useCollaboration } from "@/components/collaboration-context"
import {
  createComment,
  listComments,
  notifyMentions,
  resolveComment,
  type DocComment,
} from "@/lib/doc-comments"
import { isNotSetUp } from "@/lib/edit-as-doc"
import pb from "@/lib/pocketbase"
import { cn } from "@/lib/utils"

/** Remove every `comment` mark carrying `commentId` from the doc. */
function removeCommentMark(editor: Editor, commentId: string) {
  const { state, view } = editor
  const tr = state.tr
  const markType = state.schema.marks.comment
  if (!markType) return
  state.doc.descendants((node, pos) => {
    if (!node.isText) return
    for (const mark of node.marks) {
      if (mark.type === markType && mark.attrs.commentId === commentId) {
        tr.removeMark(pos, pos + node.nodeSize, markType)
      }
    }
  })
  if (tr.docChanged) view.dispatch(tr)
}

/** Select + scroll to the first range carrying `commentId`. */
function locateCommentMark(editor: Editor, commentId: string) {
  const { state } = editor
  const markType = state.schema.marks.comment
  if (!markType) return
  let found: { from: number; to: number } | null = null
  state.doc.descendants((node, pos) => {
    if (found || !node.isText) return !found
    for (const mark of node.marks) {
      if (mark.type === markType && mark.attrs.commentId === commentId) {
        found = { from: pos, to: pos + node.nodeSize }
      }
    }
    return !found
  })
  if (found) {
    editor.chain().focus().setTextSelection(found).scrollIntoView().run()
  }
}

interface CommentsPanelProps {
  editor: Editor | null
  docId: string
  docTitle: string
  caseId: string
  readOnly: boolean
  onClose: () => void
}

export function CommentsPanel({ editor, docId, docTitle, caseId, readOnly, onClose }: CommentsPanelProps) {
  const { collaborators } = useCollaboration()
  const [comments, setComments] = React.useState<DocComment[] | null>(null)
  const [draft, setDraft] = React.useState("")
  const [replyTo, setReplyTo] = React.useState<DocComment | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const [showResolved, setShowResolved] = React.useState(false)

  const reload = React.useCallback(async () => {
    try {
      setComments(await listComments(pb, docId))
    } catch (err) {
      console.error("Failed to load comments:", err)
      setComments([])
      if (isNotSetUp(err)) toast.error("Comments aren't set up on this workspace yet")
    }
  }, [docId])

  React.useEffect(() => {
    reload()
    // Live updates from collaborators. `cancelled` covers the unmount-before-
    // subscribe race: if cleanup ran while subscribe() was in flight, tear the
    // fresh subscription down immediately instead of leaking it.
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    pb.collection("doc_comments")
      .subscribe("*", (e) => {
        if ((e.record as { docId?: string }).docId === docId) reload()
      })
      .then((un) => {
        if (cancelled) un()
        else unsubscribe = un
      })
      .catch(() => {})
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [docId, reload])

  const handleAdd = React.useCallback(async () => {
    const body = draft.trim()
    if (!body || submitting) return
    if (!replyTo && (!editor || editor.state.selection.empty)) {
      toast.error("Select some text to comment on")
      return
    }
    setSubmitting(true)
    try {
      const comment = await createComment(pb, {
        docId,
        caseId,
        body,
        parentId: replyTo?.id ?? "",
      })
      if (!replyTo && editor) {
        editor.chain().focus().setMark("comment", { commentId: comment.id }).run()
      }
      void notifyMentions(pb, { body, docId, docTitle, caseId, collaborators })
      setDraft("")
      setReplyTo(null)
      reload()
    } catch (err) {
      console.error("Failed to add comment:", err)
      toast.error(isNotSetUp(err) ? "Comments aren't set up on this workspace yet" : "Failed to add comment")
    } finally {
      setSubmitting(false)
    }
  }, [draft, submitting, replyTo, editor, docId, caseId, docTitle, collaborators, reload])

  const handleResolve = React.useCallback(
    async (comment: DocComment) => {
      try {
        await resolveComment(pb, comment.id)
        if (editor) removeCommentMark(editor, comment.id)
        reload()
      } catch (err) {
        console.error("Failed to resolve comment:", err)
        toast.error("Failed to resolve comment")
      }
    },
    [editor, reload]
  )

  const threads = React.useMemo(() => {
    const all = comments ?? []
    const roots = all.filter((c) => !c.parentId && (showResolved || !c.resolvedAt))
    const byParent = new Map<string, DocComment[]>()
    for (const c of all) {
      if (!c.parentId) continue
      byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c])
    }
    return roots.map((root) => ({ root, replies: byParent.get(root.id) ?? [] }))
  }, [comments, showResolved])

  return (
    <div className="flex w-72 shrink-0 flex-col border-l bg-background">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <p className="text-sm font-medium">Comments</p>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => setShowResolved((v) => !v)}
          >
            {showResolved ? "Hide resolved" : "Show resolved"}
          </Button>
          <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label="Close comments">
            <X className="size-4" />
          </Button>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-3 p-3">
          {comments === null ? (
            <div className="flex justify-center py-8">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          ) : threads.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No comments yet. Select text and write below to start a thread.
            </p>
          ) : (
            threads.map(({ root, replies }) => (
              <div
                key={root.id}
                className={cn("rounded-lg border p-2.5", root.resolvedAt && "opacity-60")}
              >
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => editor && locateCommentMark(editor, root.id)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold">{root.authorName}</p>
                    <p className="shrink-0 text-[10px] text-muted-foreground">
                      {formatDistanceToNow(new Date(root.created), { addSuffix: true })}
                    </p>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-xs">{root.body}</p>
                </button>

                {replies.map((r) => (
                  <div key={r.id} className="mt-2 border-l-2 pl-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold">{r.authorName}</p>
                      <p className="shrink-0 text-[10px] text-muted-foreground">
                        {formatDistanceToNow(new Date(r.created), { addSuffix: true })}
                      </p>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap text-xs">{r.body}</p>
                  </div>
                ))}

                {!root.resolvedAt && !readOnly && (
                  <div className="mt-2 flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground"
                      onClick={() => setReplyTo(root)}
                    >
                      <Reply className="size-3" />
                      Reply
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground"
                      onClick={() => handleResolve(root)}
                    >
                      <Check className="size-3" />
                      Resolve
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </ScrollArea>

      {!readOnly && (
        <div className="border-t p-2.5">
          {replyTo && (
            <div className="mb-1.5 flex items-center justify-between rounded bg-muted px-2 py-1 text-[11px] text-muted-foreground">
              <span className="truncate">Replying to {replyTo.authorName}</span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
                <X className="size-3" />
              </button>
            </div>
          )}
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={replyTo ? "Write a reply… (@name to mention)" : "Select text, then comment… (@name to mention)"}
            className="min-h-16 text-xs"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                handleAdd()
              }
            }}
          />
          <Button size="sm" className="mt-1.5 h-7 w-full gap-1.5 text-xs" disabled={!draft.trim() || submitting} onClick={handleAdd}>
            {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <MessageSquarePlus className="size-3.5" />}
            {replyTo ? "Reply" : "Comment"}
          </Button>
        </div>
      )}
    </div>
  )
}
