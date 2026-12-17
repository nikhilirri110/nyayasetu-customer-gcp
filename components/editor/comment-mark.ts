// Inline anchor for threaded comments (unified-docs spec §3): a `comment`
// mark carrying the doc_comments thread id. Because it's a mark, it moves
// with the text through edits (and through Yjs merges) — no separate anchor
// bookkeeping. Mirrored in agent-worker/src/collab-extensions.ts; keep the
// two in sync.

import { Mark, mergeAttributes } from "@tiptap/core"

export const CommentMark = Mark.create({
  name: "comment",
  inclusive: false,

  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-comment-id"),
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs.commentId ? { "data-comment-id": attrs.commentId } : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: "span[data-comment-id]" }]
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "doc-comment-mark" }), 0]
  },
})
