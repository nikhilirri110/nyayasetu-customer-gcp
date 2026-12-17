'use client';
// Super admin overview: every firm, seats, activity and month-to-date usage.
import * as React from 'react';
import Link from 'next/link';
import { Plus, RefreshCw } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader, Panel, Pill, SectionTitle, Stat } from '@/components/os/ui';
import { DataTable, ErrorNote, TableSkeleton } from '@/components/os/admin/shared';
import { ago, money, NeedsCode, platformApi, shortDate } from './api';
import { BILLING_LABEL, BILLING_TONE, RevenuePanel } from './billing';
import { terms } from '@/lib/os/country';

export interface UsageT { aiUsd: number; modelCalls: number; transcribeMin: number; transcribeUsd: number; voiceSessions: number; voiceMin: number; lisaSteps: number; mattersOpened: number; documents: number; activeUsers: number }
interface FirmRow {
  id: string; name: string; status: string; plan: string; seats: number; trial_ends: string; renews_on: string; price_monthly: number; currency: string; ai_budget_usd: number; onboarded_at: string; created: string; billing_status?: string;
  counts: { matters: number; sources: number; library: number; playbooks: number; people: number; invited: number };
  mtd: UsageT; lastSeen: string;
}
interface Overview {
  totals: { firms: number; activeFirms: number; seatsTotal: number; people: number; invited: number; mrr: Record<string, number>; mtd: UsageT };
  firms: FirmRow[];
  series: { day: string; aiUsd: number; calls: number; active: number }[];
  site: { country: string; name: string; models: { label: string; region: string } };
}

/** Minutes, with one decimal under ten so a short call does not read as zero. */
export const minutes = (m: number) => `${m < 10 ? Math.round(m * 10) / 10 : Math.round(m)} min`;

export const STATUS_TONE: Record<string, 'ok' | 'run' | 'judgment' | 'blocked' | 'muted'> = { active: 'ok', trial: 'run', suspended: 'blocked', cancelled: 'muted' };
export const STATUS_LABEL: Record<string, string> = { active: 'Active', trial: 'Trial', suspended: 'Suspended', cancelled: 'Cancelled' };

export function PlatformOverview() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const load = React.useCallback(async () => {
    setLoading(true);
    try { setData(await platformApi<Overview>('/overview')); setError(null); }
    catch (e: any) { if (!(e instanceof NeedsCode)) setError(e?.message || 'Could not load'); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const t = data?.totals;
  const mrr = t ? Object.entries(t.mrr).map(([c, v]) => money(v, c)).join(' + ') || money(0, 'INR') : '';
  const budgetSpent = (f: FirmRow) => (f.ai_budget_usd ? Math.min(100, (f.mtd.aiUsd / f.ai_budget_usd) * 100) : 0);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Firms"
        meta={data ? `${data.site.name} site · models: ${data.site.models.label}` : 'Loading'}
        actions={<>
          <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh"><RefreshCw className={loading ? 'animate-spin' : ''} /></Button>
          <Button size="sm" asChild><Link href="/platform/firms/new"><Plus />Onboard a firm</Link></Button>
        </>}
      />
      {error && <ErrorNote message={error} />}

      {t && (
        <Panel className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Firms" value={t.firms} hint={`${t.activeFirms} active or on trial`} />
          <Stat label="People" value={`${t.people}${t.seatsTotal ? ` / ${t.seatsTotal}` : ''}`} hint={t.invited ? `${t.invited} invitation${t.invited === 1 ? '' : 's'} open` : 'seats in use'} />
          <Stat label="Active this month" value={t.mtd.activeUsers} hint="people who did something" />
          <Stat label="AI spend, month" value={money(t.mtd.aiUsd, 'USD')} hint={`${t.mtd.modelCalls} model calls`} />
          <Stat label="Transcription" value={minutes(t.mtd.transcribeMin)} hint={money(t.mtd.transcribeUsd, 'USD')} />
          <Stat label="Agreed monthly price" value={<span className="text-xl">{mrr}</span>} hint="active firms, as entered" />
        </Panel>
      )}

      {data && (
        <Panel className="p-5">
          <SectionTitle>Last 30 days</SectionTitle>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.series} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="pf-spend" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--run)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--run)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" tickFormatter={(d) => d.slice(8)} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} interval={4} />
                <YAxis yAxisId="usd" tickFormatter={(v) => `$${v}`} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} width={48} />
                <YAxis yAxisId="people" orientation="right" allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} width={28} />
                <Tooltip
                  contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                  labelFormatter={(d) => shortDate(String(d))}
                  formatter={(v: any, k: any) => (k === 'aiUsd' ? [money(Number(v), 'USD'), 'AI spend'] : [v, k === 'active' ? 'Active people' : 'Model calls'])}
                />
                <Area yAxisId="usd" type="monotone" dataKey="aiUsd" stroke="var(--run)" strokeWidth={1.75} fill="url(#pf-spend)" />
                <Area yAxisId="people" type="monotone" dataKey="active" stroke="var(--foreground)" strokeOpacity={0.55} strokeWidth={1.25} fill="transparent" strokeDasharray="3 3" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Solid line: AI spend per day. Dashed: people active per day.</p>
        </Panel>
      )}

      {data && <RevenuePanel />}

      <section>
        <SectionTitle>All firms</SectionTitle>
        {loading && !data ? <TableSkeleton rows={3} /> : !data?.firms.length ? (
          <Panel><EmptyState title="No firms yet" body="Onboard the first firm: its profile, subscription, people and knowledge in one pass." action={<Button size="sm" asChild><Link href="/platform/firms/new"><Plus />Onboard a firm</Link></Button>} /></Panel>
        ) : (
          <DataTable>
            <thead><tr><th>Firm</th><th>Plan</th><th>Seats</th><th>{terms().Matters}</th><th>AI this month</th><th>Last active</th><th>Renews</th></tr></thead>
            <tbody>
              {data.firms.map((f) => (
                <tr key={f.id} className="hover:bg-muted/40">
                  <td className="min-w-[180px]">
                    <Link href={`/platform/firms/${f.id}`} className="font-medium hover:underline">{f.name}</Link>
                    <div className="mt-1 flex flex-wrap gap-1"><Pill tone={STATUS_TONE[f.status] || 'muted'}>{STATUS_LABEL[f.status] || f.status || 'Active'}</Pill>{f.billing_status && f.billing_status !== 'active' && f.billing_status !== 'trialing' && <Pill tone={BILLING_TONE[f.billing_status] || 'muted'}>{BILLING_LABEL[f.billing_status] || f.billing_status}</Pill>}</div>
                  </td>
                  <td className="whitespace-nowrap">{f.plan || 'Pilot'}<div className="text-xs text-muted-foreground">{f.price_monthly ? `${money(f.price_monthly, f.currency)} / month` : 'No charge'}</div></td>
                  <td className="whitespace-nowrap nums">{f.counts.people}{f.seats ? ` / ${f.seats}` : ''}{f.counts.invited ? <div className="text-xs text-muted-foreground">{f.counts.invited} invited</div> : null}</td>
                  <td className="nums">{f.counts.matters}<div className="text-xs text-muted-foreground">{f.counts.sources} documents</div></td>
                  <td className="whitespace-nowrap nums">
                    {money(f.mtd.aiUsd, 'USD')}{f.ai_budget_usd ? <span className="text-muted-foreground"> / {money(f.ai_budget_usd, 'USD')}</span> : null}
                    {f.ai_budget_usd ? <div className="mt-1 h-1 w-24 overflow-hidden rounded-full bg-muted"><div className={budgetSpent(f) >= 90 ? 'h-full bg-blocked' : 'h-full bg-run'} style={{ width: `${Math.max(2, budgetSpent(f))}%` }} /></div> : <div className="text-xs text-muted-foreground">{f.mtd.modelCalls} calls</div>}
                  </td>
                  <td className="whitespace-nowrap text-muted-foreground">{ago(f.lastSeen)}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{f.status === 'trial' && f.trial_ends ? `Trial ends ${shortDate(f.trial_ends)}` : shortDate(f.renews_on) || 'Not set'}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
      <p className="text-xs text-muted-foreground">Counts and usage only. The super admin cannot open a firm&apos;s {terms().matters}, documents or conversations.</p>
    </div>
  );
}
