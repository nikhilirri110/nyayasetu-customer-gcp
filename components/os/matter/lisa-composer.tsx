'use client';
// The Nyaya Setu composer: ask a question and attach files by picker, paste or drop.
// Attached files join the matter record (origin "chat") and Nyaya Setu reads them in
// full for that answer: scans are read by the model, spreadsheets read sheet by sheet,
// emails with their attachments, and photos are looked at directly.
import * as React from 'react';
import { toast } from 'sonner';
import { ArrowUp, FileImage, FileSpreadsheet, FileText, Loader2, Mail, Paperclip, Presentation, X } from 'lucide-react';
import { pb, osApi } from '@/lib/os/pb';
import { fileSize } from '@/lib/os/format';
import { isSourceFile, MAX_SOURCE_BYTES, SOURCE_ACCEPT, SOURCE_TYPES_LABEL } from '@/lib/os/file-types';
import type { MessageAttachment } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { Btn } from './bits';
import { terms } from '@/lib/os/country';

const MAX_FILES = 10;

export function FileIcon({ name, className }: { name: string; className?: string }) {
  const ext = name.toLowerCase().split('.').pop() || '';
  const Icon = /^(png|jpe?g|gif|bmp|tiff?|webp|heic|heif)$/.test(ext) ? FileImage
    : /^(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$/.test(ext) ? FileSpreadsheet
    : /^(eml|msg)$/.test(ext) ? Mail
    : /^(pptx|odp)$/.test(ext) ? Presentation
    : FileText;
  return <Icon className={className} aria-hidden />;
}

/** Screenshots arrive as "image.png": give them a name a lawyer can find later. */
function named(f: File): File {
  if (!/^image\.(png|jpe?g|gif|webp)$/i.test(f.name)) return f;
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const ext = f.name.split('.').pop();
  return new File([f], `Pasted image ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}.${ext}`, { type: f.type });
}

export function LisaComposer({ matterId, busy, setBusy, onSent, draft }: { matterId: string; busy: boolean; setBusy: (b: boolean) => void; onSent?: () => void; draft?: string | null }) {
  const [value, setValue] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const [stage, setStage] = React.useState<'' | 'uploading' | 'sending'>('');
  const [dragging, setDragging] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const taRef = React.useRef<HTMLTextAreaElement>(null);
  // A question handed over from another tab (the Graph's "Ask Nyaya Setu"): ready to edit or send.
  React.useEffect(() => {
    if (!draft) return;
    setValue(draft);
    requestAnimationFrame(() => { const t = taRef.current; if (t) { t.focus(); t.setSelectionRange(draft.length, draft.length); } });
  }, [draft]);

  const add = React.useCallback((incoming: File[]) => {
    const ok: File[] = [];
    const bad: string[] = [];
    for (const raw of incoming) {
      const f = named(raw);
      if (!isSourceFile(f.name)) bad.push(`${f.name} (unsupported type)`);
      else if (f.size > MAX_SOURCE_BYTES) bad.push(`${f.name} (over 50 MB)`);
      else if (!f.size) bad.push(`${f.name} (empty)`);
      else ok.push(f);
    }
    if (bad.length) toast.error(`Could not attach ${bad.join(', ')}`, { description: `Supported: ${SOURCE_TYPES_LABEL}.` });
    if (!ok.length) return;
    setFiles((cur) => {
      const merged = [...cur];
      for (const f of ok) if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
      if (merged.length > MAX_FILES) toast.message(`Up to ${MAX_FILES} files per question. The rest were not attached.`);
      return merged.slice(0, MAX_FILES);
    });
    taRef.current?.focus();
  }, []);

  // Drop anywhere on the page while the Nyaya Setu tab is open.
  React.useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; depth++; setDragging(true); };
    const over = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) setDragging(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      add(Array.from(e.dataTransfer?.files || []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [add]);

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const cd = e.clipboardData;
    const pasted = Array.from(cd.files || []);
    // Copying from Word or a web page also carries an image of the selection:
    // when there is text, paste the text. Screenshots and copied files have none.
    if (!pasted.length || cd.types.includes('text/plain')) return;
    e.preventDefault();
    add(pasted);
  };

  const send = async () => {
    const text = value.trim() || (files.length ? `Please review the attached file${files.length > 1 ? 's' : ''}.` : '');
    if (!text || busy) return;
    setBusy(true);
    try {
      let attachments: MessageAttachment[] = [];
      if (files.length) {
        setStage('uploading');
        const fd = new FormData();
        for (const f of files) fd.append('files', f, f.name);
        fd.append('origin', 'chat');
        fd.append('folder', 'lisa-chat');
        const res = await fetch(`/api/os/matters/${matterId}/sources`, { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        attachments = (data.created as string[]).map((source, i) => ({ source, name: files[i].name, size: files[i].size, mime: files[i].type || undefined }));
      }
      setStage('sending');
      await osApi(`/matters/${matterId}/messages`, { method: 'POST', json: { content: text, attachments } });
      setValue('');
      setFiles([]);
      onSent?.();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); setStage(''); }
  };

  return (
    <>
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/60 backdrop-blur-[2px]">
          <div className="rounded-2xl border-2 border-dashed border-primary/40 bg-card px-10 py-8 text-center elev-2">
            <Paperclip className="mx-auto size-6 text-primary" />
            <p className="mt-2 font-serif text-lg">Drop to attach to your question</p>
            <p className="mt-1 text-xs text-muted-foreground">{SOURCE_TYPES_LABEL}</p>
          </div>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(); }}
        className="glass-strong rounded-2xl px-3 py-2 focus-within:outline-solid focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-ring/35">
        {files.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Attached files">
            {files.map((f, i) => (
              <li key={`${f.name}-${f.size}`} className="flex max-w-full items-center gap-1.5 rounded-lg border bg-muted/40 py-1 pr-1 pl-2 text-xs">
                <FileIcon name={f.name} className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="max-w-[220px] truncate" title={f.name}>{f.name}</span>
                <span className="shrink-0 text-muted-foreground">{fileSize(f.size)}</span>
                <button type="button" disabled={busy} onClick={() => setFiles((cur) => cur.filter((_, n) => n !== i))} aria-label={`Remove ${f.name}`} className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40">
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1.5">
          <input ref={inputRef} type="file" multiple hidden accept={SOURCE_ACCEPT} onChange={(e) => { add(Array.from(e.target.files || [])); e.target.value = ''; }} />
          <Btn variant="ghost" className="size-8 px-0 text-muted-foreground" disabled={busy || files.length >= MAX_FILES} onClick={() => inputRef.current?.click()} aria-label="Attach files" title="Attach files (or paste or drop them here)">
            <Paperclip />
          </Btn>
          <label htmlFor="lisa-ask" className="sr-only">Ask Nyaya Setu</label>
          <textarea id="lisa-ask" ref={taRef} rows={1} value={value} onChange={(e) => setValue(e.target.value)} onPaste={onPaste} disabled={busy}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            placeholder={files.length ? 'Ask about the attached files…' : `Ask about this ${terms().matter}, or attach files…`}
            className="field-sizing-content max-h-40 min-h-7 flex-1 resize-none bg-transparent py-1 text-[14px] leading-6 outline-none placeholder:text-muted-foreground/70" />
          <Btn type="submit" variant="primary" className="size-8 px-0" disabled={busy || (!value.trim() && !files.length)} aria-label={stage === 'uploading' ? 'Uploading files' : 'Send'}>
            {stage ? <Loader2 className="animate-spin" /> : <ArrowUp />}
          </Btn>
        </div>
        {stage === 'uploading' && <p className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">Adding {files.length} file{files.length > 1 ? 's' : ''} to the {terms().matter} record…</p>}
      </form>
    </>
  );
}

export function AttachmentChips({ items, onOpen, className }: { items: MessageAttachment[]; onOpen: (id: string) => void; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap justify-end gap-1.5', className)} aria-label="Attached files">
      {items.map((a) => (
        <li key={a.source}>
          <button type="button" onClick={() => onOpen(a.source)} className="flex max-w-[260px] items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-xs hover:bg-muted/60" title={`Open ${a.name}`}>
            <FileIcon name={a.name} className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{a.name}</span>
            <span className="shrink-0 text-muted-foreground">{fileSize(a.size)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
