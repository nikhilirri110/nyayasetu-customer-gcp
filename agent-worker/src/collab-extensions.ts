/**
 * Server-side mirror of the app's editor schema
 * (components/editor/extensions.ts) for the Hocuspocus transformer: seeding a
 * Y.Doc from legacy tiptap JSON and deriving JSON/snippets from a live Y.Doc
 * must use the SAME schema as the client editor, or nodes/marks the schemas
 * disagree on are silently dropped. If you add an extension to the app,
 * add it here too.
 */
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import { TableKit } from '@tiptap/extension-table';
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import { Mark, mergeAttributes, type Extensions } from '@tiptap/core';

/** Mirror of the app's CommentMark (components/editor/comment-mark.ts). */
const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  addAttributes() {
    return {
      commentId: {
        default: null,
        // Loosely typed: the worker tsconfig has no DOM lib (parseHTML only
        // runs when HTML is parsed, which never happens server-side anyway).
        parseHTML: (el: { getAttribute(name: string): string | null }) => el.getAttribute('data-comment-id'),
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs.commentId ? { 'data-comment-id': attrs.commentId } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-comment-id]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'doc-comment-mark' }), 0];
  },
});

export function getCollabExtensions(): Extensions {
  return [
    StarterKit.configure({ link: false, underline: false, undoRedo: false }),
    Link.configure({ openOnClick: false, autolink: false }),
    Underline,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    Highlight.configure({ multicolor: true }),
    TableKit.configure({ table: { resizable: true } }),
    CommentMark,
  ];
}
