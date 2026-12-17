'use client';
// Matter-level actions (the header menu: export, archive, legal hold, delete) and the archived banner. Archiving
// hides the matter from lists, Today and Nyaya Setu; nothing is deleted and a
// restore puts back the status it had.
import * as React from 'react';
import { toast } from 'sonner';
import { Archive, ArchiveRestore, Download, MoreHorizontal, Scale, Trash2 } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useUser } from '@/lib/os/hooks';
import { shortDate } from '@/lib/os/format';
import { isArchived } from '@/lib/os/matter-archive';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DeleteMatterDialog, ExportMatterDialog, LegalHoldDialog, useCanExport, useIsFirmAdmin } from './data-exit';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { MatterRecord } from '@/lib/os/types';
import { useMatter } from './data';
import { Btn } from './bits';
import { terms } from '@/lib/os/country';

/** Partners and admins on the team, and the responsible partner (the server checks the same). */
export function useCanArchive(matter: MatterRecord | null | undefined) {
  const me = useUser();
  return !!me && !!matter && (['partner', 'admin'].includes(me.role) || matter.responsible_partner === me.id);
}

async function setArchived(matter: MatterRecord, archive: boolean) {
  await osApi(`/matters/${matter.id}`, { method: 'PATCH', json: { action: archive ? 'archive' : 'unarchive' } });
}

/** Restore from anywhere (the archived banner, a right-click on an archived matter). */
export async function restoreMatter(matter: MatterRecord) {
  try { await setArchived(matter, false); toast.success(`${matter.name} restored`); return true; } catch (e: any) { toast.error(e.message); return false; }
}

export function MatterActions() {
  const { matter } = useMatter();
  const can = useCanArchive(matter);
  const canExport = useCanExport(matter);
  const admin = useIsFirmAdmin();
  const [confirm, setConfirm] = React.useState(false);
  const [dialog, setDialog] = React.useState<'export' | 'delete' | 'hold' | null>(null);
  if (!matter || !(can || canExport || admin)) return null;
  const archived = isArchived(matter);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button aria-label={`${terms().Matter} actions`} className="grid size-8 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-(--dur-1) hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/[0.05] data-[state=open]:text-foreground"><MoreHorizontal className="size-4" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {canExport && <DropdownMenuItem onSelect={() => setDialog('export')}><Download className="size-4" /> Export {terms().matter}</DropdownMenuItem>}
          {can && !archived && <DropdownMenuItem onSelect={() => setConfirm(true)}><Archive className="size-4" /> Archive {terms().matter}</DropdownMenuItem>}
          {admin && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog('hold')}><Scale className="size-4" /> {matter.legal_hold ? 'Lift legal hold' : 'Legal hold'}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" disabled={!!matter.legal_hold} onSelect={() => setDialog('delete')}><Trash2 className="size-4" /> Delete {terms().matter}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ArchiveMatterDialog matter={matter} open={confirm} onOpenChange={setConfirm} />
      <ExportMatterDialog matter={matter} open={dialog === 'export'} onOpenChange={(o) => setDialog(o ? 'export' : null)} />
      <LegalHoldDialog matter={matter} open={dialog === 'hold'} onOpenChange={(o) => setDialog(o ? 'hold' : null)} />
      <DeleteMatterDialog matter={matter} open={dialog === 'delete'} onOpenChange={(o) => setDialog(o ? 'delete' : null)} onDone={() => { window.location.assign('/matters'); }} />
    </>
  );
}

/** The archive confirmation, shared by the matter header menu and right-click menus. */
export function ArchiveMatterDialog({ matter, open, onOpenChange }: { matter: MatterRecord; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [busy, setBusy] = React.useState(false);
  const archive = async () => {
    setBusy(true);
    try {
      await setArchived(matter, true);
      onOpenChange(false);
      toast.success(`${matter.name} archived. Restore it any time from this page or the Archived filter on ${terms().Matters}.`);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Archive {matter.name}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>It is hidden from {terms().Matters}, the sidebar, Today, deadlines and approvals, and from Nyaya Setu in chat, voice, the phone line and connected apps, unless someone opens it directly or asks for archived {terms().matters}.</p>
              <p>Nyaya Setu starts no new work on it. Nothing is deleted, and you can restore it any time.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void archive(); }}>{busy ? 'Archiving…' : `Archive ${terms().matter}`}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ArchivedBanner() {
  const { matter } = useMatter();
  const can = useCanArchive(matter);
  const [busy, setBusy] = React.useState(false);
  if (!matter || !isArchived(matter)) return null;
  const restore = async () => { setBusy(true); await restoreMatter(matter); setBusy(false); };
  return (
    <div role="status" className="mb-8 flex flex-col gap-3 rounded-xl border bg-card px-5 py-4 sm:flex-row sm:items-center">
      <Archive className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1 text-[13.5px]">
        <p className="font-medium">Archived{matter.archived_at ? ` since ${shortDate(matter.archived_at)}` : ''}</p>
        <p className="mt-0.5 text-muted-foreground">Hidden from lists, Today and Nyaya Setu. Nyaya Setu starts no new work on it, and nothing was deleted.{can ? '' : ` A partner or admin on the ${terms().matter} can restore it.`}</p>
      </div>
      {can && <Btn variant="primary" disabled={busy} onClick={restore}><ArchiveRestore /> {busy ? 'Restoring…' : 'Restore'}</Btn>}
    </div>
  );
}
