'use client';
// Governance & Trust center, inside the product (plan §6.7 #10, §11, §19).
import * as React from 'react';
import { cn } from '@/lib/utils';
import { PageHeader, Stat } from '@/components/os/ui';
import { useLiveList, useLiveRecord, useUser } from '@/lib/os/hooks';
import type { ComplianceControlRecord, FirmRecord } from '@/lib/os/types';
import { ModelGovernance } from './model-governance';
import { Policies } from './policies';
import { Compliance } from './compliance';
import { Intake } from './intake';
import { AuditIntegrity } from './audit';
import { Evaluations } from './evaluations';
import { People } from './people';
import { BillingTab } from './billing';
import { DataTab } from './data';
import { REGION_NAME, useDeployment } from './deployment';
import { StatGrid } from './shared';

const TABS = [
  { key: 'models', label: 'Model governance' },
  { key: 'policies', label: 'Policies' },
  { key: 'compliance', label: 'Compliance readiness' },
  { key: 'intake', label: 'Firm intake' },
  { key: 'audit', label: 'Audit & integrity' },
  { key: 'evaluations', label: 'Evaluations' },
  { key: 'people', label: 'People' },
  { key: 'billing', label: 'Billing', admin: true },
  { key: 'data', label: 'Data', admin: true },
] as const;
type TabKey = (typeof TABS)[number]['key'];

export function GovernanceCenter() {
  const me = useUser();
  const { record: firm, loading: firmLoading } = useLiveRecord<FirmRecord>('firms', me?.firm);
  const { items: controls } = useLiveList<ComplianceControlRecord>('compliance_controls', { enabled: !!me });
  const [tab, setTab] = React.useState<TabKey>('models');
  const isAdmin = me?.role === 'admin';
  const tabs = TABS.filter((t) => !('admin' in t) || isAdmin);
  const sentinel = React.useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = React.useState(false);

  // Deep-linkable via #tab without useSearchParams (no Suspense boundary needed).
  React.useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1) as TabKey; if (tabs.some((t) => t.key === h)) setTab(h); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (k: TabKey) => { setTab(k); history.replaceState(null, '', `#${k}`); };

  // The tab bar lifts off the canvas once it is stuck to the top.
  React.useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    // Phones: the shell's 56px top bar sits above the sticky tab bar.
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)),
      { threshold: 0, rootMargin: window.innerWidth < 768 ? '-57px 0px 0px 0px' : '0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const applicable = controls.filter((c) => c.status !== 'Not Applicable');
  const complete = applicable.filter((c) => c.status === 'Implemented' || c.status === 'Verified').length;
  const mp = (firm?.settings?.model_policy || {}) as Record<string, any>;
  const single = !!firm?.settings?.residency?.single_region;
  const { deployment: dep } = useDeployment();

  const posture: { label: string; value: string; hint: string }[] = [
    { label: 'Models in use', value: dep ? String(dep.claude.models.length + (dep.reviewer.running && mp.independent_council !== false ? 1 : 0) + (dep.decisions.running && mp.decision_checks !== false ? 1 : 0) + (mp.voice_agent === true ? 1 : 0) + 1) : '…', hint: 'Exact-id allowlist' },
    { label: 'Unservable requests', value: 'Fail closed', hint: 'Never re-routed' },
    { label: 'Claude processing', value: dep ? REGION_NAME[dep.claude.region] : '…', hint: [single && 'Single region', mp.zero_data_retention ? 'Zero data retention' : 'Retention not recorded'].filter(Boolean).join(' · ') },
    { label: 'Go-live controls', value: controls.length ? `${complete} / ${applicable.length}` : '–', hint: 'Implemented or verified' },
  ];

  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    choose(n.key);
    document.getElementById(`gov-tab-${n.key}`)?.focus();
  };

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <PageHeader title="Governance & trust" meta={firm?.name || ' '} className="pb-0" />

      <StatGrid className="mt-8">
        {posture.map((p) => <Stat key={p.label} label={p.label} value={p.value} hint={p.hint} />)}
      </StatGrid>

      <div ref={sentinel} className="mt-10 h-px" aria-hidden />
      <div className={cn('glass-bleed sticky top-14 z-20 -mx-5 px-5 md:top-0 md:-mx-10 md:px-10', stuck && 'glass-bleed-lifted')}>
        <div role="tablist" aria-label="Governance sections" className="no-scrollbar -mx-2.5 flex gap-0.5 overflow-x-auto overflow-y-hidden pt-1">
          {tabs.map((t, i) => (
            <button key={t.key} id={`gov-tab-${t.key}`} role="tab" type="button" aria-selected={tab === t.key} aria-controls={`gov-panel-${t.key}`} tabIndex={tab === t.key ? 0 : -1}
              onClick={() => choose(t.key)} onKeyDown={(e) => onKey(e, i)}
              className={cn('relative inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-md px-2.5 pt-2 pb-2.5 text-[13.5px] outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                'after:absolute after:inset-x-2.5 after:bottom-0 after:h-[2px] after:rounded-full after:transition-[background-color,transform] after:duration-(--dur-2) after:ease-(--ease-out)',
                tab === t.key ? 'font-medium text-foreground after:scale-x-100 after:bg-primary' : 'text-muted-foreground after:scale-x-50 after:bg-transparent hover:text-foreground')}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div role="tabpanel" id={`gov-panel-${tab}`} aria-labelledby={`gov-tab-${tab}`} className="pt-10">
        {tab === 'models' && <ModelGovernance firm={firm} loading={firmLoading} me={me} />}
        {tab === 'policies' && <Policies firm={firm} />}
        {tab === 'compliance' && <Compliance me={me} />}
        {tab === 'intake' && <Intake />}
        {tab === 'audit' && <AuditIntegrity me={me} />}
        {tab === 'evaluations' && <Evaluations />}
        {tab === 'people' && <People />}
        {tab === 'billing' && isAdmin && <BillingTab />}
        {tab === 'data' && isAdmin && <DataTab />}
      </div>
    </div>
  );
}
