'use client';
// Activity: the matter's append-only, hash-chained audit trail.
import * as React from 'react';
import { toast } from 'sonner';
import { Download, Fingerprint, ShieldCheck, ShieldAlert, Cog, Loader2 } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { useLiveList, useNow, useUser } from '@/lib/os/hooks';
import { dateTime, eventLabel, plainSummary, relTime, summaryAfterActor, usd } from '@/lib/os/format';
import { Avatar, LisaMark, Panel } from '@/components/os/ui';
import type { EventRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { Btn, Hint, Skel } from './bits';

type F = 'all' | 'lisa' | 'people' | 'policy' | 'model';
const isPolicy = (e: EventRecord) => /^(policy|access|approval|plan\.approved|objective)/.test(e.type);
const FILTERS: { key: F; label: string; test: (e: EventRecord) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'lisa', label: 'Nyaya Setu', test: (e) => e.actor_type === 'lisa' && e.type !== 'model.call' },
  { key: 'people', label: 'People', test: (e) => e.actor_type === 'user' },
  { key: 'policy', label: 'Policy & approvals', test: isPolicy },
  { key: 'model', label: 'Nyaya Setu reading', test: (e) => e.type === 'model.call' },
];

function Actor({ e }: { e: EventRecord }) {
  if (e.actor_type === 'lisa') return <LisaMark className="size-6" />;
  if (e.actor_type === 'user') return <Avatar name={e.actor_label} className="size-6 ring-0" />;
  return <span className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"><Cog className="size-3.5" /></span>;
}

export function EventRow({ e, compact }: { e: EventRecord; compact?: boolean }) {
  const now = useNow(30_000);
  const actor = e.actor_label || (e.actor_type === 'system' ? 'System' : 'Nyaya Setu');
  return (
    <li className="flex items-start gap-3 px-5 py-3.5">
      <Actor e={e} />
      <div className="min-w-0 flex-1">
        <p className={cn('text-[13.5px] leading-snug', compact && 'line-clamp-2')}>
          <span className="font-medium">{actor}</span>{' '}
          <span className="text-foreground/85">{summaryAfterActor(plainSummary(e), actor)}</span>
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className={cn('rounded px-1.5 py-px', isPolicy(e) ? 'bg-judgment-soft text-judgment' : 'bg-muted')}>{eventLabel(e.type)}</span>
          <Hint label={dateTime(e.created)}><span className="nums">{relTime(e.created, now)}</span></Hint>
          {!compact && (e.cost_usd || 0) > 0 && <span className="tabular-nums">{usd(e.cost_usd)}</span>}
          {!compact && e.hash && <Hint label={<span className="font-mono text-[11px] break-all">{e.hash}</span>}><span className="inline-flex items-center gap-0.5 font-mono"><Fingerprint className="size-3" />{e.hash.slice(0, 10)}</span></Hint>}
        </div>
      </div>
    </li>
  );
}

export function ActivityTab() {
  const { id, matter } = useMatter();
  const user = useUser();
  const f = React.useMemo(() => pb().filter('matter = {:m}', { m: id }), [id]);
  const { items, loading } = useLiveList<EventRecord>('events', { filter: f, sort: '-created', limit: 500 });
  const [filter, setFilter] = React.useState<F>('all');
  const [chain, setChain] = React.useState<{ ok: boolean; text: string; count: number } | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);

  const verify = React.useCallback(async () => {
    setChecking(true);
    try {
      const token = pb().authStore.token;
      if (user && ['partner', 'admin'].includes(user.role)) {
        const r = await fetch('/api/os/audit-verify', { headers: { Authorization: `Bearer ${token}` } }).then((x) => x.json());
        setChain({ ok: !!r.ok, count: r.events, text: r.ok ? `Chain verified · ${r.events.toLocaleString()} firm events` : `${r.tampered} tampered · ${r.orphaned} orphaned` });
      } else {
        const r = await fetch(`/api/os/matters/${id}/audit?format=json`, { headers: { Authorization: `Bearer ${token}` } }).then((x) => x.json());
        const ok = r.integrity === 'All events verified';
        setChain({ ok, count: r.events, text: ok ? `Chain verified · ${r.events} events` : r.integrity });
      }
    } catch { setChain(null); toast.error('Could not verify the audit chain'); } finally { setChecking(false); }
  }, [id, user]);

  React.useEffect(() => { if (user) verify(); }, [user, verify]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await fetch(`/api/os/matters/${id}/audit?format=csv`, { headers: { Authorization: `Bearer ${pb().authStore.token}` } });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${matter?.number || 'matter'}-audit-trail.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success('Audit trail exported. The export itself is logged.');
    } catch (e: any) { toast.error(e.message); } finally { setExporting(false); }
  };

  const shown = items.filter(FILTERS.find((x) => x.key === filter)!.test);
  const modelCost = items.filter((e) => e.type === 'model.call').reduce((a, e) => a + (e.cost_usd || 0), 0);
  const modelCalls = items.filter((e) => e.type === 'model.call').length;

  return (
    <div className="space-y-10">
      <Panel className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          {checking ? <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" /> : chain?.ok ? <ShieldCheck className="size-5 shrink-0 text-ok" /> : chain ? <ShieldAlert className="size-5 shrink-0 text-blocked" /> : <ShieldCheck className="size-5 shrink-0 text-muted-foreground" />}
          <div className="min-w-0">
            <p className="text-[14px] font-medium">{checking ? 'Verifying the hash chain…' : chain ? chain.text : 'Append-only audit trail'}{chain?.ok && ' ✓'}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Hash-chained and append-only. No one, including Nyaya Setu, can edit or delete an event.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="sm:text-right">
            <p className="text-lg font-semibold nums">{usd(matter?.health?.cost_usd || modelCost)}</p>
            <p className="text-xs text-muted-foreground nums">API-equivalent · {modelCalls} reads</p>
          </div>
          <div className="flex items-center gap-1.5">
            <Btn variant="ghost" onClick={verify} disabled={checking}>Re-verify</Btn>
            <Btn onClick={exportCsv} disabled={exporting}><Download /> Export CSV</Btn>
          </div>
        </div>
      </Panel>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((x) => {
            const n = items.filter(x.test).length;
            // An empty filter is noise unless it is the one selected.
            if (!n && x.key !== 'all' && filter !== x.key) return null;
            return (
              <button key={x.key} onClick={() => setFilter(x.key)} aria-pressed={filter === x.key}
                className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors duration-(--dur-1)', filter === x.key ? 'border-primary/30 bg-accent-soft font-medium text-primary' : 'bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
                {x.label} <span className="text-[12px] nums opacity-60">{n}</span>
              </button>
            );
          })}
        </div>

        {loading ? <Panel className="space-y-4 p-5">{Array.from({ length: 6 }).map((_, i) => <Skel key={i} className="h-8" />)}</Panel>
          : shown.length ? <Panel className="overflow-hidden"><ul className="divide-y">{shown.map((e) => <EventRow key={e.id} e={e} />)}</ul></Panel>
          : <p className="px-1 py-2 text-[13px] text-muted-foreground/80">No events for this filter</p>}
        {items.length >= 500 && <p className="pt-2 text-center text-xs text-muted-foreground">Showing the latest 500 events. Export CSV for the full trail.</p>}
      </div>
    </div>
  );
}
