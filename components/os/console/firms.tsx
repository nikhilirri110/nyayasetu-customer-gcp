'use client';
// Nyaya Setu console: every firm instance, what it uses and how the server is doing.
import * as React from 'react';
import Link from 'next/link';
import { Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader, Pill, Progress } from '@/components/os/ui';
import { DataTable, ErrorNote, TableSkeleton } from '@/components/os/admin/shared';
import { ago } from '@/components/os/platform/api';
import { consoleApi, DOMAIN_ROOT, inr, isType3, NeedsCode, type NsFirm } from './api';
import { Type3UpdateRollouts } from './type3-updates';

export const STATUS: Record<NsFirm['status'], { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' }> = {
  provisioning: { label: 'Starting', tone: 'run' }, active: { label: 'Live', tone: 'ok' }, failed: { label: 'Failed', tone: 'blocked' },
  suspended: { label: 'Suspended', tone: 'judgment' }, destroyed: { label: 'Removed', tone: 'muted' },
};

interface Server { free_disk_gb: number; free_mem_mb: number; versions: string[] }

export function spendInr(f: NsFirm) {
  const usd = Number(f.usage?.spent_usd || 0);
  return usd * (f.license?.inr_per_usd || 84);
}

export function ConsoleFirms() {
  const [data, setData] = React.useState<{ firms: NsFirm[]; server: Server | null } | null>(null);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const load = React.useCallback(async () => {
    setLoading(true);
    try { setData(await consoleApi('/firms')); setError(''); }
    catch (e: any) { if (!(e instanceof NeedsCode)) setError(e?.message || 'Could not load'); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => {
    if (!data?.firms.some((f) => f.status === 'provisioning')) return;
    const t = window.setInterval(load, 8000);
    return () => window.clearInterval(t);
  }, [data, load]);

  const s = data?.server;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Firms"
        meta={s ? `India server · ${s.free_disk_gb} GB disk and ${(s.free_mem_mb / 1024).toFixed(1)} GB memory free · version ${s.versions[0] || 'none built'}` : 'Each firm runs on its own private instance'}
        actions={<>
          <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh"><RefreshCw className={loading ? 'animate-spin' : ''} /></Button>
          <Button size="sm" asChild><Link href="/console/firms/new"><Plus />Onboard a firm</Link></Button>
        </>}
      />
      {s && s.free_mem_mb < 1600 && <ErrorNote message={`Only ${(s.free_mem_mb / 1024).toFixed(1)} GB of memory is free on this server. A new firm needs about 1.5 GB: add a server before onboarding more.`} />}
      {error && <ErrorNote message={error} />}
      <Type3UpdateRollouts />
      {!data && loading ? <TableSkeleton rows={3} /> : data && !data.firms.length ? (
        <EmptyState title="No firms yet" body="Onboard a firm and its private instance starts on its own subdomain." action={<Button asChild><Link href="/console/firms/new"><Plus />Onboard a firm</Link></Button>} />
      ) : data && (
        <DataTable>
          <thead><tr><th>Firm</th><th>Status</th><th>People</th><th>Cases</th><th>AI this month</th><th>License</th><th>Version</th><th>Backup</th></tr></thead>
          <tbody>
            {data.firms.map((f) => {
              const cap = Number(f.license?.budget_inr || 0);
              const spent = spendInr(f);
              return (
                <tr key={f.id} className="hover:bg-muted/40">
                  <td>
                    <Link href={`/console/firms/${f.sub}`} className="font-medium hover:underline">{f.name}</Link>
                    <div className="text-xs text-muted-foreground">
                      {isType3(f)
                        ? (f.firm_url ? f.firm_url.replace(/^https?:\/\//, '') : `${f.sub} · own VM`)
                        : `${f.sub}.${DOMAIN_ROOT}`}
                    </div>
                  </td>
                  <td>
                    <Pill tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Pill>
                    {isType3(f) && f.status === 'active' && <div className="mt-1 text-xs text-muted-foreground">own VM</div>}
                    {f.usage?.hold && <div className="mt-1 text-xs text-judgment">{f.usage.hold === 'expired' ? 'License ended' : 'Budget used'}</div>}
                  </td>
                  <td className="tabular-nums">{f.usage ? `${f.usage.active_people ?? 0} of ${f.license?.seats ?? '?'}` : '·'}</td>
                  <td className="tabular-nums">{f.usage?.cases ?? '·'}</td>
                  <td className="min-w-40">
                    <div className="tabular-nums">{inr(spent)}{cap ? <span className="text-muted-foreground"> of {inr(cap)}</span> : ''}</div>
                    {cap > 0 && <Progress value={Math.min(100, (spent / cap) * 100)} tone={spent >= cap ? 'judgment' : 'run'} className="mt-1.5" />}
                  </td>
                  <td className="whitespace-nowrap text-muted-foreground">{f.license?.expires_on ? `until ${new Date(`${f.license.expires_on}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'no end date'}</td>
                  <td><code className="text-xs">{f.version || '·'}</code>{f.auto_upgrade && <div className="text-xs text-muted-foreground">auto</div>}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{f.last_backup ? ago(f.last_backup.split(' ')[0]) : 'Not yet'}</td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
