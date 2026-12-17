'use client';
// Edit a Word document in the browser. Saving adds a new version to the matter
// record; the original file is never overwritten.
import * as React from 'react';
import { toast } from 'sonner';
import { EditorContent, useEditor } from '@tiptap/react';
import { ArrowLeft, Info, Loader2, Save } from 'lucide-react';
import { getEditorExtensions } from '@/components/editor/extensions';
import { EditorToolbar } from '@/components/editor/editor-toolbar';
import { pb } from '@/lib/os/pb';
import type { SourceRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { fetchSourceBlob } from './doc-original';
import { Btn, Skel } from './bits';
import { terms } from '@/lib/os/country';

const ext = (name: string) => (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
export const isEditableSource = (s: Pick<SourceRecord, 'filename' | 'file'>) => !!s.file && ['docx', 'docm', 'md', 'txt'].includes(ext(s.filename || s.file));

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function toHtml(s: SourceRecord): Promise<string> {
  const blob = await fetchSourceBlob(s);
  const e = ext(s.filename || s.file);
  if (e === 'docx' || e === 'docm') {
    const mammoth = (await import('mammoth')).default;
    return (await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() })).value;
  }
  const text = await blob.text();
  if (e === 'md') return String(await (await import('marked')).marked.parse(text));
  return text.split(/\r?\n/).map((l) => `<p>${l ? esc(l) : '<br>'}</p>`).join('');
}

export function DocEditor({ source, nextVersion, onClose, onSaved }: { source: SourceRecord; nextVersion: number; onClose: () => void; onSaved: (id: string) => void }) {
  const [html, setHtml] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [confirmClose, setConfirmClose] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    toHtml(source).then((h) => !cancelled && setHtml(h)).catch((e) => !cancelled && setError(e?.message || 'Could not open the document'));
    return () => { cancelled = true; };
  }, [source]);

  const editor = useEditor({
    extensions: getEditorExtensions(),
    content: html ?? '',
    immediatelyRender: false,
    editorProps: { attributes: { class: 'prose prose-sm max-w-none min-h-[60vh] focus:outline-none' } },
    onUpdate: () => setDirty(true),
  }, [html]);

  const save = async () => {
    if (!editor || saving) return;
    setSaving(true);
    try {
      const { tiptapToDocx } = await import('@/lib/document-generator/tiptap-docx');
      const blob = await tiptapToDocx(editor.getJSON(), { title: source.title });
      const base = (source.filename || source.file).replace(/\.[^.]+$/, '').replace(/_[a-z0-9]{10}$/i, '');
      const fd = new FormData();
      fd.append('file', blob, `${base}.docx`);
      const res = await fetch(`/api/os/matters/${source.matter}/sources/${source.id}/versions`, { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save');
      toast.success(`Saved as version ${data.version}. The earlier version is kept.`, { description: 'Nyaya Setu will index the new text so answers use it.' });
      setDirty(false);
      onSaved(data.id);
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };

  const close = () => { if (dirty && !confirmClose) { setConfirmClose(true); return; } onClose(); };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="glass flex shrink-0 items-center gap-2 border-b border-foreground/[0.07] py-2.5 pr-12 pl-3 sm:pl-4">
        <Btn variant="ghost" className="h-8 px-2" onClick={close} aria-label="Back to the document"><ArrowLeft /></Btn>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-medium">{source.title}</p>
          <p className="text-xs text-muted-foreground">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : `Editing · saves as version ${nextVersion}`}</p>
        </div>
        {confirmClose && dirty && <Btn variant="danger" onClick={onClose}>Discard changes</Btn>}
        <Btn variant="primary" disabled={!editor || saving || !dirty} onClick={save}>{saving ? <Loader2 className="animate-spin" /> : <Save />} Save as v{nextVersion}</Btn>
      </div>
      <p className="flex shrink-0 items-start gap-2 border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
        <Info className="mt-px size-3.5 shrink-0" />
        The browser editor keeps text, headings, lists and tables. Headers, footers, tracked changes and complex Word layout are simplified. Saving adds a new version; the original file stays in the {terms().matter} record.
      </p>
      {editor && <div className="shrink-0"><EditorToolbar editor={editor} /></div>}
      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/50">
        {error ? <p className="m-6 rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{error}</p>
          : html === null ? <div className="space-y-3 p-8">{Array.from({ length: 10 }).map((_, i) => <Skel key={i} className="h-4" />)}</div>
          : (
            <div className="mx-auto w-fit max-w-full px-3 py-6 sm:px-6">
              <div className={cn('doc-page min-h-[1123px] w-[794px] max-w-full border bg-card px-6 py-10 shadow-md sm:px-[72px] sm:py-[80px]')}>
                <EditorContent editor={editor} />
              </div>
            </div>
          )}
      </div>
    </div>
  );
}
