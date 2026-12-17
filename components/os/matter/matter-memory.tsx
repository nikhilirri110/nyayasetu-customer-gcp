'use client';
// Matter memory: preferences and facts Nyaya Setu keeps in mind for this matter.
// Nyaya Setu learns them from the conversation; the team can add, edit or remove
// them. Firm standards (Library > Firm memory) apply on top.
import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Bookmark, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { pb, osApi } from '@/lib/os/pb';
import { useLiveList } from '@/lib/os/hooks';
import type { MemoryRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { Btn } from './bits';
import { terms } from '@/lib/os/country';

/** All memory tied to this matter (matter scope + firm suggestions made here) and the firm's standards. */
export function useMatterMemory(matterId: string) {
  const f = React.useMemo(() => pb().filter('matter = {:m} || (scope = "firm" && status = "active")', { m: matterId }), [matterId]);
  const { items, loading } = useLiveList<MemoryRecord>('memories', { filter: f, sort: 'created' });
  return {
    loading,
    all: items,
    matter: items.filter((m) => m.scope === 'matter'),
    firmActive: items.filter((m) => m.scope === 'firm' && m.status === 'active'),
    ids: new Set(items.map((m) => m.id)),
  };
}

export function MemoryPanel({ matterId, memory }: { matterId: string; memory: ReturnType<typeof useMatterMemory> }) {
  const [draft, setDraft] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const add = async () => {
    const text = draft.trim();
    if (text.length < 3) return;
    setSaving(true);
    try { await osApi('/memory', { method: 'POST', json: { scope: 'matter', matter: matterId, text } }); setDraft(''); } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };
  return (
    <div className="px-4 py-3.5">
      {memory.matter.length ? (
        <ul className="space-y-1">
          {memory.matter.map((m) => <MemoryRow key={m.id} m={m} />)}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nothing yet. Tell Nyaya Setu how you want this {terms().matter} handled (for example, &ldquo;the client prefers updates in Spanish&rdquo;) and it will keep it in mind for every answer, draft and review.</p>
      )}
      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="mt-2.5 flex items-center gap-2">
        <label htmlFor="mem-add" className="sr-only">Add to {terms().matter} memory</label>
        <input id="mem-add" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} placeholder={`Add something Nyaya Setu should remember about this ${terms().matter}`}
          className="h-8 min-w-0 flex-1 rounded-md border bg-card px-2.5 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
        <Btn type="submit" disabled={saving || draft.trim().length < 3}><Plus /> Add</Btn>
      </form>
      <p className="mt-2.5 text-muted-foreground">
        {memory.firmActive.length ? `${memory.firmActive.length} firm standard${memory.firmActive.length > 1 ? 's' : ''} also appl${memory.firmActive.length > 1 ? 'y' : 'ies'}. ` : `Firm-wide standards apply to every ${terms().matter}. `}
        <Link href="/library?tab=memory" className="text-primary underline-offset-2 hover:underline">Firm memory</Link>
      </p>
    </div>
  );
}

function MemoryRow({ m }: { m: MemoryRecord }) {
  const [editing, setEditing] = React.useState(false);
  const [text, setText] = React.useState(m.text);
  const save = async () => {
    try { await osApi(`/memory/${m.id}`, { method: 'PATCH', json: { text } }); setEditing(false); } catch (e: any) { toast.error(e.message); }
  };
  const remove = async () => {
    try { await osApi(`/memory/${m.id}`, { method: 'DELETE' }); } catch (e: any) { toast.error(e.message); }
  };
  if (editing) {
    return (
      <li className="flex items-center gap-1.5">
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} aria-label="Edit memory"
          onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { setEditing(false); setText(m.text); } }}
          className="h-8 min-w-0 flex-1 rounded-md border bg-card px-2 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
        <Btn variant="ghost" className="size-7 px-0" onClick={save} aria-label="Save"><Check /></Btn>
        <Btn variant="ghost" className="size-7 px-0" onClick={() => { setEditing(false); setText(m.text); }} aria-label="Cancel"><X /></Btn>
      </li>
    );
  }
  return (
    <li className="group flex items-start gap-2 rounded-md py-1 text-[13px] text-foreground">
      <Bookmark className="mt-0.5 size-3.5 shrink-0 text-lisa-accent" aria-hidden />
      <span className="flex-1">{m.text}{m.origin === 'lisa' && <span className="ml-1.5 text-xs text-muted-foreground">learned from the conversation</span>}</span>
      <span className="flex shrink-0 gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <button onClick={() => setEditing(true)} aria-label="Edit" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="size-3" /></button>
        <button onClick={remove} aria-label="Forget" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-blocked"><Trash2 className="size-3" /></button>
      </span>
    </li>
  );
}

/** Under an answer: what Nyaya Setu just remembered, with undo. */
export function RememberedNote({ a, exists }: { a: { label: string; memory?: string; scope?: string }; exists: boolean }) {
  const firm = a.scope === 'firm';
  const undo = async () => {
    if (!a.memory) return;
    try { await osApi(`/memory/${a.memory}`, { method: 'DELETE' }); } catch (e: any) { toast.error(e.message); }
  };
  return (
    <div className={cn('mt-3 flex items-start gap-2 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground', !exists && 'opacity-60')}>
      <Bookmark className="mt-0.5 size-3.5 shrink-0 text-lisa-accent" aria-hidden />
      <span className={cn('flex-1', !exists && 'line-through')}>
        {firm ? 'Suggested as a firm standard' : `Remembered for this ${terms().matter}`}: <span className="text-foreground">{a.label}</span>
        {firm && exists && <span> (a partner, admin or knowledge lead can adopt it in Firm memory)</span>}
      </span>
      {exists ? <button onClick={undo} className="shrink-0 font-medium text-foreground/80 hover:text-foreground hover:underline">Undo</button> : <span className="shrink-0">Forgotten</span>}
    </div>
  );
}
