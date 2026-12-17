import StarterKit from "@tiptap/starter-kit"
import TiptapLink from "@tiptap/extension-link"
import Underline from "@tiptap/extension-underline"
import TextAlign from "@tiptap/extension-text-align"
import Highlight from "@tiptap/extension-highlight"
import { TableKit } from "@tiptap/extension-table"
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style"
import type { Extensions } from "@tiptap/core"
import { CommentMark } from "@/components/editor/comment-mark"

/**
 * The exact extension set the doc view (`app/dashboard/[caseId]/docs/[docId]`)
 * configures its `useEditor` instance with. Shared here so any code that
 * needs to parse/generate tiptap content outside of a live editor instance
 * (e.g. `generateJSON` when importing a docx or an assistant answer) uses the
 * same schema — a divergent extension list would produce JSON the editor's
 * schema can't fully round-trip (unknown marks/nodes silently dropped).
 *
 * Word-like additions (unified-docs spec §2): font family/size + text color
 * via TextStyle, multicolor highlight, resizable tables.
 */
export function getEditorExtensions({ collab = false }: { collab?: boolean } = {}): Extensions {
  return [
    // StarterKit v3 bundles link/underline itself — disable those so the
    // standalone extensions below own them instead, avoiding a
    // duplicate-extension-name error. In collab mode, StarterKit's UndoRedo
    // must also be off — Yjs (the Collaboration extension) owns history.
    StarterKit.configure({ link: false, underline: false, ...(collab ? { undoRedo: false } : {}) }),
    TiptapLink.configure({ openOnClick: false, autolink: false }),
    Underline,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    Highlight.configure({ multicolor: true }),
    TableKit.configure({ table: { resizable: true } }),
    CommentMark,
  ]
}
