'use client';
// Matter export, delete and legal hold (the matter header menu). Export:
// partners and admins on the matter. Delete and legal hold: firm admins.
// The server checks the same (lib/os/data-exit.ts).
import * as React from 'react';
import { toast } from 'sonner';
import { Download, Loader2 } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useLiveList, useUser } from '@/lib/os/hooks';
import { shortDate } from '@/lib/os/format';
import { GRACE_DAYS, namesMatch, onHold } from '@/lib/os/data-exit';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/os/ui';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { DataExportRecord, MatterRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

export function useCanExport(matter: MatterRecord | null | undefined) {
  const me = useUser();
  return !!me && !!matter && (['partner', 'admin'].includes(me.role) || matter.responsible_partner === me.id);
}
export function useIsFirmAdmin() { return useUser()?.role === 'admin'; }

export const bytes = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Open a one-time link for a ready export: the browser downloads the zip straight from the server. */
export async function downloadExport(id: string) {
  try {
    const { url } = await osApi<{ url: string }>(`/data/exports/${id}/link`, { method: 'POST' });
    window.location.assign(url);
  } catch (e: any) { toast.error(e?.message || 'Could not start the download'); }
}

/** Where an export stands, in one line, with Download when it is ready. */
export function ExportStatus({ x }: { x: Pick<DataExportRecord, 'id' | 'status' | 'progress' | 'note' | 'size' | 'expires' | 'error'> }) {
  if (x.status === 'queued' || x.status === 'running') {
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{x.note || (x.status === 'queued' ? 'Waiting to start' : 'Building the zip')}</p>
        <Progress value={Math.max(3, x.progress || 0)} />
      </div>
    );
  }
  if (x.status === 'failed') return <p className="text-[13px] text-blocked">{x.error || 'The export failed.'}</p>;
  if (x.status === 'expired') return <p className="text-[13px] text-muted-foreground">Expired. Start a new export.</p>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => void downloadExport(x.id)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-medium text-primary-foreground shadow-sm hover:bg-primary/90">
        <Download className="size-4" />Download{x.size ? ` (${bytes(x.size)})` : ''}
      </button>
      <span className="text-xs text-muted-foreground">Until {shortDate(x.expires)}</span>
    </div>
  );
}

export function ExportMatterDialog({ matter, open, onOpenChange }: { matter: MatterRecord; open: boolean; onOpenChange: (o: boolean) => void }) {
  const me = useUser();
  const { items } = useLiveList<DataExportRecord>('data_exports', { filter: `matter = "${matter.id}" && requested_by = "${me?.id || ''}"`, sort: '-created', limit: 1, enabled: open && !!me });
  const latest = items[0];
  const live = latest && (latest.status === 'queued' || latest.status === 'running' || latest.status === 'ready');
  const [busy, setBusy] = React.useState(false);
  const start = async () => {
    setBusy(true);
    try { await osApi('/data/exports', { method: 'POST', json: { scope: 'matter', matter: matter.id } }); toast.success('Export started. We email you when it is ready.'); }
    catch (e: any) { toast.error(e?.message || 'Could not start the export'); } finally { setBusy(false); }
  };
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Export {matter.name}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>A zip with every document, each work product in Word and Markdown, and the {terms().matter} record: parties, deadlines, tasks, issues, notes, approvals and the audit trail.</p>
              <p>Large {terms().matters} take a few minutes. The download stays open for 2 days.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {latest && <div className="rounded-lg border bg-card px-4 py-3"><ExportStatus x={latest} /></div>}
        <AlertDialogFooter>
          <AlertDialogCancel>Close</AlertDialogCancel>
          {!live && <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void start(); }}>{busy ? 'Starting…' : latest ? 'Export again' : 'Start export'}</AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Delete with the matter name typed. Restorable for 30 days by a firm admin (Governance, Data). */
export function DeleteMatterDialog({ matter, open, onOpenChange, onDone }: { matter: Pick<MatterRecord, 'id' | 'name' | 'legal_hold'>; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const [typed, setTyped] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (!open) setTyped(''); }, [open]);
  const held = onHold(matter);
  const ok = namesMatch(typed, matter.name) && !held;
  const run = async () => {
    setBusy(true);
    try {
      await osApi(`/data/matters/${matter.id}`, { method: 'PATCH', json: { action: 'delete', confirm: typed } });
      onOpenChange(false);
      toast.success(`${matter.name} deleted. A firm admin can restore it for ${GRACE_DAYS} days.`);
      onDone?.();
    } catch (e: any) { toast.error(e?.message || 'Could not delete'); } finally { setBusy(false); }
  };
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {matter.name}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>It disappears for everyone at once, Nyaya Setu included. A firm admin can restore it for {GRACE_DAYS} days.</p>
              <p>After that, its documents, work product, conversation and records are deleted for good. Only a note that it existed is kept.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {held ? (
          <p role="alert" className="rounded-lg border border-judgment/30 bg-judgment-soft px-3 py-2 text-[13px]">This {terms().matter} is on legal hold. Remove the hold first.</p>
        ) : (
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium">Type the {terms().matter} name to confirm</span>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={matter.name} autoComplete="off" spellCheck={false} className="h-9" />
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy || !ok} onClick={(e) => { e.preventDefault(); void run(); }} className="bg-destructive text-white hover:bg-destructive/90">{busy ? 'Deleting…' : `Delete ${terms().matter}`}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Place or lift a legal hold. While held, the matter cannot be deleted or purged. */
export function LegalHoldDialog({ matter, open, onOpenChange, onDone }: { matter: Pick<MatterRecord, 'id' | 'name' | 'legal_hold'>; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const held = onHold(matter);
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (!open) setNote(''); }, [open]);
  const run = async () => {
    setBusy(true);
    try {
      await osApi(`/data/matters/${matter.id}`, { method: 'PATCH', json: held ? { action: 'release' } : { action: 'hold', note } });
      onOpenChange(false);
      toast.success(held ? 'Legal hold lifted' : 'Legal hold placed');
      onDone?.();
    } catch (e: any) { toast.error(e?.message || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{held ? `Lift the legal hold on ${matter.name}?` : `Place ${matter.name} on legal hold?`}</AlertDialogTitle>
          <AlertDialogDescription>{held ? `The ${terms().matter} can be deleted again.` : `No one can delete it, and a deleted ${terms().matter} is not purged, until the hold is lifted.`}</AlertDialogDescription>
        </AlertDialogHeader>
        {!held && (
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium">Reason <span className="font-normal text-muted-foreground">(optional)</span></span>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Litigation, regulator request, retention period" />
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void run(); }}>{busy ? 'Saving…' : held ? 'Lift hold' : 'Place hold'}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
