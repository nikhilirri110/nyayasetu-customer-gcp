'use client';
import * as React from 'react';
import { Loader2, RefreshCw, RotateCw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel } from '@/components/os/ui';
import { consoleApi } from './api';

interface Target { firm: string; sub: string; status: string; last_error: string; previousRelease: string }
interface Rollout { id: string; release: string; status: string; created: string; targets: Target[] }
interface EligibleFirm { firm: string; sub: string; current_release: string }
const STATUS: Record<string, string> = {
  pending: 'Waiting for firm approval', approved: 'Approved; waiting for Ansible', running: 'Updating',
  succeeded: 'Updated and healthy', failed: 'Update failed', declined: 'Declined', expired: 'Approval expired',
  email_failed: 'Notification failed', blocked: 'Blocked',
};

export function Type3UpdateRollouts() {
  const [release, setRelease] = React.useState('');
  const [summary, setSummary] = React.useState('');
  const [rollouts, setRollouts] = React.useState<Rollout[]>([]);
  const [eligible, setEligible] = React.useState<EligibleFirm[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await consoleApi<{ rollouts: Rollout[]; eligible: EligibleFirm[] }>('/type3-updates');
      setRollouts(data.rollouts);
      setEligible(data.eligible);
    }
    catch (e: any) { toast.error(e?.message || 'Could not load update rollouts'); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => {
    if (!rollouts.some((r) => ['awaiting_approval', 'running'].includes(r.status))) return;
    const timer = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(timer);
  }, [rollouts, load]);

  const start = async () => {
    const sha = release.trim().toLowerCase();
    if (!/^[a-f0-9]{40}$/.test(sha)) { toast.error('Enter a full 40-character commit SHA'); return; }
    if (!window.confirm(`Email the update approval request for release ${sha.slice(0, 12)} to every active Type 3 GCP firm? Each VM updates only after its firm admin approves.`)) return;
    setBusy(true);
    try {
      const result = await consoleApi<{ notified: number; notificationFailures: number }>('/type3-updates', { json: { release: sha, summary: summary.trim() } });
      setRelease('');
      setSummary('');
      toast.success(`Sent ${result.notified} approval request${result.notified === 1 ? '' : 's'}${result.notificationFailures ? `; ${result.notificationFailures} failed` : ''}`);
      await load();
    } catch (e: any) { toast.error(e?.message || 'Could not start the rollout'); }
    finally { setBusy(false); }
  };

  const retry = async (rolloutId: string, sub: string) => {
    try { await consoleApi(`/type3-updates/${rolloutId}/${sub}/retry`, { json: {} }); toast.success(`Retry queued for ${sub}`); await load(); }
    catch (e: any) { toast.error(e?.message || 'Could not retry the firm update'); }
  };

  return <Panel className="space-y-4 p-5">
    <div>
      <h2 className="font-semibold">Type 3 GCP updates</h2>
      <p className="mt-1 text-sm text-muted-foreground">Email each active GCP firm’s admin for approval. Approved VMs update through Ansible over IAP, one firm at a time.</p>
    </div>
    <div className="space-y-2">
      <Input aria-label="Release commit SHA" placeholder="Full 40-character release commit SHA" value={release} onChange={(e) => setRelease(e.target.value)} className="font-mono" maxLength={40} />
      <textarea aria-label="Customer-facing release summary" placeholder="Summarize what changes for the firm admin (20–1,000 characters)" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={1000} rows={3} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <div className="flex justify-end">
      <Button onClick={() => void start()} disabled={busy || !/^[a-f0-9]{40}$/i.test(release.trim()) || summary.trim().length < 20} className="shrink-0">
        {busy ? <Loader2 className="animate-spin" /> : <Send />}Request firm approval
      </Button>
      </div>
      <Button size="icon" variant="ghost" onClick={() => void load()} disabled={loading} aria-label="Refresh update rollouts">
        <RefreshCw className={loading ? 'animate-spin' : ''} />
      </Button>
    </div>
    {eligible.length > 0 && <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">Release comparison for {eligible.length} eligible firm{eligible.length === 1 ? '' : 's'}</p>
      <p className="text-xs text-muted-foreground">The old version is the version currently recorded in the console. The proposed version is the commit SHA above.</p>
      <ul className="space-y-1.5">
        {eligible.map((firm) => <li key={firm.sub} className="rounded bg-muted/40 px-2 py-2">
          <div className="font-medium">{firm.firm}</div>
          <div className="mt-1 break-all font-mono text-xs text-muted-foreground">
            {firm.current_release || 'Current release not recorded'} <span className="font-sans">→</span> {release.trim() || 'Enter a release SHA'}
          </div>
          {release.trim() && /^[a-f0-9]{40}$/i.test(release.trim()) && /^[a-f0-9]{7,60}$/i.test(firm.current_release) && <a className="mt-1 inline-block text-xs text-primary underline" href={`https://github.com/nikhilirri110/nyayasetu-customer-gcp/compare/${encodeURIComponent(firm.current_release)}...${encodeURIComponent(release.trim())}`} target="_blank" rel="noreferrer">View code changes for this firm</a>}
        </li>)}
      </ul>
    </div>}
    <p className="text-xs text-muted-foreground">Uses a fixed commit, not a moving branch. Customer-owned GCP firms need the approved IAP access for the Ansible runner. AWS Type 3 firms are not included in this GCP rollout.</p>
    {rollouts.length > 0 && <div className="space-y-3 border-t pt-3">
      {rollouts.map((rollout) => <section key={rollout.id} className="space-y-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Release <code>{rollout.release.slice(0, 12)}</code> · {rollout.status.replaceAll('_', ' ')}</span>
          <span className="text-xs text-muted-foreground">{new Date(rollout.created).toLocaleString()}</span>
        </div>
        <ul className="grid gap-1 sm:grid-cols-2">
          {rollout.targets.map((target) => <li key={`${rollout.id}-${target.sub}`} className="flex items-center justify-between gap-3 rounded bg-muted/40 px-2 py-1.5">
            <span>{target.firm}<span className="block font-mono text-[10px] text-muted-foreground">{target.previousRelease || 'version unknown'} → {rollout.release.slice(0, 12)}</span>{target.last_error && <span className="ml-1 text-xs text-destructive">({target.last_error})</span>}</span>
            <span className="flex items-center gap-2 text-right text-xs text-muted-foreground">{STATUS[target.status] || target.status}
              {target.status === 'failed' && <Button size="sm" variant="outline" onClick={() => void retry(rollout.id, target.sub)}><RotateCw />Retry</Button>}
            </span>
          </li>)}
        </ul>
      </section>)}
    </div>}
  </Panel>;
}
