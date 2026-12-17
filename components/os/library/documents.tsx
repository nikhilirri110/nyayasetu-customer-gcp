'use client';
// Templates & precedents: the firm's own documents. Upload (text is extracted
// server-side; optional two-sentence summary by Nyaya Setu), filter, read, and have
// Nyaya Setu draft from one.
import * as React from 'react';
import { toast } from 'sonner';
import { Upload, FileText, Check, Trash2, Copy, Download, Loader2, PenLine, X, ExternalLink } from 'lucide-react';
import { useDirectory, useLiveList } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import { relTime } from '@/lib/os/format';
import { EmptyState, Pill } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { copyText, downloadDocx, GLASS, KIND_LABEL, SearchBox, Select, upload, useCanCurate, Working } from './shared';
import { useLibParams } from './params';

// Official texts seeded from government sites start with "Source: <url>".
const officialUrl = (text?: string) => text?.match(/^Source: (https:\/\/\S+)/)?.[1];

export interface LibraryDocument {
  id: string; firm: string; title: string; kind: string; practice: string; file: string; filename: string;
  text: string; chars: number; summary: string; uploaded_by: string; approved: boolean; created: string; updated: string;
}

export function Documents() {
  const { doc: openId, set } = useLibParams();
  const { items, loading } = useLiveList<LibraryDocument>('library_documents', { sort: '-created' });
  const { byId } = useDirectory();
  const [kind, setKind] = React.useState('');
  const [practice, setPractice] = React.useState('');
  const [q, setQ] = React.useState('');
  const [adding, setAdding] = React.useState(false);
  const practices = React.useMemo(() => [...new Set(items.map((d) => d.practice).filter(Boolean))].sort(), [items]);
  const rows = items.filter((d) => (!kind || d.kind === kind) && (!practice || d.practice === practice) &&
    (!q || `${d.title} ${d.summary} ${d.practice}`.toLowerCase().includes(q.toLowerCase())));
  const open = items.find((d) => d.id === openId) || null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Search documents" className="w-full sm:w-64" />
        <Select value={kind} onChange={setKind} label="All kinds" options={Object.entries(KIND_LABEL)} />
        <Select value={practice} onChange={setPractice} label="All practices" options={practices.map((p) => [p, p])} />
        <div className="ml-auto flex items-center gap-3">
          {!loading && !!items.length && <span className="text-[13px] text-muted-foreground nums">{kind || practice || q ? `${rows.length} of ${items.length}` : `${items.length} document${items.length === 1 ? '' : 's'}`}</span>}
          <Button size="sm" onClick={() => setAdding((a) => !a)} variant={adding ? 'ghost' : 'default'}>
            {adding ? <><X />Close</> : <><Upload />Upload</>}
          </Button>
        </div>
      </div>

      {adding && <UploadPanel onDone={() => setAdding(false)} />}

      <div className="mt-6">
        {loading ? (
          <div className="divide-y overflow-hidden rounded-xl border bg-card" aria-busy="true" aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-start gap-3.5 px-5 py-4">
                <div className="size-4 animate-pulse rounded bg-muted" />
                <div className="flex-1 space-y-2"><div className="h-3.5 w-72 max-w-full animate-pulse rounded bg-muted" /><div className="h-3 w-96 max-w-full animate-pulse rounded bg-muted/70" /></div>
              </div>
            ))}
          </div>
        ) : !rows.length ? (
          <EmptyState icon={<FileText />} title={items.length ? 'No documents match' : 'No templates or precedents yet'}
            body={items.length ? 'Clear a filter to see more.' : 'Upload the firm’s own forms, templates and precedents.'} />
        ) : (
          <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">
            {rows.map((d) => {
              // One quiet line: Nyaya Setu's summary, else who and which practice.
              const sub = d.summary || [d.practice, byId(d.uploaded_by)?.name].filter(Boolean).join(' · ');
              return (
                <li key={d.id}>
                  <button onClick={() => set({ doc: d.id }, { push: true })} className="flex w-full items-start gap-3.5 px-5 py-4 text-left row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{d.title}</span>
                      {sub && <span className="mt-1 line-clamp-1 text-[12.5px] text-muted-foreground">{sub}</span>}
                    </span>
                    <span className="hidden shrink-0 pt-0.5 text-xs whitespace-nowrap text-muted-foreground sm:block">{[KIND_LABEL[d.kind] || d.kind, relTime(d.created)].filter(Boolean).join(' · ')}</span>
                    {!d.approved && <Pill tone="judgment">Pending</Pill>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <DocumentSheet doc={open} onClose={() => set({ doc: null })} uploader={open ? byId(open.uploaded_by)?.name : undefined} />
    </div>
  );
}

function UploadPanel({ onDone }: { onDone: () => void }) {
  const [files, setFiles] = React.useState<File[]>([]);
  const [kind, setKind] = React.useState('template');
  const [practice, setPractice] = React.useState('');
  const [summarize, setSummarize] = React.useState(true);
  const [busy, setBusy] = React.useState(false);

  const submit = async () => {
    if (!files.length) return;
    setBusy(true);
    try {
      const form = new FormData();
      files.forEach((f) => form.append('files', f, f.name));
      form.append('kind', kind);
      form.append('practice', practice);
      form.append('summarize', summarize ? '1' : '0');
      const out = await upload<{ created: { id: string }[] }>('/library/documents', form);
      toast.success(`Added ${out.created.length} document${out.created.length === 1 ? '' : 's'}`);
      onDone();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="mt-4 rounded-xl border bg-card p-5">
      {busy ? (
        <Working label={summarize ? `Reading ${files.length} document${files.length === 1 ? '' : 's'} and writing summaries…` : `Reading ${files.length} document${files.length === 1 ? '' : 's'}…`} />
      ) : (
        <div className="grid gap-3 md:grid-cols-[1fr_160px_200px_auto] md:items-end">
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Files</span>
            <input type="file" multiple accept=".docx,.pdf,.txt,.md" onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="block w-full text-[13px] file:mr-3 file:h-8 file:rounded-md file:border file:border-border file:bg-card file:px-3 file:text-[13px] file:font-medium hover:file:bg-muted" />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Kind</span>
            <Select value={kind} onChange={setKind} options={Object.entries(KIND_LABEL)} className="w-full max-w-none" />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Practice</span>
            <Input value={practice} onChange={(e) => setPractice(e.target.value)} placeholder="Corporate / M&A" className="h-8 text-[13px]" />
          </label>
          <Button size="sm" onClick={submit} disabled={!files.length}><Upload />Add {files.length > 1 ? files.length : ''}</Button>
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground md:col-span-4">
            <input type="checkbox" checked={summarize} onChange={(e) => setSummarize(e.target.checked)} className="accent-[var(--primary)]" />
            Two-sentence summary by Nyaya Setu (slower)
          </label>
        </div>
      )}
    </div>
  );
}

function DocumentSheet({ doc, onClose, uploader }: { doc: LibraryDocument | null; onClose: () => void; uploader?: string }) {
  const canCurate = useCanCurate();
  const [busy, setBusy] = React.useState(false);
  const [instruction, setInstruction] = React.useState('');
  const [drafting, setDrafting] = React.useState(false);
  const [draft, setDraft] = React.useState<{ title: string; text: string; notes: string[] } | null>(null);
  React.useEffect(() => { setInstruction(''); setDraft(null); setDrafting(false); }, [doc?.id]);
  const d = doc;

  const patch = async (json: Record<string, unknown>, ok: string) => {
    if (!d) return;
    setBusy(true);
    try { await osApi(`/library/documents/${d.id}`, { method: 'PATCH', json }); toast.success(ok); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!d || !window.confirm(`Delete “${d.title}” from the library?`)) return;
    setBusy(true);
    try { await osApi(`/library/documents/${d.id}`, { method: 'DELETE' }); toast.success('Deleted'); onClose(); }
    catch (e: any) { toast.error(e.message); setBusy(false); }
  };
  const runDraft = async () => {
    if (!d || instruction.trim().length < 3) return;
    setDrafting(true); setDraft(null);
    try { setDraft(await osApi(`/library/documents/${d.id}/draft`, { method: 'POST', json: { instruction } })); }
    catch (e: any) { toast.error(e.message); } finally { setDrafting(false); }
  };

  return (
    <Sheet open={!!d} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-[760px]">
        {d && (
          <>
            <div className={cn('shrink-0 border-b px-5 py-4 pr-12', GLASS)}>
              <SheetTitle className="font-serif text-[21px] leading-tight font-normal">{d.title}</SheetTitle>
              <SheetDescription className="mt-1 text-xs">
                {[KIND_LABEL[d.kind] || d.kind, d.practice, uploader, d.chars ? `${Math.round(d.chars / 1000)}k characters` : ''].filter(Boolean).join(' · ')}
                {!d.approved && <span className="text-judgment"> · Pending approval</span>}
                {officialUrl(d.text) && <> · <a href={officialUrl(d.text)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-primary hover:underline">Official source<ExternalLink className="size-3" /></a></>}
              </SheetDescription>
            </div>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
              {d.summary && <p className="text-[14px] leading-6">{d.summary}</p>}

              <section className="rounded-xl border bg-card">
                <div className="flex items-center gap-2 border-b px-4 py-2.5">
                  <PenLine className="size-4 text-primary" />
                  <h3 className="text-[13px] font-medium">Draft from this</h3>
                </div>
                <div className="space-y-3 p-4">
                  <Textarea value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={3} disabled={drafting}
                    placeholder="e.g. Adapt for a supplier agreement governed by New York law; 24-month term"
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) runDraft(); }} className="text-[13.5px]" />
                  <div className="flex justify-end">
                    <Button size="sm" onClick={runDraft} disabled={drafting || instruction.trim().length < 3}>{drafting && <Loader2 className="animate-spin" />}Draft</Button>
                  </div>
                  {drafting && <Working label={`Nyaya Setu is drafting from “${d.title}”…`} />}
                  {draft && (
                    <div className="rounded-lg border">
                      <div className="flex flex-wrap items-center gap-2 border-b px-3.5 py-2">
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{draft.title}</span>
                        <Button size="sm" variant="ghost" className="h-8" onClick={() => copyText(draft.text, 'Draft copied')}><Copy />Copy</Button>
                        <Button size="sm" variant="outline" className="h-8" onClick={() => downloadDocx(draft.title, draft.text)}><Download />.docx</Button>
                      </div>
                      <div className="max-h-[420px] overflow-y-auto px-4 py-3 font-serif text-[15px] leading-7 whitespace-pre-wrap">{draft.text}</div>
                      {!!draft.notes?.length && (
                        <ul className="space-y-1 border-t bg-judgment-soft/40 px-4 py-2.5 text-[13px]">{draft.notes.map((n, i) => <li key={i}>• {n}</li>)}</ul>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <section>
                <div className="flex items-center justify-between pb-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Document</h3>
                  <button onClick={() => copyText(d.text, 'Text copied')} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"><Copy className="size-3" />Copy text</button>
                </div>
                <article className="rounded-xl border bg-card px-5 py-5 font-serif text-[15px] leading-7 whitespace-pre-wrap md:px-8">{d.text}</article>
              </section>
            </div>
            {canCurate && (
              <div className={cn('flex shrink-0 items-center gap-2 border-t px-5 py-3', GLASS)}>
                <Button size="sm" variant="ghost" onClick={remove} disabled={busy} className="text-muted-foreground hover:bg-blocked-soft hover:text-blocked"><Trash2 />Delete</Button>
                <span className="flex-1" />
                {d.approved
                  ? <Button size="sm" variant="outline" onClick={() => patch({ approved: false }, 'Approval withdrawn')} disabled={busy}>Withdraw approval</Button>
                  : <Button size="sm" onClick={() => patch({ approved: true }, 'Approved')} disabled={busy}><Check />Approve</Button>}
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
