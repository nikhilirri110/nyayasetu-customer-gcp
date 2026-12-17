'use client';
// Billing (firm admins): plan, what is due next, invoices, and the Stripe
// customer portal for payment methods and billing details. Plan changes are
// agreed with Nyaya Setu, so they are not offered here.
import * as React from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Panel, Pill, SectionTitle, Stat } from '@/components/os/ui';
import { osApi } from '@/lib/os/pb';
import { DataTable, ErrorNote, TableSkeleton } from './shared';

interface Receipt { id: string; amount: number; currency: string; methodLabel: string; reference: string; received_at: string; period_start: string; period_end: string; stripe_invoice: string }
interface Billing {
  enabled: boolean; plan: string; seats: number; status: string;
  mode: 'stripe' | 'manual';
  manual: { price_monthly: number; currency: string; paid_through: string };
  payments: Receipt[];
  billing: { status: string; collection: string; amount: number; currency: string; period_end: string; cancel_at: string; trial_ends: string; upcoming: { amount: number; currency: string; at: string } | null; paymentMethod: string };
  invoices: { id: string; number: string; status: string; currency: string; total: number; remaining: number; issued_at: string; due_at: string; paid_at: string; hosted_url: string; pdf_url: string }[];
}

const money = (n: number, c: string) => { try { return new Intl.NumberFormat(c === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: c || 'USD' }).format(n || 0); } catch { return `${c} ${n}`; } };
const day = (s?: string) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T')); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const STATUS: Record<string, [string, 'ok' | 'run' | 'judgment' | 'blocked' | 'muted']> = {
  active: ['Active', 'ok'], trialing: ['Trial', 'run'], past_due: ['Payment overdue', 'judgment'], unpaid: ['Unpaid', 'blocked'],
  canceled: ['Cancelled', 'muted'], incomplete: ['Waiting for first payment', 'judgment'], paused: ['Paused', 'blocked'],
};
const INVOICE: Record<string, [string, 'ok' | 'run' | 'blocked' | 'muted']> = { paid: ['Paid', 'ok'], open: ['Due', 'run'], void: ['Void', 'muted'], uncollectible: ['Unpaid', 'blocked'] };

export function BillingTab() {
  const [data, setData] = React.useState<Billing | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [opening, setOpening] = React.useState(false);
  React.useEffect(() => { osApi<Billing>('/billing').then(setData).catch((e) => setError(e.message)); }, []);

  const portal = async () => {
    setOpening(true);
    try { const { url } = await osApi<{ url: string }>('/billing/portal', { method: 'POST' }); window.location.href = url; }
    catch (e: any) { toast.error(e?.message || 'Could not open billing'); setOpening(false); }
  };

  if (error) return <ErrorNote message={error} />;
  if (!data) return <TableSkeleton rows={3} />;
  const b = data.billing;
  const [label, tone] = STATUS[b.status] || ['Not billed yet', 'muted'];
  const overdue = data.invoices.filter((i) => i.status === 'open' && i.due_at && Date.parse(i.due_at.replace(' ', 'T')) < Date.now());
  const receipts = !!data.payments.length && (
    <section>
      <SectionTitle>Payments received</SectionTitle>
      <DataTable>
        <thead><tr><th>Received</th><th>Amount</th><th>Method</th><th>Covers</th></tr></thead>
        <tbody>
          {data.payments.map((p) => (
            <tr key={p.id}>
              <td className="whitespace-nowrap">{day(p.received_at)}</td>
              <td className="nums whitespace-nowrap">{money(p.amount, p.currency)}</td>
              <td>{p.methodLabel}{p.reference && <div className="font-mono text-xs text-muted-foreground">{p.reference}</div>}</td>
              <td className="whitespace-nowrap text-muted-foreground">{p.period_start && p.period_end ? `${day(p.period_start)} to ${day(p.period_end)}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </section>
  );

  const invoiceList = (
    <section>
      <SectionTitle>Invoices{overdue.length ? ` · ${overdue.length} overdue` : ''}</SectionTitle>
      {!data.invoices.length ? <p className="text-[13px] text-muted-foreground">None yet. Your first invoice appears here when it is issued.</p> : (
        <DataTable>
          <thead><tr><th>Invoice</th><th>Status</th><th>Amount</th><th>Issued</th><th>Due</th><th /></tr></thead>
          <tbody>
            {data.invoices.map((i) => {
              const [l, t] = INVOICE[i.status] || [i.status, 'muted'];
              return (
                <tr key={i.id}>
                  <td className="font-mono text-[12.5px]">{i.number || '–'}</td>
                  <td><Pill tone={t}>{l}</Pill></td>
                  <td className="nums whitespace-nowrap">{money(i.total, i.currency)}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{day(i.issued_at)}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{i.status === 'paid' ? `Paid ${day(i.paid_at)}` : day(i.due_at)}</td>
                  <td className="whitespace-nowrap text-right">
                    {i.status === 'open' && i.hosted_url ? <Button size="sm" variant="outline" asChild><a href={i.hosted_url} target="_blank" rel="noreferrer">Pay</a></Button> : i.hosted_url && <a href={i.hosted_url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground">View</a>}
                    {i.pdf_url && <a href={i.pdf_url} target="_blank" rel="noreferrer" className="ml-3 text-xs text-muted-foreground hover:text-foreground">PDF</a>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      )}
    </section>
  );

  if (data.mode === 'manual') {
    const m = data.manual;
    // Nyaya Setu can bill by hand while an earlier Stripe subscription runs out (or keeps running):
    // its invoices are still real and still due, so they stay visible with the portal.
    const stripeLive = !!b.status && !['canceled', 'incomplete_expired'].includes(b.status);
    const stripeOpen = data.invoices.some((i) => i.status === 'open');
    return (
      <div className="space-y-10">
        <Panel className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[15px] font-medium">{data.plan} plan</p>
            <Pill tone="primary">Invoiced by CouncilGPT</Pill>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
            <Stat label="Price" value={<span className="text-xl">{m.price_monthly ? money(m.price_monthly, m.currency) : 'No charge'}</span>} hint={`a month · ${data.seats} seats`} />
            <Stat label="Paid through" value={<span className="text-xl">{day(m.paid_through) || '–'}</span>} />
            <Stat label="Payment" value={<span className="text-[15px]">Directly to Nyaya Setu</span>} hint="Bank transfer, UPI or as agreed" />
          </div>
          <p className="mt-5 border-t pt-4 text-xs text-muted-foreground">For invoices, payment details or changes to your plan or seats, contact CouncilGPT.</p>
        </Panel>
        {receipts || (
          <section>
            <SectionTitle>Payments received</SectionTitle>
            <p className="text-[13px] text-muted-foreground">None recorded yet.</p>
          </section>
        )}
        {data.enabled && (stripeLive || stripeOpen) && (
          <>
            {overdue.length > 0 && <ErrorNote message="A Stripe invoice is overdue. Pay it below, or contact CouncilGPT if it was already paid another way." />}
            <Panel className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[15px] font-medium">Stripe subscription</p>
                <Pill tone={tone}>{label}</Pill>
                {b.cancel_at && <Pill tone="judgment">Ends {day(b.cancel_at)}</Pill>}
              </div>
              <p className="mt-2 text-[13px] text-muted-foreground">{stripeLive ? 'Your earlier subscription on Stripe is still running, so Stripe may still issue invoices or charge the payment method on file.' : 'Stripe still has an open invoice for your firm.'} Contact CouncilGPT if anything here looks wrong.</p>
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
                <Button size="sm" onClick={portal} disabled={opening}>{opening ? <Loader2 className="animate-spin" /> : <ExternalLink />}Manage billing</Button>
                <p className="text-xs text-muted-foreground">Payment method, billing email, address and tax ID, on Stripe.</p>
              </div>
            </Panel>
            {invoiceList}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {b.status === 'past_due' && <ErrorNote message="A payment is overdue. Your firm keeps access while it is settled; pay the open invoice below or update the payment method." />}
      <Panel className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[15px] font-medium">{data.plan} plan</p>
          <Pill tone={tone}>{label}</Pill>
          {b.cancel_at && <Pill tone="judgment">Ends {day(b.cancel_at)}</Pill>}
        </div>
        {!data.enabled ? (
          <p className="mt-2 text-[13px] text-muted-foreground">Billing for your firm has not been set up yet. Nyaya Setu will set it up with you; invoices will then appear here.</p>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
              <Stat label="Price" value={<span className="text-xl">{money(b.amount, b.currency)}</span>} hint={`a month · ${data.seats} seats`} />
              <Stat label={b.trial_ends ? 'Trial ends' : 'Renews'} value={<span className="text-xl">{day(b.trial_ends || b.period_end) || '–'}</span>} />
              <Stat label="Next invoice" value={<span className="text-xl">{b.upcoming ? money(b.upcoming.amount, b.upcoming.currency) : '–'}</span>} hint={b.upcoming?.at ? day(b.upcoming.at) : ''} />
              <Stat label="Payment" value={<span className={`text-[15px] ${b.paymentMethod ? 'capitalize' : ''}`}>{b.paymentMethod || (b.collection === 'send_invoice' ? 'By invoice' : 'None on file')}</span>} hint={b.collection === 'send_invoice' ? 'Invoices are emailed to your billing contact' : 'Charged automatically'} />
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3 border-t pt-4">
              <Button size="sm" onClick={portal} disabled={opening}>{opening ? <Loader2 className="animate-spin" /> : <ExternalLink />}Manage billing</Button>
              <p className="text-xs text-muted-foreground">Payment method, billing email, address and tax ID, on Stripe. To change your plan or seats, contact CouncilGPT.</p>
            </div>
          </>
        )}
      </Panel>

      {data.enabled && invoiceList}
      {receipts}
    </div>
  );
}
