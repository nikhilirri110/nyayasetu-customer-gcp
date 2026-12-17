'use client';
// Matter, Notes (spec section 7): many notes per matter, newest first, pinned
// on top, searchable, by kind (note, hearing note, research idea). Earlier
// hearing notes stay readable here as hearing notes. Writes through
// /api/os/matters/:id/notes (multipart, Markdown body plus attachment files).
import * as React from 'react';
import { FileText, Lightbulb, Loader2, NotebookPen, Paperclip, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveList } from '@/lib/os/hooks';
import { shortDate } from '@/lib/os/format';
import type { HearingNoteRecord } from '@/lib/os/types';
import type { MatterNoteRecord, NoteKind } from '@/components/os/round2-types';
import { NATIVE_SELECT, Pill } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useMatter } from '@/components/os/matter/data';
import { useCockpitNav } from '@/components/os/matter/nav';
import { osCall, callError } from '@/components/os/round2-api';
import { attachmentRefs, notePreview, resolveAttachment } from './markdown';
import { NoteEditor, useAttachmentUrls, type PendingFile } from './note-editor';
import { outcomeLabel } from '@/components/os/hearing/outcomes';

export const NOTE_KIND_LABEL: Record<NoteKind, string> = { note: 'Note', hearing: 'Hearing note', idea: 'Research idea' };
const KIND_ICON: Record<NoteKind, React.ReactNode> = { note: <FileText className="size-3.5" />, hearing: <NotebookPen className="size-3.5" />, idea: <Lightbulb className="size-3.5" /> };

/** A note as the list shows it: a round 2 note, or an earlier hearing note (read only). */
type Row = { id: string; kind: NoteKind; title: string; body: string; date: string; pinned: boolean; author?: string; files: number; legacy?: HearingNoteRecord; note?: MatterNoteRecord; outcomes?: string[] };

export function useMatterNotes(matterId: string | undefined) {
  const notes = useLiveList<MatterNoteRecord>('matter_notes', { filter: matterId ? `matter = "${matterId}"` : '', sort: '-created', enabled: !!matterId });
  const legacy = useLiveList<HearingNoteRecord>('hearing_notes', { filter: matterId ? `matter = "${matterId}"` : '', sort: '-held_on', enabled: !!matterId });
  const rows = React.useMemo<Row[]>(() => {
    const out: Row[] = notes.items.filter((n) => !n.deleted_at).map((n) => ({
      id: n.id, kind: n.kind || 'note', title: n.title || '', body: n.body || '', date: n.held_on || n.created, pinned: !!n.pinned, author: n.author, files: (n.files || []).length, note: n, outcomes: n.outcomes || undefined,
    }));
    for (const h of legacy.items) out.push({ id: `hn-${h.id}`, kind: 'hearing', title: h.extracted?.outcome || 'Hearing notes', body: h.text, date: h.held_on || h.created, pinned: false, author: h.user, files: 0, legacy: h });
    return out.sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.date).localeCompare(String(a.date)));
  }, [notes.items, legacy.items]);
  return { rows, loading: notes.loading && legacy.loading, missing: !!notes.error && !notes.items.length };
}

export function NotesTab() {
  const { matter, userById } = useMatter();
  const nav = useCockpitNav();
  const { rows, loading, missing } = useMatterNotes(matter?.id);
  const [q, setQ] = React.useState('');
  const [kind, setKind] = React.useState<'all' | NoteKind>('all');
  const openId = nav.params.get('note');
  const [creating, setCreating] = React.useState<NoteKind | null>(null);
  if (!matter) return null;
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => (kind === 'all' || r.kind === kind) && (!needle || `${r.title} ${r.body}`.toLowerCase().includes(needle)));
  const open = rows.find((r) => r.id === openId) || null;
  const close = () => { setCreating(null); nav.go({ note: null }, false); };

  return (
    <div className="max-w-[920px]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="h-9 pl-8" />
        </div>
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={NATIVE_SELECT}>
          <option value="all">All notes</option>
          {(Object.keys(NOTE_KIND_LABEL) as NoteKind[]).map((k) => <option key={k} value={k}>{NOTE_KIND_LABEL[k]}s</option>)}
        </select>
        <Button size="sm" onClick={() => setCreating('note')} disabled={missing}><Plus />New note</Button>
        <Button size="sm" variant="outline" onClick={() => setCreating('idea')} disabled={missing}><Lightbulb />Research idea</Button>
      </div>
      {missing && <p className="mt-3 text-[12.5px] text-muted-foreground">Rich notes arrive with the next update of this site. Earlier hearing notes are below.</p>}

      <ul className="mt-6 space-y-3">
        {loading && <li className="h-20 animate-pulse rounded-xl bg-muted" />}
        {!loading && !shown.length && <li className="text-[13px] text-muted-foreground">{rows.length ? 'No notes match.' : 'No notes yet. Notes are yours and your team\'s: Nyaya Setu can read them when it answers or drafts.'}</li>}
        {shown.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => nav.go({ note: r.id })} className="block w-full rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted/40">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                <Pill tone={r.kind === 'idea' ? 'judgment' : r.kind === 'hearing' ? 'primary' : 'muted'} icon={KIND_ICON[r.kind]}>{NOTE_KIND_LABEL[r.kind]}</Pill>
                {r.pinned && <span className="inline-flex items-center gap-1 text-primary"><Pin className="size-3" />Pinned to the journey</span>}
                <span>{shortDate(r.date)}</span>
                {r.author && userById(r.author) && <span>· {userById(r.author)!.name}</span>}
                {r.files > 0 && <span className="inline-flex items-center gap-1">· <Paperclip className="size-3" />{r.files}</span>}
              </div>
              {r.title && <p className="mt-1.5 text-[14px] font-medium">{r.title}</p>}
              {!!r.outcomes?.length && <p className="mt-1 text-[12.5px] text-muted-foreground">{r.outcomes.map(outcomeLabel).join(', ')}</p>}
              <p className="mt-1 line-clamp-2 text-[13px] text-muted-foreground">{notePreview(r.body) || 'Empty note'}</p>
            </button>
          </li>
        ))}
      </ul>

      <Sheet open={!!open || !!creating} onOpenChange={(o) => { if (!o) close(); }}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-2xl">
          <SheetTitle className="sr-only">{open ? 'Note' : 'New note'}</SheetTitle>
          <SheetDescription className="sr-only">Write a rich note with images and files.</SheetDescription>
          {open?.legacy ? <LegacyNote h={open.legacy} /> : (
            <NoteForm key={open?.id || `new-${creating}`} matterId={matter.id} note={open?.note || null} kind={open?.note?.kind || creating || 'note'} onDone={close} />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function LegacyNote({ h }: { h: HearingNoteRecord }) {
  return (
    <div className="space-y-3 p-6">
      <Pill tone="primary" icon={<NotebookPen className="size-3.5" />}>Hearing note</Pill>
      <p className="text-[12.5px] text-muted-foreground">{shortDate(h.held_on || h.created)}{h.origin === 'dictated' ? ' · dictated' : ''}</p>
      {h.extracted?.outcome && <p className="text-[14px] font-medium">{h.extracted.outcome}</p>}
      <p className="whitespace-pre-wrap text-[14px] leading-6">{h.text}</p>
      <p className="text-[12px] text-muted-foreground">Earlier hearing notes are read only.</p>
    </div>
  );
}

function NoteForm({ matterId, note, kind: kind0, onDone }: { matterId: string; note: MatterNoteRecord | null; kind: NoteKind; onDone: () => void }) {
  const [title, setTitle] = React.useState(note?.title || '');
  const [kind, setKind] = React.useState<NoteKind>(kind0);
  const [body, setBody] = React.useState(note?.body || '');
  const [pending, setPending] = React.useState<PendingFile[]>([]);
  const [remove, setRemove] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState('');
  const urls = useAttachmentUrls(note);
  React.useEffect(() => () => pending.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const stored = (note?.files || []).filter((f) => !remove.includes(f));
  const referenced = attachmentRefs(body);
  // Files that are not an inline image or link stay listed so they can be removed.
  const listed = stored.filter((f) => !referenced.some((r) => resolveAttachment(r, [f]) === f));

  const save = async () => {
    setBusy('save');
    const fd = new FormData();
    // Upload only what the note still references (a pasted image deleted again is not sent).
    const toSend = pending.filter((p) => referenced.includes(p.name));
    if (note) {
      fd.append('action', 'update');
      fd.append('title', title);
      fd.append('kind', kind);
      fd.append('body', body);
      for (const p of toSend) fd.append('files', p.file, p.name);
      for (const r of remove) fd.append('remove', r);
    } else {
      fd.append('kind', kind);
      fd.append('title', title);
      fd.append('body', body);
      for (const p of toSend) fd.append('files', p.file, p.name);
    }
    const r = await osCall(note ? `/matters/${matterId}/notes/${note.id}` : `/matters/${matterId}/notes`, { form: fd });
    setBusy('');
    if (!r.ok) { toast.error(callError(r)); return; }
    toast.success('Note saved');
    onDone();
  };
  const act = async (action: 'pin' | 'unpin' | 'delete') => {
    if (!note) return;
    setBusy(action);
    const fd = new FormData();
    fd.append('action', action);
    const r = await osCall(`/matters/${matterId}/notes/${note.id}`, { form: fd });
    setBusy('');
    if (!r.ok) { toast.error(callError(r)); return; }
    toast.success(action === 'delete' ? 'Note deleted' : action === 'pin' ? 'Pinned to the journey' : 'Unpinned');
    if (action === 'delete') onDone();
  };

  return (
    <div className="flex min-h-full flex-col">
      <div className="space-y-3 border-b p-5 pr-12">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" aria-label="Title" maxLength={200} className="h-10 border-0 px-0 text-[18px] font-medium shadow-none focus-visible:ring-0" />
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Kind of note" value={kind} onChange={(e) => setKind(e.target.value as NoteKind)} className={NATIVE_SELECT}>
            {(Object.keys(NOTE_KIND_LABEL) as NoteKind[]).map((k) => <option key={k} value={k}>{NOTE_KIND_LABEL[k]}</option>)}
          </select>
          {note && <span className="text-[12px] text-muted-foreground">{shortDate(note.held_on || note.created)}</span>}
          {note && (
            <div className="ml-auto flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => act(note.pinned ? 'unpin' : 'pin')} disabled={!!busy}>{busy === 'pin' || busy === 'unpin' ? <Loader2 className="animate-spin" /> : note.pinned ? <PinOff /> : <Pin />}{note.pinned ? 'Unpin' : 'Pin to journey'}</Button>
              <Button size="sm" variant="ghost" onClick={() => act('delete')} disabled={!!busy} className="text-blocked"><Trash2 />Delete</Button>
            </div>
          )}
        </div>
      </div>
      <div className="flex-1 p-5">
        {urls.ready ? (
          <NoteEditor label="Note" markdown={body} resolve={urls.resolve} takenNames={[...(note?.files || []), ...pending.map((p) => p.name)]}
            onChange={setBody} onAttach={(p) => setPending((x) => [...x, p])} placeholder={kind === 'idea' ? 'Law to use, evidence to collect, arguments to make' : 'Write, paste a photo or drop a file'} minHeight="min-h-[320px]" />
        ) : <div className="h-40 animate-pulse rounded-xl bg-muted" />}
        {(listed.length > 0 || remove.length > 0) && (
          <div className="mt-4">
            <p className="text-[12px] font-medium text-muted-foreground">Attached</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {listed.map((f) => (
                <li key={f} className="inline-flex items-center gap-1 rounded-full border py-1 pr-1 pl-3 text-[12.5px]">
                  <a href={urls.resolve(f) || '#'} target="_blank" rel="noopener noreferrer" className="hover:underline">{f}</a>
                  <button type="button" onClick={() => setRemove((x) => [...x, f])} aria-label={`Remove ${f}`} className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06]"><Trash2 className="size-3" /></button>
                </li>
              ))}
            </ul>
            {remove.length > 0 && <p className="mt-1 text-[12px] text-muted-foreground">{remove.length} file{remove.length === 1 ? '' : 's'} will be removed when you save. <button type="button" className="text-primary hover:underline" onClick={() => setRemove([])}>Keep them</button></p>}
          </div>
        )}
      </div>
      <div className="sticky bottom-0 flex items-center gap-2 border-t bg-background/90 p-4 backdrop-blur">
        <Button size="sm" onClick={save} disabled={!!busy || (!body.trim() && !title.trim())}>{busy === 'save' && <Loader2 className="animate-spin" />}Save</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
        <span className={cn('ml-auto text-[12px] text-muted-foreground', !pending.length && 'hidden')}>{pending.length} new file{pending.length === 1 ? '' : 's'} to upload</span>
      </div>
    </div>
  );
}
