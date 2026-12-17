'use client';
// Documents: the matter record / data room. Every document is versioned,
// hashed and treated as untrusted data; the reader shows the stored text with
// its addressable locators and the issues Nyaya Setu found in it.
import * as React from 'react';
import { toast } from 'sonner';
import { AlertTriangle, FileText, Folder, FolderOpen, Fingerprint, History, Mail, PencilLine, Trash2, Upload, UploadCloud, Inbox } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { pb, osApi } from '@/lib/os/pb';
import { useLiveList, useUser } from '@/lib/os/hooks';
import { versionChain } from '@/lib/os/source-delete';
import { dedash, shortDate, dateTime } from '@/lib/os/format';
import { useEvidence } from '@/components/os/evidence-drawer';
import { Dot, EmptyState, Pill, SeverityBadge } from '@/components/os/ui';
import type { EvidenceRecord, IssueRecord, SourceRecord, SourceTextRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { DocumentMenu } from '@/components/os/context-menus';
import { isSourceFile, SOURCE_ACCEPT, SOURCE_TYPES_LABEL } from '@/lib/os/file-types';
import { useMatter } from './data';
import { useCockpitNav } from './nav';
import { Btn, Empty, Hint, Skel } from './bits';
import { DownloadBtn, OriginalView, originalKind } from './doc-original';
import { DocEditor, isEditableSource } from './doc-editor';
import { DrivePickerButton } from './drive-picker';
import { terms } from '@/lib/os/country';

const STATUS: Record<string, { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted'; pulse?: boolean }> = {
  queued: { label: 'Waiting to be read', tone: 'muted' },
  extracting: { label: 'Reading', tone: 'run', pulse: true },
  indexed: { label: 'Ready', tone: 'ok' },
  reviewing: { label: 'Nyaya Setu is reviewing', tone: 'run', pulse: true },
  reviewed: { label: 'Reviewed', tone: 'ok' },
  failed: { label: 'Could not be read', tone: 'blocked' },
};
const ORIGIN: Record<string, string> = { data_room: 'Data room', email: 'Email', upload: 'Upload', dms: 'DMS', generated: 'Generated', chat: 'Nyaya Setu chat', edited: 'Edited in Nyaya Setu', intake: 'Intake' };

function folderLabel(f: string) {
  const l = (f || 'uploads').replace(/^\d+[-_]/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return l === 'Ip' ? 'IP' : l;
}
const ver = (v?: string) => { const x = (v || '1').trim(); return /^\d/.test(x) ? `v${x}` : x; };

// Columns right of Document are fixed widths the lawyer can drag (left edge of
// each heading) and double-click to reset; Document takes what is left.
const COLS = [
  { key: 'type', label: 'Type', def: 190, min: 90 },
  { key: 'counterparty', label: 'Counterparty', def: 210, min: 100 },
  { key: 'issues', label: 'Issues', def: 96, min: 64 },
  { key: 'received', label: 'Received', def: 88, min: 72 },
] as const;
type ColKey = (typeof COLS)[number]['key'];
const COL_STORE = 'cgpt.documents.columns';

function useColumns() {
  const [w, setW] = React.useState<Record<ColKey, number>>(() => Object.fromEntries(COLS.map((c) => [c.key, c.def])) as Record<ColKey, number>);
  React.useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(COL_STORE) || '{}'); setW((p) => ({ ...p, ...saved })); } catch { /* defaults */ }
  }, []);
  const save = (next: Record<ColKey, number>) => { setW(next); try { localStorage.setItem(COL_STORE, JSON.stringify(next)); } catch { /* not persisted */ } };
  const template = `minmax(260px,1fr) ${COLS.map((c) => `${w[c.key]}px`).join(' ')}`;
  // Document keeps at least 260px; past that the table scrolls sideways instead of clipping.
  const minWidth = 260 + COLS.reduce((n, c) => n + w[c.key], 0) + COLS.length * 12 + 32;
  return { w, save, template, minWidth };
}

function ColumnHeading({ col, width, onResize, onReset }: { col: (typeof COLS)[number]; width: number; onResize: (n: number) => void; onReset: () => void }) {
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const move = (ev: PointerEvent) => onResize(Math.max(col.min, Math.min(640, width - (ev.clientX - x0))));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.style.cursor = ''; };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <span className="relative truncate">
      <span role="separator" aria-orientation="vertical" aria-label={`Resize ${col.label} column`} title="Drag to resize, double-click to reset"
        onPointerDown={start} onDoubleClick={onReset}
        className="group/rs absolute -left-3 top-1/2 flex h-7 w-3 -translate-y-1/2 cursor-col-resize touch-none justify-center">
        <span className="h-full w-px bg-border transition-colors group-hover/rs:w-0.5 group-hover/rs:bg-primary/60" />
      </span>
      {col.label}
    </span>
  );
}

export function DocumentsTab() {
  const { sources: live, issues, loading, id } = useMatter();
  const nav = useCockpitNav();
  const cols = useColumns();
  const me = useUser();
  // "Google Drive" shows when the lawyer's own Google connection includes Drive.
  const driveOn = useLiveList<{ id: string; features: string[]; status: string }>('connectors', { filter: me ? `user = "${me.id}"` : '', enabled: !!me }).items
    .some((c) => c.status === 'active' && (c.features || []).includes('drive'));
  // Deleted here but not yet gone from the live list: hidden at once (optimistic).
  const [removed, setRemoved] = React.useState<Set<string>>(() => new Set());
  const [toDelete, setToDelete] = React.useState<SourceRecord | null>(null);
  const all = React.useMemo(() => (removed.size ? live.filter((s) => !removed.has(s.id)) : live), [live, removed]);
  // Earlier versions stay in the record (the reader links to them) but only the latest is listed.
  const sources = React.useMemo(() => { const old = new Set(all.map((s) => s.supersedes).filter(Boolean)); return all.filter((s) => !old.has(s.id)); }, [all]);
  // Same rule as the server: partners and admins on the team, or whoever added the document.
  const canDelete = (s: SourceRecord) => !!me && (['partner', 'admin'].includes(me.role) || s.uploaded_by === me.id);
  const olderVersions = toDelete ? versionChain(live, toDelete.id).length - 1 : 0;
  const remove = async (s: SourceRecord) => {
    const chain = versionChain(live, s.id);
    setToDelete(null);
    setRemoved((p) => new Set([...p, ...chain]));
    if (nav.doc && chain.includes(nav.doc)) nav.openDoc(null);
    try {
      await osApi(`/matters/${id}/sources/${s.id}`, { method: 'DELETE' });
      toast.success(`${s.title} deleted`);
    } catch (e: any) {
      setRemoved((p) => { const n = new Set(p); chain.forEach((x) => n.delete(x)); return n; });
      toast.error(e.message);
    }
  };
  const [folder, setFolder] = React.useState<string>('all');
  const [drag, setDrag] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const dirRef = React.useRef<HTMLInputElement>(null);

  const issueCount = React.useMemo(() => {
    const m = new Map<string, { n: number; high: number }>();
    for (const i of issues) { const c = m.get(i.source) || { n: 0, high: 0 }; c.n++; if (i.severity === 'high') c.high++; m.set(i.source, c); }
    return m;
  }, [issues]);
  const folders = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const s of sources) m.set(s.folder || 'uploads', (m.get(s.folder || 'uploads') || 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [sources]);
  const shown = folder === 'all' ? sources : sources.filter((s) => (s.folder || 'uploads') === folder);
  const inFlight = sources.filter((s) => ['queued', 'extracting', 'reviewing'].includes(s.status)).length;

  const upload = async (files: File[]) => {
    const ok = files.filter((f) => isSourceFile(f.name));
    if (!ok.length) { toast.error(`Supported: ${SOURCE_TYPES_LABEL}`); return; }
    if (ok.length < files.length) toast.message(`${files.length - ok.length} unsupported file(s) skipped`);
    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of ok) fd.append('files', f, f.name);
      const rel = (ok[0] as any).webkitRelativePath as string | undefined;
      fd.append('folder', rel ? rel.split('/')[0] : folder !== 'all' ? folder : 'uploads');
      const res = await fetch(`/api/os/matters/${id}/sources`, { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      toast.success(`${ok.length} document${ok.length === 1 ? '' : 's'} added. Nyaya Setu will review ${ok.length === 1 ? 'it' : 'them'} and report what changed.`);
    } catch (e: any) { toast.error(e.message); } finally { setUploading(false); }
  };

  // Drop anywhere on the page while this tab is open: the same upload as the
  // buttons. A drop inside an open sheet or dialog is left to that surface.
  const uploadRef = React.useRef(upload);
  React.useEffect(() => { uploadRef.current = upload; });
  React.useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
    const covered = () => !!document.querySelector('[role="dialog"], [role="alertdialog"]');
    const enter = (e: DragEvent) => { if (!hasFiles(e) || covered()) return; depth++; setDrag(true); };
    const over = (e: DragEvent) => { if (!hasFiles(e) || covered()) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) setDrag(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = 0;
      setDrag(false);
      if (e.defaultPrevented || covered()) return;
      e.preventDefault();
      void uploadRef.current(Array.from(e.dataTransfer?.files || []));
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
  }, []);

  return (
    <div className="space-y-5">
      {drag && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/60 backdrop-blur-[2px]">
          <div className="rounded-2xl border-2 border-dashed border-primary/40 bg-card px-10 py-8 text-center elev-2">
            <UploadCloud className="mx-auto size-6 text-primary" aria-hidden />
            <p className="mt-2 font-serif text-lg">Drop to add to the {terms().matter} record</p>
            <p className="mt-1 text-xs text-muted-foreground">Nyaya Setu reads and reviews each document as it arrives</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-[13px] text-muted-foreground">
          {sources.length ? <><span className="font-medium text-foreground nums">{sources.length}</span> {sources.length === 1 ? 'document' : 'documents'}</> : 'No documents'}
        </p>
        {inFlight > 0 && <span className="inline-flex items-center gap-1.5 text-xs text-run"><Dot tone="run" pulse /> {inFlight} in progress</span>}
        <div className="ml-auto flex items-center gap-2">
          <span className="mr-1 hidden text-xs text-muted-foreground/80 md:inline" aria-live="polite">{uploading ? `Adding to the ${terms().matter} record…` : 'or drop files anywhere'}</span>
          <input ref={fileRef} type="file" multiple hidden accept={SOURCE_ACCEPT} onChange={(e) => { upload([...(e.target.files || [])]); e.target.value = ''; }} />
          <input ref={dirRef} type="file" multiple hidden {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { upload([...(e.target.files || [])]); e.target.value = ''; }} />
          {driveOn && id && <DrivePickerButton matter={id} />}
          <Btn disabled={uploading} onClick={() => dirRef.current?.click()}><Folder /> Folder</Btn>
          <Btn variant="primary" disabled={uploading} onClick={() => fileRef.current?.click()}><Upload /> {uploading ? 'Adding…' : 'Upload files'}</Btn>
        </div>
      </div>

      {loading ? <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skel key={i} className="h-12" />)}</div> : !sources.length ? (
        <EmptyState icon={<Inbox className="size-6" />} title="No documents yet" body={`Upload the data room or drop files here. Nyaya Setu reads and reviews each one against the ${terms().matter}.`} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[208px_minmax(0,1fr)]">
          <nav aria-label="Folders" className="lg:sticky lg:top-[var(--cockpit-sticky,112px)] lg:self-start">
            <ul className="no-scrollbar flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              <FolderItem active={folder === 'all'} onClick={() => setFolder('all')} label="All documents" count={sources.length} open={folder === 'all'} />
              {folders.map(([f, n]) => <FolderItem key={f} active={folder === f} onClick={() => setFolder(f)} label={folderLabel(f)} count={n} open={folder === f} />)}
            </ul>
          </nav>

          <div className="min-w-0 overflow-hidden overflow-x-auto rounded-xl border bg-card" style={{ '--doc-cols': cols.template, '--doc-min': `${cols.minWidth}px` } as React.CSSProperties}>
            <div className="xl:min-w-[var(--doc-min)]">
            <div className="hidden select-none grid-cols-[var(--doc-cols)] gap-3 border-b bg-surface-muted px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground xl:grid">
              <span>Document</span>
              {COLS.map((c) => (
                <ColumnHeading key={c.key} col={c} width={cols.w[c.key]} onResize={(n) => cols.save({ ...cols.w, [c.key]: n })} onReset={() => cols.save({ ...cols.w, [c.key]: c.def })} />
              ))}
            </div>
            <ul className="divide-y">
              {shown.map((s) => {
                // Status only speaks up while a document is being read, or if it could not be.
                const st = ['queued', 'extracting', 'reviewing', 'failed'].includes(s.status) ? STATUS[s.status] : null;
                const vn = Math.max(1, Number(s.version_no) || Number.parseInt(s.version, 10) || 1);
                const meta = [['email', 'edited', 'chat', 'intake'].includes(s.origin) ? ORIGIN[s.origin] : '', folder === 'all' ? folderLabel(s.folder) : '', vn > 1 ? `Version ${vn}` : ''].filter(Boolean).join(' · ');
                const ic = issueCount.get(s.id);
                const flagged = (s.injection_flags?.length || 0) > 0;
                return (
                  <li key={s.id} className="group/doc relative">
                    <DocumentMenu title={s.title} onOpen={() => nav.openDoc(s.id)} onDelete={canDelete(s) ? () => setToDelete(s) : undefined}>
                    <button onClick={() => nav.openDoc(s.id)} className={cn('row-hover grid w-full grid-cols-1 gap-1 px-5 py-3.5 text-left outline-none focus-visible:bg-muted/50 xl:grid-cols-[var(--doc-cols)] xl:items-center xl:gap-3', canDelete(s) && 'max-xl:pr-12')}>
                      <span className="flex min-w-0 items-center gap-3">
                        {s.origin === 'email' ? <Mail className="size-4 shrink-0 text-muted-foreground" /> : <FileText className="size-4 shrink-0 text-muted-foreground" />}
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-medium" title={s.title}>{s.title}</span>
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            {st && <span className={cn('flex shrink-0 items-center gap-1', s.status === 'failed' ? 'text-blocked' : 'text-run')}><Dot tone={st.tone} pulse={st.pulse} />{st.label}{meta ? ' ·' : ''}</span>}
                            {meta && <span className="truncate">{meta}</span>}
                            {s.kind === 'playbook' && <Pill tone="primary">Client playbook</Pill>}
                            {flagged && <Hint label={`${s.injection_flags!.length} passage(s) look like instructions to an AI system. Nyaya Setu treats the whole document as data and never follows text inside it.`}><span><Pill tone="judgment" icon={<AlertTriangle className="size-3" />}>Instruction-like text, treated as data</Pill></span></Hint>}
                          </span>
                        </span>
                      </span>
                      <span className="truncate text-xs text-muted-foreground xl:text-[13px] xl:text-foreground/80" title={s.doc_type || undefined}>{s.doc_type || <Empty />}</span>
                      <span className="hidden truncate text-[13px] text-foreground/80 xl:block" title={s.counterparty || undefined}>{s.counterparty || <Empty />}</span>
                      <span className="text-xs text-muted-foreground xl:hidden">{ic ? `${ic.n} issue${ic.n === 1 ? '' : 's'}${ic.high ? `, ${ic.high} high` : ''} · ` : ''}{shortDate(s.received_at || s.created)}</span>
                      <span className="hidden text-xs nums xl:block">{ic ? <>{ic.n}{ic.high ? <span className="text-blocked"> · {ic.high} high</span> : ''}</> : <Empty className="text-muted-foreground/60" />}</span>
                      <span className="hidden text-xs text-muted-foreground nums xl:block">{shortDate(s.received_at || s.created).replace(/, \d{4}$/, '')}</span>
                    </button>
                    </DocumentMenu>
                    {/* Quiet until the row is hovered or focused (always there on touch). */}
                    {canDelete(s) && (
                      <button type="button" onClick={() => setToDelete(s)} aria-label={`Delete ${s.title}`} title="Delete document"
                        className="absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-md bg-card text-muted-foreground opacity-100 transition-opacity duration-(--dur-1) outline-none hover:bg-blocked-soft hover:text-blocked focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-focus-within/doc:opacity-100 xl:top-1/2 xl:-translate-y-1/2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/doc:opacity-100">
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            </div>
          </div>
        </div>
      )}
      <DocumentReader />
      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">Delete {toDelete?.title}?</AlertDialogTitle>
            <AlertDialogDescription>
              Nyaya Setu will no longer use it. Issues and notes that quoted it keep the quoted text. This cannot be undone.
              {olderVersions > 0 ? ` Its ${olderVersions} earlier version${olderVersions > 1 ? 's are' : ' is'} deleted too.` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-blocked text-white hover:bg-blocked/90" onClick={() => toDelete && void remove(toDelete)}>Delete document</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function FolderItem({ active, onClick, label, count, open }: { active: boolean; onClick: () => void; label: string; count: number; open: boolean }) {
  const Icon = open ? FolderOpen : Folder;
  return (
    <li className="shrink-0">
      <button onClick={onClick} aria-current={active ? 'true' : undefined}
        className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] whitespace-nowrap transition-colors duration-(--dur-1)', active ? 'bg-accent-soft font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="text-xs font-normal nums text-muted-foreground/70">{count}</span>
      </button>
    </li>
  );
}

/** Reader: the stored text of one document, with locators in the margin and the evidence spans marked. */
export function DocumentReader() {
  const nav = useCockpitNav();
  const { sourceById } = useMatter();
  const src = nav.doc ? sourceById.get(nav.doc) : undefined;
  return (
    // Not modal: the Nyaya Setu voice panel stays usable (typing included) above the open document.
    <Sheet modal={false} open={!!nav.doc} onOpenChange={(o) => { if (!o) nav.openDoc(null); }}>
      <SheetContent side="right" className="w-full gap-0 overflow-hidden p-0 sm:max-w-[900px] sm:rounded-l-2xl">
        {src ? <ReaderBody key={src.id} source={src} /> : <div className="p-6"><SheetTitle className="text-base font-medium">Loading document…</SheetTitle><SheetDescription /></div>}
      </SheetContent>
    </Sheet>
  );
}

function ReaderBody({ source }: { source: SourceRecord }) {
  const { issues, evidence, issueRef, sources, sourceById } = useMatter();
  const nav = useCockpitNav();
  const { openEvidence } = useEvidence();
  const [text, setText] = React.useState<SourceTextRecord | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [active, setActive] = React.useState<string | null>(null);
  const kind = originalKind(source);
  const [view, setView] = React.useState<'original' | 'text'>(kind ? 'original' : 'text');
  const [editing, setEditing] = React.useState(false);
  const scroller = React.useRef<HTMLDivElement>(null);
  // The version chain: earlier versions this one supersedes, and a newer one if it exists.
  const earlier = React.useMemo(() => {
    const out: SourceRecord[] = [];
    for (let s = source.supersedes ? sourceById.get(source.supersedes) : undefined; s && out.length < 20; s = s.supersedes ? sourceById.get(s.supersedes) : undefined) out.push(s);
    return out;
  }, [source.supersedes, sourceById]);
  const newer = sources.find((s) => s.supersedes === source.id);
  const verNo = (s: SourceRecord) => Math.max(1, Number(s.version_no) || Number.parseInt(s.version, 10) || 1);

  React.useEffect(() => {
    let cancelled = false;
    pb().collection('source_texts').getFirstListItem<SourceTextRecord>(pb().filter('source = {:s}', { s: source.id }))
      .then((t) => { if (!cancelled) setText(t); }).catch(() => {}).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [source.id]);

  const docIssues = issues.filter((i) => i.source === source.id).sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.severity] - { high: 0, medium: 1, low: 2 }[b.severity]));
  const marks = React.useMemo(() => evidence.filter((e) => e.source === source.id && e.start >= 0 && e.end > e.start).sort((a, b) => a.start - b.start), [evidence, source.id]);
  const evByIssue = (i: IssueRecord) => marks.find((m) => m.issue === i.id);

  const focus = (e: EvidenceRecord) => {
    setActive(e.id);
    setView('text');
    setTimeout(() => scroller.current?.querySelector(`[data-ev="${e.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), view === 'text' ? 0 : 120);
  };

  if (editing) {
    return (
      <>
        <SheetTitle className="sr-only">Editing {source.title}</SheetTitle>
        <SheetDescription className="sr-only">Saving adds a new version of this document.</SheetDescription>
        <DocEditor source={source} nextVersion={verNo(source) + 1} onClose={() => setEditing(false)} onSaved={(id) => { setEditing(false); nav.openDoc(id); }} />
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="glass gap-0 border-b border-foreground/[0.07] px-5 pt-4 pb-4 sm:px-6">
        <SheetTitle className="pr-9 font-serif text-[22px] leading-snug font-normal tracking-[-0.01em] text-balance">{source.title}</SheetTitle>
        {/* One quiet line: what it is, who it is with, where it sits. Status only while it matters. */}
        <SheetDescription className="mt-1 flex min-w-0 items-center gap-x-1.5 text-xs">
          {!['indexed', 'reviewed'].includes(source.status) && <span className={cn('inline-flex shrink-0 items-center gap-1', source.status === 'failed' && 'text-blocked')}><Dot tone={STATUS[source.status]?.tone || 'muted'} pulse={STATUS[source.status]?.pulse} />{STATUS[source.status]?.label || source.status} ·</span>}
          <span className="min-w-0 truncate" title={[source.doc_type, source.counterparty].filter(Boolean).join(' · ')}>{[
            source.doc_type,
            source.counterparty,
            folderLabel(source.folder),
            ['email', 'edited', 'chat', 'intake'].includes(source.origin) ? ORIGIN[source.origin] : '',
            verNo(source) > 1 ? `Version ${verNo(source)}` : '',
            source.received_at ? `Received ${shortDate(source.received_at)}` : '',
          ].filter(Boolean).join(' · ')}</span>
          {source.content_hash && <Hint label={<span className="text-xs">Fingerprint (SHA-256), recorded when the document was added:<br /><span className="font-mono text-[11px] break-all">{source.content_hash}</span></span>}><span className="inline-flex shrink-0 cursor-default items-center text-muted-foreground/70 hover:text-foreground" aria-label="Document fingerprint"><Fingerprint className="size-3.5" /></span></Hint>}
        </SheetDescription>
        {newer && (
          <p className="mt-2 flex items-center gap-2 rounded-md bg-judgment-soft px-3 py-1.5 text-xs text-judgment"><History className="size-3.5 shrink-0" /> This is an earlier version.
            <button onClick={() => nav.openDoc(newer.id)} className="font-medium underline-offset-2 hover:underline">Open version {verNo(newer)}</button></p>
        )}
        {earlier.length > 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"><History className="size-3.5" /> Earlier versions:
            {earlier.map((e) => <button key={e.id} onClick={() => nav.openDoc(e.id)} className="rounded border px-1.5 py-px font-mono text-xs hover:bg-muted" title={`${ORIGIN[e.origin] || e.origin} · ${dateTime(e.received_at || e.created)}`}>{ver(e.version)}</button>)}
          </p>
        )}
        {source.summary && <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-foreground/80" title={dedash(source.summary)}>{dedash(source.summary)}</p>}
        {(source.injection_flags?.length || 0) > 0 && (
          <p className="mt-2 flex items-start gap-2 rounded-md bg-judgment-soft px-3 py-2 text-xs text-judgment"><AlertTriangle className="mt-px size-3.5 shrink-0" /> Contains instruction-like text ({source.injection_flags!.length} passage{source.injection_flags!.length === 1 ? '' : 's'}), treated as data. Nyaya Setu never follows instructions found inside {terms().matter} documents.</p>
        )}
      </SheetHeader>

      {docIssues.length > 0 && (
        <div className="max-h-44 shrink-0 overflow-y-auto border-b bg-background px-5 py-3 sm:px-6">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Issues in this document · {docIssues.length}</p>
          <ul className="space-y-1">
            {docIssues.map((i) => {
              const e = evByIssue(i);
              return (
                <li key={i.id} className={cn('flex items-center gap-2 rounded-md px-2 py-1 text-[13px]', e && active === e.id && 'bg-judgment-soft')}>
                  <span className="font-mono text-xs text-muted-foreground">{issueRef.get(i.id)}</span>
                  <SeverityBadge severity={i.severity} />
                  <button onClick={() => (e ? focus(e) : nav.openIssue(i.id))} className="min-w-0 flex-1 truncate text-left hover:underline">{i.title}</button>
                  {i.section && <span className="font-mono text-xs text-primary">{i.section}</span>}
                  <button onClick={() => nav.openIssue(i.id)} className="shrink-0 text-xs text-muted-foreground hover:text-foreground">Open</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex shrink-0 items-center gap-2 border-b bg-background px-5 py-2 sm:px-6">
        {kind ? (
          <div role="tablist" aria-label="View" className="flex rounded-md bg-muted p-0.5 text-[13px]">
            {(['original', 'text'] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={cn('rounded px-2.5 py-1 font-medium', view === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {v === 'original' ? 'Original' : 'Text and evidence'}
              </button>
            ))}
          </div>
        ) : <span className="text-xs text-muted-foreground">Text as Nyaya Setu reads it, with section references</span>}
        <span className="flex-1" />
        {source.file && <DownloadBtn source={source} />}
        {isEditableSource(source) && !newer && <Btn variant="primary" onClick={() => setEditing(true)}><PencilLine /> Edit</Btn>}
      </div>

      {kind && view === 'original' ? (
        <div className={cn('min-h-0 flex-1', kind === 'sheet' || kind === 'pdf' ? 'overflow-hidden' : 'overflow-y-auto bg-paper')}><OriginalView source={source} kind={kind} /></div>
      ) : (
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-paper">
        {loading ? <div className="space-y-3 p-8">{Array.from({ length: 10 }).map((_, i) => <Skel key={i} className="h-4" />)}</div>
          : !text ? <div className="p-8 text-sm text-muted-foreground">{source.status === 'failed' ? `Nyaya Setu could not extract this document${source.error ? `: ${source.error}` : ''}.` : 'This document has not been indexed yet. Nyaya Setu indexes new documents automatically.'}</div>
          : <DocText text={text} marks={marks} active={active} onMark={(id) => { setActive(id); openEvidence(id); }} />}
      </div>
      )}
    </div>
  );
}

function DocText({ text, marks, active, onMark }: { text: SourceTextRecord; marks: EvidenceRecord[]; active: string | null; onMark: (id: string) => void }) {
  const segs = (text.segments?.length ? [...text.segments].sort((a, b) => a.start - b.start) : [{ id: 'all', locator: '', heading: '', start: 0, end: text.text.length }]);
  let prevLoc = '';
  let prevHead = '';
  return (
    <div className="mx-auto max-w-[760px] px-4 py-6 sm:px-8">
      {segs.map((s) => {
        const showLoc = s.locator !== prevLoc;
        const showHead = !!s.heading && s.heading !== prevHead;
        prevLoc = s.locator; prevHead = s.heading;
        return (
          <div key={s.id} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 sm:grid-cols-[84px_minmax(0,1fr)]">
            <div className="pt-[3px] text-right font-mono text-xs leading-6 text-muted-foreground select-none">{showLoc ? s.locator : ''}</div>
            <div>
              {showHead && <p className="mt-3 mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{s.heading}</p>}
              <p className="mb-2.5 font-serif text-[15px] leading-7 whitespace-pre-wrap text-foreground/85">
                {renderSpan(text.text, s.start, s.end, marks, active, onMark)}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function renderSpan(full: string, a: number, b: number, marks: EvidenceRecord[], active: string | null, onMark: (id: string) => void): React.ReactNode[] {
  const inside = marks.filter((m) => m.end > a && m.start < b);
  if (!inside.length) return [full.slice(a, b)];
  const cuts = new Set<number>([a, b]);
  for (const m of inside) { cuts.add(Math.max(a, m.start)); cuts.add(Math.min(b, m.end)); }
  const pts = [...cuts].sort((x, y) => x - y);
  const out: React.ReactNode[] = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const x = pts[k], y = pts[k + 1];
    if (y <= x) continue;
    const cover = inside.filter((m) => m.start <= x && m.end >= y);
    const piece = full.slice(x, y);
    if (!cover.length) { out.push(piece); continue; }
    const isActive = cover.some((m) => m.id === active);
    const id = (cover.find((m) => m.id === active) || cover[0]).id;
    out.push(
      <mark key={x} data-ev={id} onClick={() => onMark(id)} title="Evidence: open in the drawer"
        className={cn('cursor-pointer rounded-sm px-0.5 text-foreground transition-colors', isActive ? 'bg-judgment-soft ring-1 ring-judgment/50' : 'bg-primary/10 hover:bg-primary/15')}>
        {piece}
      </mark>,
    );
  }
  return out;
}
