'use client';
// The rich note editor (spec section 7): Tiptap with headings, bold, italic,
// lists, checklists, links and quotes, images inline and files attached.
// Pasting or dropping an image or a file attaches it; pasting text keeps
// simple formatting. The note is Markdown in and out (./markdown.ts), with
// attachments referenced as `attachment:<filename>`.
import * as React from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Bold, Camera, Heading2, Italic, Link2, List, ListChecks, ListOrdered, Paperclip, Quote } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { cn } from '@/lib/utils';
import { ATTACHMENT, docToMarkdown, markdownToDoc, resolveAttachment, safeFileName, type PMNode } from './markdown';

/** An image on the note: `attachment` names the file on the note record; `src` is what the browser shows. */
export const NoteImage = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
      title: { default: null },
      attachment: { default: null, parseHTML: (el) => el.getAttribute('data-attachment'), renderHTML: (a) => (a.attachment ? { 'data-attachment': a.attachment } : {}) },
    };
  },
  parseHTML() { return [{ tag: 'img[src]' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes, { class: 'my-2 max-h-[420px] max-w-full rounded-lg border', loading: 'lazy' })];
  },
});

export function noteExtensions() {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true }, underline: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    NoteImage,
  ];
}

/** Signed URLs for a note record's protected files, by the name a reference uses. */
export function useAttachmentUrls(record: { id: string; collectionId?: string; collectionName?: string; files?: string[] | null } | null) {
  const [token, setToken] = React.useState<string | null>(record?.files?.length ? null : '');
  React.useEffect(() => {
    if (!record?.files?.length) { setToken(''); return; }
    let cancelled = false;
    pb().files.getToken().then((t) => !cancelled && setToken(t), () => !cancelled && setToken(''));
    return () => { cancelled = true; };
  }, [record?.id, record?.files?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const resolve = React.useCallback((name: string) => {
    if (!record || token === null) return null;
    const stored = resolveAttachment(name, record.files);
    if (!stored) return null;
    return pb().files.getURL({ ...record, collectionName: record.collectionName || 'matter_notes' } as any, stored, token ? { token } : undefined);
  }, [record, token]);
  return { ready: token !== null, resolve };
}

export interface PendingFile { name: string; file: File; url: string }

export interface NoteEditorProps {
  markdown: string;
  /** Resolve an existing attachment to a URL (signed). */
  resolve?: (name: string) => string | null | undefined;
  /** Names already used on the record or pending, so new files get unique names. */
  takenNames: string[];
  onChange: (md: string) => void;
  /** A pasted, dropped or picked file: the caller keeps it to upload on Save. */
  onAttach: (p: PendingFile) => void;
  placeholder?: string;
  className?: string;
  minHeight?: string;
  /** Lets a parent append dictated text. */
  editorRef?: React.MutableRefObject<Editor | null>;
  label: string;
}

export function NoteEditor({ markdown, resolve, takenNames, onChange, onAttach, placeholder, className, minHeight = 'min-h-[180px]', editorRef, label }: NoteEditorProps) {
  const taken = React.useRef(takenNames);
  taken.current = takenNames;
  const attachRef = React.useRef(onAttach);
  attachRef.current = onAttach;
  const fileInput = React.useRef<HTMLInputElement>(null);
  const camInput = React.useRef<HTMLInputElement>(null);
  const [empty, setEmpty] = React.useState(!markdown.trim());

  const initial = React.useMemo(() => markdownToDoc(markdown, { resolve }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const attachFiles = React.useCallback((ed: Editor, files: File[], pos?: number) => {
    let at = pos ?? ed.state.selection.to;
    for (const file of files) {
      const name = safeFileName(file.name || (file.type.startsWith('image/') ? 'image.png' : 'file'), taken.current);
      taken.current = [...taken.current, name];
      const url = URL.createObjectURL(file);
      attachRef.current({ name, file, url });
      const node: PMNode = file.type.startsWith('image/')
        ? { type: 'image', attrs: { src: url, alt: file.name || name, attachment: name } }
        : { type: 'paragraph', content: [{ type: 'text', text: file.name || name, marks: [{ type: 'link', attrs: { href: `${ATTACHMENT}${name}` } }] }] };
      ed.chain().insertContentAt(at, node as any).run();
      at = ed.state.selection.to;
    }
  }, []);

  const editor = useEditor({
    extensions: noteExtensions(),
    content: initial as any,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: cn('prose prose-sm max-w-none focus:outline-none px-3 py-2.5 [&_ul[data-type=taskList]]:pl-0 [&_ul[data-type=taskList]_li]:flex [&_ul[data-type=taskList]_li]:gap-2 [&_ul[data-type=taskList]_li>label]:mt-0.5', minHeight), 'aria-label': label, role: 'textbox', 'aria-multiline': 'true' },
      handlePaste: (view, event) => {
        const files = Array.from(event.clipboardData?.files || []);
        if (!files.length || !editorInstance.current) return false;
        event.preventDefault();
        attachFiles(editorInstance.current, files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = Array.from((event as DragEvent).dataTransfer?.files || []);
        if (!files.length || !editorInstance.current) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY })?.pos;
        attachFiles(editorInstance.current, files, pos);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      setEmpty(ed.isEmpty);
      onChange(docToMarkdown(ed.getJSON() as PMNode));
    },
  });
  const editorInstance = React.useRef<Editor | null>(null);
  editorInstance.current = editor;
  React.useEffect(() => { if (editorRef) editorRef.current = editor; }, [editor, editorRef]);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (editor && files.length) attachFiles(editor, files);
  };
  const link = () => {
    if (!editor) return;
    const prev = editor.getAttributes('link').href as string | undefined;
    const href = window.prompt('Link address', prev || 'https://');
    if (href === null) return;
    if (!href.trim()) editor.chain().focus().unsetLink().run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run();
  };
  const tb = (on: boolean) => cn('grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40', on && 'bg-foreground/[0.08] text-foreground');

  return (
    <div className={cn('rounded-xl border bg-background focus-within:border-ring/60', className)}>
      <div role="toolbar" aria-label={`${label} formatting`} className="flex flex-wrap items-center gap-0.5 border-b px-1.5 py-1">
        <button type="button" className={tb(!!editor?.isActive('heading', { level: 2 }))} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} aria-label="Heading" title="Heading"><Heading2 className="size-4" /></button>
        <button type="button" className={tb(!!editor?.isActive('bold'))} onClick={() => editor?.chain().focus().toggleBold().run()} aria-label="Bold" title="Bold"><Bold className="size-4" /></button>
        <button type="button" className={tb(!!editor?.isActive('italic'))} onClick={() => editor?.chain().focus().toggleItalic().run()} aria-label="Italic" title="Italic"><Italic className="size-4" /></button>
        <button type="button" className={tb(!!editor?.isActive('bulletList'))} onClick={() => editor?.chain().focus().toggleBulletList().run()} aria-label="Bulleted list" title="Bulleted list"><List className="size-4" /></button>
        <button type="button" className={tb(!!editor?.isActive('orderedList'))} onClick={() => editor?.chain().focus().toggleOrderedList().run()} aria-label="Numbered list" title="Numbered list"><ListOrdered className="size-4" /></button>
        <button type="button" className={tb(!!editor?.isActive('taskList'))} onClick={() => editor?.chain().focus().toggleTaskList().run()} aria-label="Checklist" title="Checklist"><ListChecks className="size-4" /></button>
        <button type="button" className={tb(!!editor?.isActive('blockquote'))} onClick={() => editor?.chain().focus().toggleBlockquote().run()} aria-label="Quote" title="Quote"><Quote className="size-4" /></button>
        <button type="button" className={tb(!!editor?.isActive('link'))} onClick={link} aria-label="Link" title="Link"><Link2 className="size-4" /></button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <button type="button" className={tb(false)} onClick={() => fileInput.current?.click()} aria-label="Attach files" title="Attach files"><Paperclip className="size-4" /></button>
        <button type="button" className={tb(false)} onClick={() => camInput.current?.click()} aria-label="Add a photo" title="Add a photo"><Camera className="size-4" /></button>
        <input ref={fileInput} type="file" multiple hidden onChange={pick} />
        <input ref={camInput} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      </div>
      <div className="relative">
        {empty && placeholder && <p className="pointer-events-none absolute top-2.5 left-3 text-[14px] text-muted-foreground/70">{placeholder}</p>}
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

/** Append dictated text as its own paragraph at the end. */
export function appendText(editor: Editor | null, text: string) {
  if (!editor || !text.trim()) return;
  editor.chain().focus('end').insertContent([{ type: 'paragraph', content: [{ type: 'text', text: text.trim() }] }]).run();
}
