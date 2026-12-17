'use client';
// Super admin: firm offboarding. Export everything to the firm, then delete
// the firm's data after a grace period. The firm must be suspended or
// cancelled first. The export goes to the firm's admins and billing contact
// by email; it is never shown here.
import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel, Pill, Progress, SectionTitle } from '@/components/os/ui';
import { ErrorNote, TableSkeleton } from '@/components/os/admin/shared';
import { NeedsCode, platformApi, shortDate } from './api';
import { Field } from './fields';
import { terms } from '@/lib/os/country';

interface State {
  status: string; offboard_after: string; requested_at: string; note: string; purged_at: string; legal_holds: number;
  defaults: { default: number; min: number; max: number };
  export: { status: string; progress: number; note: string; size: number; expires: string; error: string; downloads: number } | null;
}

const EXPORT: Record<string, [string, 'ok' | 'run' | 'blocked' | 'muted']> = {
  queued: ['Waiting', 'run'], running: ['Building', 'run'], ready: ['Sent to the firm', 'ok'], failed: ['Failed', 'blocked'], expired: ['Link expired', 'muted'],
};

export function OffboardTab({ firm, onChange }: { firm: { id: string; name: string }; onChange: () => void }) {
  const [s, setS] = React.useState<State | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [typed, setTyped] = React.useState('');
  const [days, setDays] = React.useState(30);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => {
    try { const d = await platformApi<State>(`/firms/${firm.id}/offboard`); setS(d); setDays(d.defaults.default); setError(null); }
    catch (e: any) { if (!(e instanceof NeedsCode)) setError(e?.message || 'Could not load'); }
  }, [firm.id]);
  React.useEffect(() => { void load(); }, [load]);
  // Follow the export while it builds.
  React.useEffect(() => {
    if (!s?.export || !['queued', 'running'].includes(s.export.status)) return;
    const t = setInterval(() => { void load(); }, 5000);
    return () => clearInterval(t);
  }, [s?.export?.status, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (init: RequestInit & { json?: unknown }, done: string) => {
    setBusy(true);
    try { setS(await platformApi<State>(`/firms/${firm.id}/offboard`, init)); toast.success(done); setTyped(''); onChange(); }
    catch (e: any) { if (!(e instanceof NeedsCode)) toast.error(e?.message || 'Could not save'); } finally { setBusy(false); }
  };

  if (error) return <ErrorNote message={error} />;
  if (!s) return <TableSkeleton rows={2} />;

  if (s.purged_at) {
    return <Panel className="p-5 sm:p-6"><p className="text-[15px] font-medium">Data removed</p><p className="mt-1 text-[13px] text-muted-foreground">{firm.name}&apos;s {terms().matters}, people and records were deleted on {shortDate(s.purged_at)}. Billing records are kept.</p></Panel>;
  }

  const locked = s.status === 'suspended' || s.status === 'cancelled';
  const x = s.export;
  if (s.offboard_after) {
    const [label, tone]: [string, 'ok' | 'run' | 'blocked' | 'muted'] = x ? EXPORT[x.status] || [x.status, 'muted'] : ['Not started', 'muted'];
    return (
      <div className="space-y-6">
        <Panel className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[15px] font-medium">Deletion on {shortDate(s.offboard_after)}</p>
            <Pill tone="judgment">Offboarding</Pill>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">Everything at {firm.name} is deleted on that date: {terms().matters}, documents, people and records. Billing records are kept.</p>
          {s.note && <p className="mt-3 text-[13px] text-judgment">{s.note}</p>}
          {s.legal_holds > 0 && <p className="mt-3 text-[13px] text-judgment">{s.legal_holds} {terms().matter}{s.legal_holds === 1 ? ' is' : 's are'} on legal hold. Nothing is deleted until the firm lifts every hold.</p>}
          <div className="mt-5 border-t pt-4">
            <SectionTitle>Export to the firm</SectionTitle>
            <div className="flex flex-wrap items-center gap-2"><Pill tone={tone}>{label}</Pill>{x?.status === 'ready' && <span className="text-xs text-muted-foreground">Link open until {shortDate(x.expires)} · {x.downloads} download{x.downloads === 1 ? '' : 's'}</span>}</div>
            {x && ['queued', 'running'].includes(x.status) && <Progress value={Math.max(3, x.progress)} className="mt-3 max-w-sm" />}
            {x?.status === 'failed' && <p className="mt-2 text-[13px] text-blocked">{x.error}</p>}
            {(!x || ['failed', 'expired'].includes(x.status)) && <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => act({ method: 'POST', json: { action: 'retry_export' } }, 'Export started again')}>Send the export again</Button>}
          </div>
        </Panel>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ method: 'DELETE' }, 'Offboarding cancelled')}>{busy && <Loader2 className="animate-spin" />}Cancel offboarding</Button>
          <p className="text-xs text-muted-foreground">The firm stays {s.status}. Reactivate it from Subscription after cancelling.</p>
        </div>
      </div>
    );
  }

  return (
    <Panel className="p-5 sm:p-6">
      <p className="text-[15px] font-medium">Offboard {firm.name}</p>
      <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">We send the firm&apos;s admins and billing contact a full export (link open for 7 days), then delete all of the firm&apos;s data after the grace period. Billing records are kept for tax.</p>
      {!locked ? (
        <p className="mt-4 rounded-lg border bg-background px-4 py-3 text-[13px]">Suspend or cancel the firm first, under Subscription.</p>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="Days before deletion" hint={`${s.defaults.min} to ${s.defaults.max} days.`}><Input type="number" min={s.defaults.min} max={s.defaults.max} value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-9" /></Field>
          <Field label="Type the firm name to confirm"><Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={firm.name} autoComplete="off" spellCheck={false} className="h-9" /></Field>
        </div>
      )}
      {locked && (
        <div className="mt-6 border-t pt-4">
          <Button size="sm" variant="destructive" disabled={busy || typed.trim().toLowerCase() !== firm.name.trim().toLowerCase()} onClick={() => act({ method: 'POST', json: { confirm: typed, days } }, 'Offboarding scheduled. The export is on its way to the firm.')}>
            {busy && <Loader2 className="animate-spin" />}Export and schedule deletion
          </Button>
        </div>
      )}
    </Panel>
  );
}
