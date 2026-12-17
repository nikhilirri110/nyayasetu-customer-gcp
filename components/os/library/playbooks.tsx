'use client';
// Playbooks: the firm's negotiating positions. List → open → edit positions
// inline. "Import from a document" has Nyaya Setu read a firm policy into positions
// for the lawyer to review before anything is saved.
import * as React from 'react';
import { toast } from 'sonner';
import { ArrowLeft, FileUp, BookMarked, Trash2, Loader2 } from 'lucide-react';
import { useLiveList } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import type { PlaybookRecord } from '@/lib/os/types';
import { relTime } from '@/lib/os/format';
import { useShellData } from '@/components/os/shell/shell-data';
import { EmptyState, Pill } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { PositionsTable, type Position } from './positions-table';
import { GLASS, upload, useCanCurate, Working } from './shared';
import { useLibParams } from './params';
import { terms } from '@/lib/os/country';

const norm = (p: any): Position => ({
  topic: String(p?.topic || ''), preferred: String(p?.preferred || ''), fallback: String(p?.fallback || ''),
  escalate: String(p?.escalate || p?.escalate_if || ''), severity: ['high', 'medium', 'low'].includes(p?.severity) ? p.severity : 'medium',
});

export function Playbooks() {
  const { pb: openId, set } = useLibParams();
  const { items, loading } = useLiveList<PlaybookRecord>('playbooks', { sort: 'name' });
  const { matters } = useShellData();
  const canCurate = useCanCurate();
  const [importing, setImporting] = React.useState(false);
  const open = items.find((p) => p.id === openId);

  if (openId && (open || loading)) {
    return open ? <PlaybookEditor key={open.id} playbook={open} onBack={() => set({ pb: null })} usedOn={matters.filter((m) => m.playbook === open.id).map((m) => m.name)} /> : <ListSkeleton />;
  }

  return (
    <div>
      {(loading || !!items.length) && (
        <div className="mb-4 flex min-h-9 items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground nums">{loading ? '' : `${items.length} playbook${items.length === 1 ? '' : 's'}`}</p>
          {canCurate && !!items.length && <Button size="sm" variant="outline" onClick={() => setImporting(true)}><FileUp />Import from a document</Button>}
        </div>
      )}
      <div>
        {loading ? <ListSkeleton /> : !items.length ? (
          <EmptyState icon={<BookMarked />} title="No playbooks yet" body="Import a firm policy and Nyaya Setu reads it into positions for you to review."
            action={canCurate ? <Button size="sm" onClick={() => setImporting(true)}><FileUp />Import from a document</Button> : undefined} />
        ) : (
          <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">
            {items.map((p) => {
              const used = matters.filter((m) => m.playbook === p.id).length;
              return (
                <li key={p.id}>
                  <button onClick={() => set({ pb: p.id }, { push: true })} className="flex w-full items-center gap-4 px-5 py-4 text-left row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-medium leading-snug">{p.name}</span>
                      <span className="mt-1 block truncate text-[12.5px] text-muted-foreground">{[p.practice, `${(p.positions || []).length} positions`, p.updated && `edited ${relTime(p.updated)}`].filter(Boolean).join(' · ')}</span>
                    </span>
                    {used > 0 && <Pill tone="primary">{used} {terms().matter}{used === 1 ? '' : 's'}</Pill>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <ImportSheet open={importing} onOpenChange={setImporting} onSaved={(id) => { setImporting(false); set({ pb: id }, { push: true }); }} />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="divide-y overflow-hidden rounded-xl border bg-card" aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-2 px-5 py-4">
          <div className="h-3.5 w-64 max-w-full animate-pulse rounded bg-muted" />
          <div className="h-3 w-40 animate-pulse rounded bg-muted/70" />
        </div>
      ))}
    </div>
  );
}

function PlaybookEditor({ playbook, onBack, usedOn }: { playbook: PlaybookRecord; onBack: () => void; usedOn: string[] }) {
  const canCurate = useCanCurate();
  const [baseline, setBaseline] = React.useState(() => ({ name: playbook.name, practice: playbook.practice || '', positions: (playbook.positions || []).map(norm) }));
  const [draft, setDraft] = React.useState(baseline);
  const [saving, setSaving] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const save = async () => {
    const positions = draft.positions.filter((p) => p.topic.trim());
    if (!draft.name.trim()) { toast.error('Name the playbook'); return; }
    setSaving(true);
    try {
      const next = { name: draft.name.trim(), practice: draft.practice, positions };
      await osApi(`/library/playbooks/${playbook.id}`, { method: 'PATCH', json: next });
      setDraft(next); setBaseline(next);
      toast.success('Playbook saved');
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete “${playbook.name}”? This cannot be undone.`)) return;
    setDeleting(true);
    try { await osApi(`/library/playbooks/${playbook.id}`, { method: 'DELETE' }); toast.success('Playbook deleted'); onBack(); }
    catch (e: any) { toast.error(e.message); setDeleting(false); }
  };

  return (
    <div className="pb-20">
      <button onClick={onBack} className="-ml-1 inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="size-4" aria-hidden />Playbooks</button>
      <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 flex-1">
          {canCurate ? (
            <textarea value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value.replace(/\n/g, ' ') })} aria-label="Playbook name" rows={1}
              className="-mx-1.5 block w-full resize-none rounded-md border border-transparent bg-transparent px-1.5 font-serif text-[26px] leading-tight tracking-[-0.01em] outline-none [field-sizing:content] hover:border-border focus:border-ring/50 focus:ring-2 focus:ring-ring/20" />
          ) : <h2 className="font-serif text-[26px] leading-tight tracking-[-0.01em]">{playbook.name}</h2>}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
            {canCurate ? (
              <input value={draft.practice} onChange={(e) => setDraft({ ...draft, practice: e.target.value })} placeholder="Practice" aria-label="Practice"
                className="-mx-1.5 min-w-24 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 outline-none [field-sizing:content] hover:border-border focus:border-ring/50" />
            ) : playbook.practice && <span>{playbook.practice}</span>}
            <span>{draft.positions.length} positions</span>
            {usedOn.length > 0 && <span>Used on {usedOn.join(', ')}</span>}
          </div>
        </div>
        {canCurate && (
          <Button size="sm" variant="ghost" onClick={remove} disabled={deleting || usedOn.length > 0} title={usedOn.length ? `In use on a ${terms().matter}` : undefined}
            className="self-start text-muted-foreground hover:bg-blocked-soft hover:text-blocked">
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}Delete
          </Button>
        )}
      </div>

      <div className="mt-8">
        <PositionsTable rows={draft.positions} onChange={(positions) => setDraft({ ...draft, positions })} readOnly={!canCurate} />
      </div>

      {playbook.content && (
        <details className="mt-8 rounded-xl border bg-card">
          <summary className="cursor-pointer px-5 py-3.5 text-[13px] font-medium">Source text</summary>
          <div className="max-h-[480px] overflow-y-auto border-t px-5 py-4 font-serif text-[15px] leading-7 whitespace-pre-wrap">{playbook.content}</div>
        </details>
      )}

      {canCurate && dirty && (
        <div className={cn('fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-[560px] items-center gap-3 rounded-xl border px-4 py-2.5 md:bottom-5', GLASS)}>
          <span className="flex-1 text-[13px]">Unsaved changes</span>
          <Button size="sm" variant="ghost" onClick={() => setDraft(baseline)}>Discard</Button>
          <Button size="sm" onClick={save} disabled={saving}>{saving && <Loader2 className="animate-spin" />}Save</Button>
        </div>
      )}
    </div>
  );
}

type Extracted = { name: string; practice: string; positions: Position[]; content: string };

function ImportSheet({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: (id: string) => void }) {
  const [file, setFile] = React.useState<File | null>(null);
  const [reading, setReading] = React.useState(false);
  const [result, setResult] = React.useState<Extracted | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [drag, setDrag] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => { if (!open) { setFile(null); setResult(null); setError(null); setReading(false); } }, [open]);

  const read = async (f: File) => {
    setFile(f); setReading(true); setError(null);
    try {
      const form = new FormData();
      form.append('file', f);
      const out = await upload<any>('/library/playbooks/import', form);
      setResult({ name: out.name, practice: out.practice, positions: (out.positions || []).map(norm), content: out.content });
    } catch (e: any) { setError(e.message); } finally { setReading(false); }
  };

  const save = async () => {
    if (!result) return;
    setSaving(true);
    try {
      const { id } = await osApi<{ id: string }>('/library/playbooks', { method: 'POST', json: { ...result, positions: result.positions.filter((p) => p.topic.trim()) } });
      toast.success('Playbook saved');
      onSaved(id);
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className={cn('w-full gap-0 p-0 sm:max-w-[min(1040px,92vw)]')}>
        <div className={cn('shrink-0 border-b px-5 py-4 pr-12', GLASS)}>
          <SheetTitle className="text-lg font-semibold">Import a playbook</SheetTitle>
          <SheetDescription className="text-[13px]">Word, PDF or text. You review every position before saving.</SheetDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {!result && !reading && (
            <label
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) read(f); }}
              className={cn('flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center transition-colors', drag ? 'border-primary bg-primary/5' : 'hover:bg-muted/40')}>
              <FileUp className="size-6 text-muted-foreground" />
              <span className="mt-3 text-sm font-medium">Choose a file or drop it here</span>
              <span className="mt-1 text-xs text-muted-foreground">.docx · .pdf · .txt · .md</span>
              <input ref={inputRef} type="file" accept=".docx,.pdf,.txt,.md" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = ''; }} />
            </label>
          )}
          {reading && <Working label={`Nyaya Setu is reading ${file?.name || 'the document'} for positions…`} />}
          {error && (
            <div role="alert" className="mt-3 rounded-lg bg-blocked-soft px-3.5 py-2.5 text-[13px] text-blocked">
              {error} <button className="ml-2 underline underline-offset-2" onClick={() => { setError(null); setFile(null); }}>Try another file</button>
            </div>
          )}
          {result && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_240px]">
                <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Name</span>
                  <Input value={result.name} onChange={(e) => setResult({ ...result, name: e.target.value })} /></label>
                <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Practice</span>
                  <Input value={result.practice} onChange={(e) => setResult({ ...result, practice: e.target.value })} /></label>
              </div>
              <p className="text-[13px] text-muted-foreground">{result.positions.length} positions read from {file?.name}. Edit, add or delete before saving.</p>
              <PositionsTable rows={result.positions} onChange={(positions) => setResult({ ...result, positions })} />
            </div>
          )}
        </div>
        {result && (
          <div className={cn('flex shrink-0 items-center justify-end gap-2 border-t px-5 py-3', GLASS)}>
            <Button size="sm" variant="ghost" onClick={() => { setResult(null); setFile(null); }}>Start over</Button>
            <Button size="sm" onClick={save} disabled={saving || !result.name.trim() || !result.positions.length}>{saving && <Loader2 className="animate-spin" />}Save playbook</Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
