'use client';
// Data (firm admins): export the whole firm, restore deleted matters before
// they are removed for good, and legal holds. Matters you are walled from
// are not listed.
import * as React from 'react';
import { toast } from 'sonner';
import { Archive, Loader2, Scale } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NATIVE_SELECT, Panel, Pill, SectionTitle } from '@/components/os/ui';
import { osApi } from '@/lib/os/pb';
import { useLiveList, useUser } from '@/lib/os/hooks';
import { shortDate } from '@/lib/os/format';
import type { DataExportRecord } from '@/lib/os/types';
import { DeleteMatterDialog, ExportStatus, LegalHoldDialog } from '@/components/os/matter/data-exit';
import { DataTable, ErrorNote, Lede, TableSkeleton } from './shared';
import { terms } from '@/lib/os/country';

interface Row { id: string; name: string; number: string; status: string; deleted_at: string; deleted_by: string; purge_after: string; legal_hold: boolean; legal_hold_note: string; legal_hold_at: string; legal_hold_by: string }
interface Data { graceDays: number; deleted: Row[]; matters: Row[]; walled: number }

const STATUS: Record<string, [string, 'ok' | 'run' | 'blocked' | 'muted']> = {
  queued: ['Waiting', 'run'], running: ['Building', 'run'], ready: ['Ready', 'ok'], failed: ['Failed', 'blocked'], expired: ['Expired', 'muted'],
};

export function DataTab() {
  const me = useUser();
  const [data, setData] = React.useState<Data | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(() => { osApi<Data>('/data').then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message)); }, []);
  React.useEffect(load, [load]);
  // Live: the page moves as the engine builds the zip.
  const { items: exports } = useLiveList<DataExportRecord>('data_exports', { filter: `scope = "firm" && requested_by = "${me?.id || ''}"`, sort: '-created', limit: 5, enabled: !!me });
  const [starting, setStarting] = React.useState(false);
  const [busy, setBusy] = React.useState('');
  const [dialog, setDialog] = React.useState<{ kind: 'hold' | 'delete'; row: Row } | null>(null);
  const [pick, setPick] = React.useState('');

  const exportFirm = async () => {
    setStarting(true);
    try { await osApi('/data/exports', { method: 'POST', json: { scope: 'firm' } }); toast.success('Firm export started. We email you when it is ready.'); }
    catch (e: any) { toast.error(e?.message || 'Could not start the export'); } finally { setStarting(false); }
  };
  const restore = async (r: Row) => {
    setBusy(r.id);
    try { await osApi(`/data/matters/${r.id}`, { method: 'PATCH', json: { action: 'restore' } }); toast.success(`${r.name} restored`); load(); }
    catch (e: any) { toast.error(e?.message || 'Could not restore'); } finally { setBusy(''); }
  };

  if (error) return <ErrorNote message={error} />;
  if (!data) return <TableSkeleton rows={3} />;
  const latest = exports[0];
  const live = latest && (latest.status === 'queued' || latest.status === 'running');
  const holds = data.matters.filter((m) => m.legal_hold);
  const chosen = data.matters.find((m) => m.id === pick);

  return (
    <div className="space-y-10">
      <Lede>Export your firm&apos;s data, restore deleted {terms().matters}, and keep {terms().matters} from deletion with a legal hold.</Lede>

      <section>
        <SectionTitle>Export the firm</SectionTitle>
        <Panel className="p-5 sm:p-6">
          <p className="max-w-2xl text-[13.5px] text-muted-foreground">One zip with every {terms().matter} (documents, work product and records), people, the library, templates, playbooks and settings. No passwords or keys. The link stays open for 7 days.{data.walled ? ` ${data.walled} ${terms().matter}${data.walled === 1 ? '' : 's'} you are walled from ${data.walled === 1 ? 'is' : 'are'} left out.` : ''}</p>
          {latest && <div className="mt-4 rounded-lg border bg-background px-4 py-3"><ExportStatus x={latest} /></div>}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
            <Button size="sm" onClick={exportFirm} disabled={starting || !!live}>{(starting || live) && <Loader2 className="animate-spin" />}{live ? 'Exporting…' : 'Export firm data'}</Button>
            <p className="text-xs text-muted-foreground">We email you when it is ready. Large firms take a while.</p>
          </div>
        </Panel>
        {exports.length > 1 && (
          <DataTable className="mt-4">
            <thead><tr><th>Started</th><th>Status</th><th>Size</th><th>Downloads</th></tr></thead>
            <tbody>
              {exports.slice(1).map((x) => {
                const [l, t] = STATUS[x.status] || [x.status, 'muted'];
                return <tr key={x.id}><td className="whitespace-nowrap">{shortDate(x.created)}</td><td><Pill tone={t}>{l}</Pill></td><td className="nums">{x.size ? `${(x.size / 1048576).toFixed(1)} MB` : ''}</td><td className="nums">{x.downloads || 0}</td></tr>;
              })}
            </tbody>
          </DataTable>
        )}
      </section>

      <section>
        <SectionTitle>Deleted {terms().matters}</SectionTitle>
        {!data.deleted.length ? <p className="text-[13px] text-muted-foreground">None. A deleted {terms().matter} stays here for {data.graceDays} days so you can restore it.</p> : (
          <DataTable>
            <thead><tr><th>{terms().Matter}</th><th>Deleted</th><th>Removed for good</th><th /></tr></thead>
            <tbody>
              {data.deleted.map((r) => (
                <tr key={r.id}>
                  <td><div className="font-medium">{r.name}</div><div className="font-mono text-xs text-muted-foreground">{r.number}</div></td>
                  <td className="whitespace-nowrap text-muted-foreground">{shortDate(r.deleted_at)}{r.deleted_by ? ` by ${r.deleted_by}` : ''}</td>
                  <td className="whitespace-nowrap">{r.legal_hold ? <Pill tone="judgment">On hold</Pill> : shortDate(r.purge_after)}</td>
                  <td className="whitespace-nowrap text-right">
                    <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => restore(r)}>{busy === r.id ? <Loader2 className="animate-spin" /> : <Archive />}Restore</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>

      <section>
        <SectionTitle>Legal holds</SectionTitle>
        {holds.length > 0 && (
          <DataTable className="mb-4">
            <thead><tr><th>{terms().Matter}</th><th>Reason</th><th>Since</th><th /></tr></thead>
            <tbody>
              {holds.map((r) => (
                <tr key={r.id}>
                  <td><div className="font-medium">{r.name}</div><div className="font-mono text-xs text-muted-foreground">{r.number}</div></td>
                  <td className="text-muted-foreground">{r.legal_hold_note || ''}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{shortDate(r.legal_hold_at)}{r.legal_hold_by ? ` by ${r.legal_hold_by}` : ''}</td>
                  <td className="whitespace-nowrap text-right"><Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'hold', row: r })}>Lift hold</Button></td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
        <Panel className="p-5">
          <p className="text-[13.5px] text-muted-foreground">A {terms().matter} on hold cannot be deleted, and is not removed if it was deleted already.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <select aria-label={terms().Matter} value={pick} onChange={(e) => setPick(e.target.value)} className={`${NATIVE_SELECT} w-full max-w-sm`}>
              <option value="">Choose a {terms().matter}</option>
              {data.matters.map((m) => <option key={m.id} value={m.id}>{m.name}{m.number ? ` (${m.number})` : ''}{m.legal_hold ? ', on hold' : ''}</option>)}
            </select>
            <Button size="sm" variant="outline" disabled={!chosen || chosen.legal_hold} onClick={() => chosen && setDialog({ kind: 'hold', row: chosen })}><Scale />Place hold</Button>
            <Button size="sm" variant="ghost" disabled={!chosen || chosen.legal_hold} onClick={() => chosen && setDialog({ kind: 'delete', row: chosen })} className="text-destructive hover:text-destructive">Delete {terms().matter}</Button>
          </div>
        </Panel>
      </section>

      {dialog && (dialog.kind === 'hold'
        ? <LegalHoldDialog matter={dialog.row} open onOpenChange={(o) => !o && setDialog(null)} onDone={() => { setPick(''); load(); }} />
        : <DeleteMatterDialog matter={dialog.row} open onOpenChange={(o) => !o && setDialog(null)} onDone={() => { setPick(''); load(); }} />)}
    </div>
  );
}
