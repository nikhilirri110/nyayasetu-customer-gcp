'use client';
// Super admin billing: revenue analytics across firms (overview) and one
// firm's Stripe subscription and invoices (firm detail, Billing tab).
import * as React from 'react';
import Link from 'next/link';
import { ExternalLink, Loader2, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, Panel, Pill, SectionTitle, Stat } from '@/components/os/ui';
import { DataTable, ErrorNote, TableSkeleton } from '@/components/os/admin/shared';
import { money, NeedsCode, platformApi, shortDate } from './api';
import { Field, selectCls } from './fields';
import { PAYMENT_METHOD_LABEL } from '@/lib/os/billing-map';

type ByCurrency = Record<string, number>;
interface BillingState { enabled: boolean; mode: 'test' | 'live' | null; reason?: string; webhook: boolean }

export const BILLING_TONE: Record<string, 'ok' | 'run' | 'judgment' | 'blocked' | 'muted'> = { active: 'ok', trialing: 'run', past_due: 'judgment', unpaid: 'blocked', canceled: 'muted', incomplete: 'judgment', incomplete_expired: 'muted', paused: 'blocked' };
export const BILLING_LABEL: Record<string, string> = { active: 'Paying', trialing: 'Trial', past_due: 'Payment overdue', unpaid: 'Unpaid', canceled: 'Cancelled', incomplete: 'Waiting for first payment', incomplete_expired: 'Expired', paused: 'Paused' };
const INVOICE_TONE: Record<string, 'ok' | 'run' | 'judgment' | 'blocked' | 'muted'> = { paid: 'ok', open: 'run', draft: 'muted', void: 'muted', uncollectible: 'blocked' };

/** One amount per currency, joined: "$1,600 + ₹75,000". */
const amounts = (m: ByCurrency | undefined, empty = '0') => {
  const parts = Object.entries(m || {}).filter(([, v]) => v).map(([c, v]) => money(v, c));
  return parts.length ? parts.join(' + ') : empty;
};

export function ModeBadge({ state }: { state: BillingState }) {
  if (!state.enabled) return <Pill tone="muted">Stripe off</Pill>;
  return state.mode === 'live' ? <Pill tone="ok">Stripe live</Pill> : <Pill tone="judgment">Stripe sandbox</Pill>;
}

interface Revenue {
  state: BillingState;
  mrr: ByCurrency; arr: ByCurrency; trialMrr: ByCurrency; arpa: ByCurrency; churnedMrr: ByCurrency; scheduledLoss: ByCurrency;
  collected30: ByCurrency; collectedMonth: ByCurrency; outstanding: ByCurrency; overdue: ByCurrency;
  counts: { paying: number; manualPaying: number; manualDue: number; trialing: number; pastDue: number; unpaid: number; cancelling: number; churned: number; openInvoices: number; overdueInvoices: number; failedPayments: number; churnRate: number };
  months: { month: string; [c: string]: number | string }[];
  currencies: string[];
  attention: { firm: string; name: string; kind: string; note: string; url?: string }[];
  recentEvents: { type: string; firm: string; amount: number; currency: string; state: string; at: string }[];
  failedWebhooks: number;
}

const EVENT_LABEL: Record<string, string> = {
  'invoice.paid': 'Invoice paid', 'invoice.payment_failed': 'Payment failed', 'invoice.finalized': 'Invoice issued', 'invoice.overdue': 'Invoice overdue',
  'invoice.voided': 'Invoice voided', 'invoice.marked_uncollectible': 'Marked uncollectible', 'invoice.payment_action_required': 'Payer must confirm',
  'customer.subscription.created': 'Subscription started', 'customer.subscription.deleted': 'Subscription ended', 'customer.subscription.updated': 'Subscription changed',
  'customer.subscription.trial_will_end': 'Trial ending soon', 'customer.subscription.paused': 'Subscription paused', 'customer.subscription.resumed': 'Subscription resumed',
};

export function RevenuePanel() {
  const [data, setData] = React.useState<Revenue | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [syncing, setSyncing] = React.useState(false);
  const [currency, setCurrency] = React.useState('');
  const load = React.useCallback(async () => {
    try { setData(await platformApi<Revenue>('/billing')); setError(null); }
    catch (e: any) { if (!(e instanceof NeedsCode)) setError(e?.message || 'Could not load revenue'); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const syncAll = async () => {
    setSyncing(true);
    try {
      const r = await platformApi<{ firms: number; invoices: number; failed: string[] }>('/billing', { method: 'POST', json: { action: 'sync_all' } });
      if (r.failed.length) toast.error(`Synced with problems: ${r.failed.join('; ')}`);
      else toast.success(`Synced ${r.firms} firm${r.firms === 1 ? '' : 's'} and ${r.invoices} invoices from Stripe`);
      await load();
    } catch (e: any) { toast.error(e?.message || 'Could not sync'); } finally { setSyncing(false); }
  };

  if (error) return <ErrorNote message={error} />;
  if (!data) return null;
  const c = data.counts;
  const cur = data.currencies.includes(currency) ? currency : data.currencies[0] || '';
  const activity = data.recentEvents.filter((e) => EVENT_LABEL[e.type] && e.state !== 'ignored');
  const hasBilling = c.paying + c.trialing + c.churned + c.pastDue + c.unpaid > 0 || data.months.some((m) => Object.keys(m).length > 1);

  return (
    <section className="space-y-4">
      <SectionTitle action={<div className="flex items-center gap-2"><ModeBadge state={data.state} />{data.state.enabled && <Button size="sm" variant="ghost" onClick={syncAll} disabled={syncing}>{syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />}Sync from Stripe</Button>}</div>}>Revenue</SectionTitle>
      {(
        <>
          {!data.state.enabled && <p className="text-[13px] text-muted-foreground">Stripe is not connected ({data.state.reason}). Firms billed manually are counted below.</p>}
          {data.state.enabled && !data.state.webhook && <ErrorNote message="STRIPE_WEBHOOK_SECRET is not set: payments made in Stripe will not show here until you press Sync." />}
          {data.failedWebhooks > 0 && <ErrorNote message={`${data.failedWebhooks} Stripe event${data.failedWebhooks === 1 ? '' : 's'} failed to apply. Stripe retries them; Sync repairs the state now.`} />}
          <Panel className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Monthly recurring" value={<span className="text-xl">{amounts(data.mrr)}</span>} hint={`${c.paying} paying firm${c.paying === 1 ? '' : 's'}${c.manualPaying ? `, ${c.manualPaying} billed manually` : ''}`} />
            <Stat label="Annual run rate" value={<span className="text-xl">{amounts(data.arr)}</span>} hint={c.trialing ? `${c.trialing} on trial, ${amounts(data.trialMrr)} to come` : 'from paying firms'} />
            <Stat label="Collected, 30 days" value={<span className="text-xl">{amounts(data.collected30)}</span>} hint={`this month ${amounts(data.collectedMonth)}`} />
            <Stat label="Outstanding" value={<span className="text-xl">{amounts(data.outstanding)}</span>} hint={c.overdueInvoices ? `${amounts(data.overdue)} overdue` : `${c.openInvoices} open invoice${c.openInvoices === 1 ? '' : 's'}`} tone={c.overdueInvoices ? 'judgment' : undefined} />
            <Stat label="Churn this month" value={`${c.churnRate}%`} hint={c.churned ? `${c.churned} ended, ${amounts(data.churnedMrr)} a month` : c.cancelling ? `${c.cancelling} cancelling at period end` : 'no subscriptions ended'} tone={c.churned ? 'blocked' : undefined} />
            <Stat label="Failed payments" value={c.failedPayments} hint={`last 30 days${c.pastDue ? `, ${c.pastDue} firm${c.pastDue === 1 ? '' : 's'} overdue` : ''}`} tone={c.failedPayments ? 'judgment' : undefined} />
          </Panel>

          {!!data.attention.length && (
            <Panel className="p-4">
              <p className="mb-2 text-[13px] font-medium">Needs attention</p>
              <ul className="space-y-1.5 text-[13px]">
                {data.attention.map((a, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <Pill tone={a.kind === 'unpaid' ? 'blocked' : 'judgment'}>{a.kind === 'overdue_invoice' ? 'Invoice' : a.kind === 'manual_due' ? 'Payment due' : BILLING_LABEL[a.kind] || a.kind}</Pill>
                    <Link href={`/platform/firms/${a.firm}`} className="font-medium hover:underline">{a.name}</Link>
                    <span className="text-muted-foreground">{a.note}</span>
                    {a.url && <a href={a.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">invoice<ExternalLink className="size-3" /></a>}
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {hasBilling && (
            <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
              <Panel className="p-5">
                <div className="mb-3 flex items-center gap-2">
                  <p className="flex-1 text-[13px] font-medium">Collected by month{cur ? `, ${cur}` : ''}</p>
                  {data.currencies.length > 1 && (
                    <div role="group" aria-label="Currency" className="flex gap-1">
                      {data.currencies.map((k) => <button key={k} type="button" aria-pressed={k === cur} onClick={() => setCurrency(k)} className={`rounded-md px-2 py-0.5 text-xs ${k === cur ? 'bg-foreground/[0.08] font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{k}</button>)}
                    </div>
                  )}
                </div>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.months} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="month" tickFormatter={(m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={(v) => new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(v))} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} width={44} />
                      <Tooltip cursor={{ fill: 'var(--foreground)', fillOpacity: 0.04 }} contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} formatter={(v: any) => [money(Number(v), cur), 'Collected']} />
                      {cur && <Bar dataKey={cur} fill="var(--run)" radius={[3, 3, 0, 0]} maxBarSize={28} />}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                {data.currencies.length > 1 && <p className="mt-2 text-xs text-muted-foreground">One currency at a time; amounts are never converted.</p>}
              </Panel>
              <Panel className="p-5">
                <p className="mb-3 text-[13px] font-medium">Recent billing activity</p>
                {!activity.length ? <p className="text-[13px] text-muted-foreground">Nothing in the last 30 days.</p> : (
                  <ul className="max-h-52 space-y-1.5 overflow-y-auto text-[13px]">
                    {activity.map((e, i) => (
                      <li key={i} className="flex items-baseline gap-2">
                        <span className="w-16 shrink-0 text-xs text-muted-foreground">{shortDate(e.at).replace(/ \d{4}$/, '')}</span>
                        <span className={e.type === 'invoice.payment_failed' || e.state === 'failed' ? 'text-blocked' : ''}>{EVENT_LABEL[e.type]}</span>
                        <span className="truncate text-muted-foreground">{e.firm}</span>
                        {!!e.amount && <span className="ml-auto nums">{money(e.amount, e.currency)}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          )}
        </>
      )}
    </section>
  );
}

interface Payment { id: string; amount: number; currency: string; method: string; methodLabel: string; reference: string; received_at: string; period_start: string; period_end: string; note: string; stripe_invoice: string; voided: boolean; void_reason: string; recorded_by: string }
interface FirmBillingData {
  state: BillingState;
  mode: 'stripe' | 'manual';
  manual: { status: string; plan: string; price_monthly: number; currency: string; paid_through: string; trial_ends: string };
  payments: Payment[];
  billing: {
    customer: string; subscription: string; status: string; collection: string; amount: number; currency: string; interval: string;
    period_end: string; cancel_at: string; canceled_at: string; synced: string; customerUrl: string; subscriptionUrl: string;
    upcoming: { amount: number; currency: string; at: string } | null; paymentMethod: string;
  };
  invoices: { id: string; number: string; status: string; currency: string; total: number; paid: number; remaining: number; issued_at: string; due_at: string; paid_at: string; attempts: number; hosted_url: string; pdf_url: string }[];
}

export function FirmBillingTab({ firm, onChange }: { firm: { id: string; name: string; subscription: { plan: string; status: string; price_monthly: number; currency: string; billing_email: string; trial_ends: string } }; onChange?: () => void }) {
  const [data, setData] = React.useState<FirmBillingData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [collection, setCollection] = React.useState<'send_invoice' | 'charge_automatically'>('send_invoice');
  const [days, setDays] = React.useState(15);
  const [paying, setPaying] = React.useState<{ invoice?: FirmBillingData['invoices'][number] } | null>(null);
  const [switching, setSwitching] = React.useState(false);
  const load = React.useCallback(async () => {
    try { setData(await platformApi<FirmBillingData>(`/firms/${firm.id}/billing`)); setError(null); }
    catch (e: any) { if (!(e instanceof NeedsCode)) setError(e?.message || 'Could not load billing'); }
  }, [firm.id]);
  React.useEffect(() => { void load(); }, [load]);

  const act = async (action: string, ok: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    try { await platformApi(`/firms/${firm.id}/billing`, { method: 'POST', json: { action, ...extra } }); toast.success(ok); await load(); onChange?.(); return true; }
    catch (e: any) { toast.error(e?.message || 'That did not work'); return false; } finally { setBusy(null); }
  };

  if (error) return <ErrorNote message={error} />;
  if (!data) return <TableSkeleton rows={3} />;
  const b = data.billing;
  const s = firm.subscription;
  const live = b.subscription && !['canceled', 'incomplete_expired'].includes(b.status);
  const spin = (k: string) => (busy === k ? <Loader2 className="animate-spin" /> : null);

  const toManual = async (stripeAction: 'keep' | 'cancel_period_end' | 'cancel_now') => {
    if (stripeAction === 'cancel_now' && !window.confirm(`End ${firm.name}'s Stripe subscription now? The firm keeps access; you bill it by hand from here.`)) return;
    if (await act('mode', 'Billing switched to manual', { mode: 'manual', stripe: stripeAction })) setSwitching(false);
  };
  const toStripe = () => {
    if (!live && !window.confirm(b.subscription
      ? `${firm.name}'s Stripe subscription has ended. Switch to Stripe anyway? Nothing is billed until you start billing again, and the firm drops out of manual MRR and payment-due tracking.`
      : `${firm.name} has no Stripe subscription. Switch to Stripe anyway? Nothing is billed until you start billing, and the firm drops out of manual MRR and payment-due tracking.`)) return;
    if (live && !window.confirm(`Bill ${firm.name} through Stripe again? Access follows the subscription (${(BILLING_LABEL[b.status] || b.status).toLowerCase()}) from now on.`)) return;
    void act('mode', 'Billing switched to Stripe', { mode: 'stripe' });
  };
  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-[13px] text-muted-foreground">Billing</p>
      <div role="group" aria-label="Billing mode" className="inline-flex rounded-lg border bg-card p-0.5">
        {(['stripe', 'manual'] as const).map((m) => (
          <button key={m} type="button" aria-pressed={data.mode === m} disabled={!!busy || (m === 'stripe' && data.mode !== 'stripe' && !data.state.enabled)}
            title={m === 'stripe' && !data.state.enabled ? data.state.reason : undefined}
            onClick={() => { if (m === data.mode) return; if (m === 'stripe') toStripe(); else if (live) setSwitching(true); else void toManual('keep'); }}
            className={`rounded-md px-3 py-1 text-[13px] disabled:opacity-50 ${data.mode === m ? 'bg-foreground/[0.08] font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
            {m === 'stripe' ? 'Stripe' : 'Manual'}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{data.mode === 'manual' ? 'You record payments by hand. Stripe never changes this firm’s access.' : 'Stripe invoices and collects. You can still mark an invoice paid outside Stripe.'}</p>
    </div>
  );
  const switchPanel = switching && (
    <Panel className="p-5">
      <p className="text-[14px] font-medium">Bill {firm.name} by hand</p>
      <p className="mt-1 text-[13px] text-muted-foreground">The firm has a Stripe subscription ({(BILLING_LABEL[b.status] || b.status).toLowerCase()}). In manual mode Stripe can no longer sign the firm out. What should happen to the subscription?</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => toManual('cancel_period_end')}>{spin('mode')}End it at period end ({shortDate(b.period_end)})</Button>
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => toManual('cancel_now')}>End it now</Button>
        <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => toManual('keep')}>Keep it running</Button>
        <Button size="sm" variant="ghost" onClick={() => setSwitching(false)}>Back</Button>
      </div>
    </Panel>
  );
  const payForm = paying && <PaymentForm firm={firm} invoice={paying.invoice} busy={busy === 'record_payment'} onCancel={() => setPaying(null)} onSave={async (body) => { if (await act('record_payment', paying.invoice ? 'Invoice marked paid' : 'Payment recorded', body)) setPaying(null); }} />;
  const ledger = (data.mode === 'manual' || data.payments.length > 0) && (
    <PaymentsTable payments={data.payments} onVoid={(p) => { const reason = window.prompt(`Void the ${money(p.amount, p.currency)} payment of ${shortDate(p.received_at)}? Give a reason:`); if (reason?.trim()) void act('void_payment', 'Payment voided', { payment: p.id, reason }); }} />
  );

  if (data.mode === 'manual') {
    const m = data.manual;
    const due = m.status === 'active' && m.price_monthly > 0 && !!m.paid_through && Date.parse(m.paid_through.replace(' ', 'T')) < Date.now();
    const received = Object.entries(data.payments.filter((p) => !p.voided).reduce((t: Record<string, number>, p) => { t[p.currency] = (t[p.currency] || 0) + p.amount; return t; }, {})).map(([c, v]) => money(v, c)).join(' + ');
    return (
      <div className="space-y-6">
        {header}
        <Panel className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="primary">Billed manually</Pill>
            {due && <Pill tone="judgment">Payment due</Pill>}
            {live && <Pill tone="muted">Stripe subscription still {(BILLING_LABEL[b.status] || b.status).toLowerCase()}{b.cancel_at ? `, ends ${shortDate(b.cancel_at)}` : ''}</Pill>}
          </div>
          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
            <Stat label="Price" value={<span className="text-xl">{m.price_monthly ? money(m.price_monthly, m.currency) : 'No charge'}</span>} hint={`per month, ${m.plan}`} />
            <Stat label="Paid through" value={<span className="text-xl">{shortDate(m.paid_through) || 'Nothing yet'}</span>} hint={due ? 'overdue' : m.status === 'trial' && m.trial_ends ? `trial ends ${shortDate(m.trial_ends)}` : ''} tone={due ? 'judgment' : undefined} />
            <Stat label="Received, all time" value={<span className="text-xl">{received || money(0, m.currency)}</span>} hint={((n) => `${n} payment${n === 1 ? '' : 's'}`)(data.payments.filter((p) => !p.voided).length)} />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t pt-4">
            {!paying && <Button size="sm" onClick={() => setPaying({})}><Plus />Record payment</Button>}
            <p className="text-xs text-muted-foreground">Change the price under Subscription. Access is yours to manage there too: suspending signs the firm out.</p>
          </div>
        </Panel>
        {switchPanel}
        {payForm}
        {ledger}
      </div>
    );
  }
  if (!data.state.enabled) return <div className="space-y-6">{header}<Panel><EmptyState title="Stripe is not connected" body={`${data.state.reason || ''}. Switch to Manual to bill this firm by hand.`} /></Panel></div>;

  return (
    <div className="space-y-6">
      {header}
      {switchPanel}
      {!live ? (
        <Panel className="p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <p className="text-[14px] font-medium">Start billing {firm.name}</p>
            <ModeBadge state={data.state} />
            {b.status === 'canceled' && <Pill tone="muted">Previous subscription cancelled {shortDate(b.canceled_at)}</Pill>}
          </div>
          <p className="mb-4 text-[13px] text-muted-foreground">
            Creates the firm as a Stripe customer and a monthly subscription for {s.price_monthly ? <strong className="text-foreground">{money(s.price_monthly, s.currency)}</strong> : 'the monthly price'} on the {s.plan || 'Pilot'} plan.
            {s.status === 'trial' && s.trial_ends ? ` The trial runs to ${shortDate(s.trial_ends)}; the first invoice follows.` : ' The first invoice is issued now.'} Change the plan, price or billing email under Subscription first.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="How the firm pays">
              <select value={collection} onChange={(e) => setCollection(e.target.value as any)} className={selectCls}>
                <option value="send_invoice">Invoice by email (bank transfer or card)</option>
                <option value="charge_automatically">Charge the card or account on file</option>
              </select>
            </Field>
            {collection === 'send_invoice' && <Field label="Days to pay"><Input type="number" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-9" /></Field>}
            <Field label="Invoices go to"><Input value={s.billing_email || 'Add a billing email under Subscription'} readOnly className="h-9 text-muted-foreground" /></Field>
          </div>
          <div className="mt-5 border-t pt-4">
            <Button size="sm" disabled={!!busy || !s.price_monthly || !s.billing_email} onClick={() => act('start', 'Billing started', { collection, days_until_due: days })}>{spin('start')}Start billing</Button>
          </div>
        </Panel>
      ) : (
        <Panel className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={BILLING_TONE[b.status] || 'muted'}>{BILLING_LABEL[b.status] || b.status}</Pill>
            <ModeBadge state={data.state} />
            {b.cancel_at && <Pill tone="judgment">Ends {shortDate(b.cancel_at)}</Pill>}
            <span className="ml-auto text-xs text-muted-foreground">Synced {shortDate(b.synced)}</span>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            <Stat label="Price" value={<span className="text-xl">{money(b.amount, b.currency)}</span>} hint={`per ${b.interval || 'month'}`} />
            <Stat label="Current period ends" value={<span className="text-xl">{shortDate(b.period_end) || '–'}</span>} hint={b.collection === 'send_invoice' ? 'invoiced by email' : 'charged automatically'} />
            <Stat label="Next invoice" value={<span className="text-xl">{b.upcoming ? money(b.upcoming.amount, b.upcoming.currency) : '–'}</span>} hint={b.upcoming?.at ? shortDate(b.upcoming.at) : b.cancel_at ? 'none, cancelling' : ''} />
            <Stat label="Payment method" value={<span className={`text-[15px] ${b.paymentMethod ? 'capitalize' : ''}`}>{b.paymentMethod || (b.collection === 'send_invoice' ? 'Pays by invoice' : 'None on file')}</span>} hint={b.paymentMethod || b.collection === 'send_invoice' ? '' : 'The firm admin can add one under Billing'} />
          </div>
          <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => act('sync', 'Synced from Stripe')}>{spin('sync') || <RefreshCw />}Sync</Button>
            {b.cancel_at
              ? <Button size="sm" variant="outline" disabled={!!busy} onClick={() => act('resume', 'Cancellation withdrawn')}>{spin('resume')}Keep billing</Button>
              : <Button size="sm" variant="outline" disabled={!!busy} onClick={() => { if (window.confirm(`Cancel ${firm.name}'s subscription at the end of the current period (${shortDate(b.period_end)})? The firm keeps access until then.`)) void act('cancel', 'Set to cancel at period end'); }}>{spin('cancel')}Cancel at period end</Button>}
            <Button size="sm" variant="ghost" className="text-blocked hover:text-blocked" disabled={!!busy} onClick={() => { if (window.confirm(`Cancel ${firm.name}'s subscription now? Everyone at the firm is signed out at once. No final invoice is raised. Their data is kept.`)) void act('cancel_now', 'Subscription cancelled'); }}>{spin('cancel_now')}Cancel now</Button>
            <span className="flex-1" />
            {b.subscriptionUrl && <Button size="sm" variant="ghost" asChild><a href={b.subscriptionUrl} target="_blank" rel="noreferrer">Open in Stripe<ExternalLink /></a></Button>}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Plan and price changes under Subscription go to Stripe and apply from the next invoice. A late payment never signs the firm out by itself; a cancelled subscription does.</p>
        </Panel>
      )}

      <section>
        <SectionTitle action={b.customerUrl ? <a href={b.customerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Customer in Stripe<ExternalLink className="size-3" /></a> : undefined}>Invoices</SectionTitle>
        {!data.invoices.length ? <Panel><EmptyState title="No invoices yet" body="Invoices appear here as Stripe issues them." /></Panel> : (
          <DataTable>
            <thead><tr><th>Invoice</th><th>Status</th><th>Amount</th><th>Issued</th><th>Due</th><th>Paid</th><th /></tr></thead>
            <tbody>
              {data.invoices.map((i) => (
                <tr key={i.id}>
                  <td className="font-mono text-[12.5px]">{i.number || i.id.slice(-10)}</td>
                  <td><Pill tone={INVOICE_TONE[i.status] || 'muted'}>{i.status}</Pill>{i.attempts > 1 && i.status !== 'paid' && <div className="mt-1 text-xs text-muted-foreground">{i.attempts} attempts</div>}</td>
                  <td className="nums whitespace-nowrap">{money(i.total, i.currency)}{i.remaining > 0 && i.status === 'open' && <div className="text-xs text-muted-foreground">{money(i.remaining, i.currency)} due</div>}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{shortDate(i.issued_at)}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{shortDate(i.due_at)}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{shortDate(i.paid_at)}</td>
                  <td className="whitespace-nowrap text-right">{(i.status === 'open' || i.status === 'draft') && <Button size="sm" variant="outline" className="mr-3 h-7" onClick={() => setPaying({ invoice: { ...i, remaining: i.status === 'draft' ? i.total : i.remaining } })}>Mark paid</Button>}{i.hosted_url && <a href={i.hosted_url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground">View</a>}{i.pdf_url && <a href={i.pdf_url} target="_blank" rel="noreferrer" className="ml-3 text-xs text-muted-foreground hover:text-foreground">PDF</a>}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
      {payForm}
      {ledger}
    </div>
  );
}

// The local calendar day: in India before 05:30 the UTC date is still yesterday.
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

function PaymentForm({ firm, invoice, busy, onSave, onCancel }: {
  firm: { name: string; subscription: { price_monthly: number; currency: string } };
  invoice?: { id: string; number: string; remaining: number; currency: string };
  busy: boolean; onSave: (body: Record<string, unknown>) => void; onCancel: () => void;
}) {
  const [f, setF] = React.useState({ amount: String(firm.subscription.price_monthly || ''), currency: firm.subscription.currency || 'USD', method: 'bank_transfer', reference: '', received_at: today(), period_end: '', note: '' });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const body: Record<string, unknown> = { method: f.method, reference: f.reference, received_at: f.received_at, note: f.note };
    if (invoice) body.stripe_invoice = invoice.id;
    else {
      body.amount = Number(f.amount);
      body.currency = f.currency;
      if (f.period_end) body.period_end = f.period_end;
    }
    onSave(body);
  };
  return (
    <Panel className="p-5 sm:p-6">
      <form onSubmit={submit}>
        <p className="text-[14px] font-medium">{invoice ? `Mark invoice ${invoice.number || ''} paid outside Stripe` : `Record a payment from ${firm.name}`}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">{invoice ? `Stripe records ${money(invoice.remaining, invoice.currency)} as paid out of band and stops chasing the invoice. This cannot be undone.` : 'Counts as collected revenue and moves the paid-through date. A mistake can be voided later, never deleted.'}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {!invoice && (
            <Field label="Amount received">
              <div className="flex gap-2">
                <select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} className={`${selectCls} w-24`} aria-label="Currency"><option>USD</option><option>INR</option></select>
                <Input type="number" min={0.01} step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className="h-9" aria-label="Amount" />
              </div>
            </Field>
          )}
          <Field label="How it was paid">
            <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} className={selectCls}>
              {Object.entries(PAYMENT_METHOD_LABEL).filter(([k]) => k !== 'stripe').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Reference" hint="UTR, cheque or wire number"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} className="h-9" maxLength={200} /></Field>
          <Field label="Received on"><Input type="date" required max={today()} value={f.received_at} onChange={(e) => setF({ ...f, received_at: e.target.value })} className="h-9" /></Field>
          {!invoice && <Field label="Paid through" hint="Empty: one month on"><Input type="date" value={f.period_end} onChange={(e) => setF({ ...f, period_end: e.target.value })} className="h-9" /></Field>}
          <Field label="Note" className={invoice ? 'sm:col-span-2' : ''}><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className="h-9" maxLength={2000} /></Field>
        </div>
        <div className="mt-5 flex gap-2 border-t pt-4">
          <Button size="sm" type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{invoice ? 'Mark paid' : 'Record payment'}</Button>
          <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </Panel>
  );
}

function PaymentsTable({ payments, onVoid }: { payments: Payment[]; onVoid: (p: Payment) => void }) {
  return (
    <section>
      <SectionTitle>Payments recorded by hand</SectionTitle>
      {!payments.length ? <Panel><EmptyState title="No payments recorded" body="Payments you record appear here, and as receipts in the firm admin's Billing tab." /></Panel> : (
        <DataTable>
          <thead><tr><th>Received</th><th>Amount</th><th>Method</th><th>Covers</th><th>Recorded by</th><th /></tr></thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id} className={p.voided ? 'opacity-55' : ''}>
                <td className="whitespace-nowrap">{shortDate(p.received_at)}</td>
                <td className="nums whitespace-nowrap">{p.voided ? <s>{money(p.amount, p.currency)}</s> : money(p.amount, p.currency)}{p.voided && <div className="text-xs text-muted-foreground">Voided: {p.void_reason}</div>}</td>
                <td>{p.methodLabel}{p.reference && <div className="font-mono text-xs text-muted-foreground">{p.reference}</div>}{p.stripe_invoice && <div className="text-xs text-muted-foreground">Settled a Stripe invoice</div>}</td>
                <td className="whitespace-nowrap text-muted-foreground">{p.period_start && p.period_end ? `${shortDate(p.period_start)} to ${shortDate(p.period_end)}` : ''}{p.note && <div className="max-w-[240px] truncate text-xs" title={p.note}>{p.note}</div>}</td>
                <td className="text-muted-foreground">{p.recorded_by}</td>
                <td className="text-right">{!p.voided && !p.stripe_invoice && <Button size="sm" variant="ghost" className="h-7 text-muted-foreground" onClick={() => onVoid(p)}>Void</Button>}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}
