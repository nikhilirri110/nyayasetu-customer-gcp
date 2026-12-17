'use client';
// Super admin: one firm. Usage, people, subscription, features, knowledge and offboarding.
// Counts only: nothing here opens a matter, document or conversation.
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, MoreHorizontal, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState, PageHeader, Panel, Pill, SectionTitle, Segmented, Stat } from '@/components/os/ui';
import { DataTable, ErrorNote, TableSkeleton } from '@/components/os/admin/shared';
import { ago, money, NeedsCode, platformApi, shortDate } from './api';
import { ChipsInput, Field, KnowledgeUploader, LinkList, selectCls, Toggle, type IssuedLink } from './fields';
import { minutes, STATUS_LABEL, STATUS_TONE, type UsageT } from './overview';
import { useCountry } from '@/components/os/country';
import { FirmBillingTab } from './billing';
import { OffboardTab } from './offboard';
import { WORKFLOW_FLAGS, WORKFLOW_HINT, WORKFLOW_LABEL, type WorkflowFlag } from '@/lib/os/workflow';
import { terms } from '@/lib/os/country';

const ROLES: [string, string][] = [['admin', 'Firm admin'], ['partner', 'Partner'], ['associate', 'Associate'], ['paralegal', 'Paralegal'], ['knowledge', 'Knowledge lawyer']];
const roleLabel = (r: string) => ROLES.find((x) => x[0] === r)?.[1] || r;

interface Detail {
  firm: {
    id: string; name: string; slug: string; created: string; onboarded_at: string;
    profile: { offices?: string[]; practices?: string[]; jurisdictions?: string[]; website?: string; contact_name?: string; contact_phone?: string };
    subscription: { plan: string; status: string; seats: number; trial_ends: string; renews_on: string; price_monthly: number; currency: string; ai_budget_usd: number; billing_email: string };
    features: { voice_agent: boolean; independent_council: boolean; decision_checks: boolean; knowledge_graph: boolean; web_browser?: boolean } & Partial<Record<WorkflowFlag, boolean>>;
    models: { provider: string; processing_region: string };
    notes: string;
  };
  people: { id: string; name: string; email: string; role: string; disabled: boolean; last_seen: string; created: string; activity: { events: number; lastAt: string } | null }[];
  invites: { id: string; kind: string; email: string; name: string; role: string; expires: string; created: string }[];
  counts: { matters: number; sources: number; library: number; playbooks: number; clauses: number; people: number; invited: number };
  usage: { mtd: UsageT; lastMonth: UsageT; series: { day: string; aiUsd: number; calls: number; active: number }[] };
}

type Tab = 'overview' | 'people' | 'subscription' | 'billing' | 'settings' | 'knowledge' | 'offboard';
const d10 = (s?: string) => (s ? String(s).slice(0, 10) : '');

export function FirmDetail({ id }: { id: string }) {
  const [data, setData] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<Tab>('overview');
  const [loading, setLoading] = React.useState(true);
  const load = React.useCallback(async () => {
    setLoading(true);
    try { setData(await platformApi<Detail>(`/firms/${id}`)); setError(null); }
    catch (e: any) { if (!(e instanceof NeedsCode)) setError(e?.message || 'Could not load'); }
    finally { setLoading(false); }
  }, [id]);
  React.useEffect(() => { void load(); }, [load]);

  if (error) return <ErrorNote message={error} />;
  if (!data) return <TableSkeleton rows={4} />;
  const f = data.firm;
  const s = f.subscription;

  return (
    <div className="space-y-6">
      <Link href="/platform" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />All firms</Link>
      <PageHeader
        title={f.name}
        meta={<span className="inline-flex flex-wrap items-center gap-2"><Pill tone={STATUS_TONE[s.status] || 'muted'}>{STATUS_LABEL[s.status] || s.status}</Pill>{s.plan || 'Pilot'} · {data.counts.people}{s.seats ? ` of ${s.seats}` : ''} seats · onboarded {shortDate(f.onboarded_at || f.created)}</span>}
        actions={<Button size="sm" variant="ghost" onClick={load} aria-label="Refresh"><RefreshCw className={loading ? 'animate-spin' : ''} /></Button>}
      >
        <Segmented<Tab> label="Section" value={tab} onChange={setTab} options={[['overview', 'Usage'], ['people', 'People'], ['subscription', 'Subscription'], ['billing', 'Billing'], ['settings', 'Settings'], ['knowledge', 'Knowledge'], ['offboard', 'Offboarding']]} className="max-w-full overflow-x-auto" />
      </PageHeader>

      {tab === 'overview' && <UsageTab data={data} />}
      {tab === 'people' && <PeopleTab data={data} reload={load} />}
      {tab === 'subscription' && <SubscriptionTab data={data} reload={load} />}
      {tab === 'billing' && <FirmBillingTab firm={f} onChange={load} />}
      {tab === 'settings' && <SettingsTab data={data} reload={load} />}
      {tab === 'knowledge' && <KnowledgeTab firmId={f.id} name={f.name} />}
      {tab === 'offboard' && <OffboardTab firm={f} onChange={load} />}
    </div>
  );
}

function UsageTab({ data }: { data: Detail }) {
  const m = data.usage.mtd, l = data.usage.lastMonth, s = data.firm.subscription;
  const pct = s.ai_budget_usd ? Math.round((m.aiUsd / s.ai_budget_usd) * 100) : 0;
  return (
    <div className="space-y-6">
      <Panel className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-4">
        <Stat label="AI spend, this month" value={money(m.aiUsd, 'USD')} hint={s.ai_budget_usd ? `${pct}% of ${money(s.ai_budget_usd, 'USD')} budget` : `last month ${money(l.aiUsd, 'USD')}`} tone={pct >= 90 ? 'blocked' : undefined} />
        <Stat label="Model calls" value={m.modelCalls} hint={`${m.lisaSteps} Nyaya Setu steps completed`} />
        <Stat label="Active people" value={m.activeUsers} hint={`of ${data.counts.people}`} />
        <Stat label={`${terms().Matters} opened`} value={m.mattersOpened} hint={`${data.counts.matters} in total`} />
        <Stat label="Documents added" value={m.documents} hint={`${data.counts.sources} on ${terms().matters}`} />
        <Stat label="Transcription" value={minutes(m.transcribeMin)} hint={money(m.transcribeUsd, 'USD')} />
        <Stat label="Voice sessions" value={m.voiceSessions} />
        <Stat label="Library" value={data.counts.library + data.counts.playbooks} hint={`${data.counts.playbooks} playbooks, ${data.counts.library} documents`} />
      </Panel>
      <section>
        <SectionTitle>People this month</SectionTitle>
        <DataTable>
          <thead><tr><th>Person</th><th>Role</th><th>Actions this month</th><th>Last active</th></tr></thead>
          <tbody>
            {data.people.map((p) => (
              <tr key={p.id}><td>{p.name}{p.disabled && <span className="ml-2 text-xs text-muted-foreground">(deactivated)</span>}</td><td>{roleLabel(p.role)}</td><td className="nums">{p.activity?.events || 0}</td><td className="text-muted-foreground">{ago(p.last_seen)}</td></tr>
            ))}
          </tbody>
        </DataTable>
      </section>
    </div>
  );
}

function PeopleTab({ data, reload }: { data: Detail; reload: () => void }) {
  const [adding, setAdding] = React.useState(false);
  const [form, setForm] = React.useState({ name: '', email: '', role: 'associate' });
  const [busy, setBusy] = React.useState(false);
  const [issued, setIssued] = React.useState<{ title: string; links: IssuedLink[] } | null>(null);
  const seats = data.firm.subscription.seats || 0;
  const used = data.counts.people + data.counts.invited;
  const full = !!seats && used >= seats;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await platformApi<{ link: string; expires: string; emailed?: boolean }>(`/firms/${data.firm.id}/people`, { method: 'POST', json: form });
      setIssued({ title: `Invitation for ${form.name}`, links: [{ ...form, link: r.link, expires: r.expires, emailed: r.emailed }] });
      setForm({ name: '', email: '', role: 'associate' }); setAdding(false); reload();
    } catch (err: any) { toast.error(err?.message || 'Could not add'); } finally { setBusy(false); }
  };
  const act = async (body: Record<string, unknown>, ok: string, who?: { name: string; email: string; role: string }) => {
    try {
      const r = await platformApi<{ link?: string; expires?: string; emailed?: boolean }>(`/firms/${data.firm.id}/people`, { method: 'PATCH', json: body });
      if (r.link && who) setIssued({ title: body.action === 'reactivate' ? `${who.name} is back and has a link to set a password` : `Password reset link for ${who.name}`, links: [{ ...who, link: r.link, expires: r.expires || '', emailed: r.emailed }] });
      toast.success(ok); reload();
    } catch (e: any) { toast.error(e?.message || 'Could not do that'); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-[13px] text-muted-foreground">{used}{seats ? ` of ${seats}` : ''} seats used ({data.counts.people} people, {data.counts.invited} open invitations).{full ? ' Raise the seats under Subscription to add more.' : ''}</p>
        {!adding && <Button size="sm" onClick={() => { setAdding(true); setIssued(null); }} disabled={full}><Plus />Add person</Button>}
      </div>
      {adding && (
        <form onSubmit={add} className="grid gap-3 rounded-xl border bg-card p-4 md:grid-cols-[1fr_1.2fr_170px_auto_auto] md:items-end">
          <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus className="h-9" /></Field>
          <Field label="Email"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required className="h-9" /></Field>
          <Field label="Role"><select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={selectCls}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Button type="submit" size="sm" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Create link</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
        </form>
      )}
      {issued && <LinkList links={issued.links} title={issued.title} />}

      {!!data.invites.length && (
        <section>
          <SectionTitle>Open links</SectionTitle>
          <ul className="divide-y rounded-xl border bg-card">
            {data.invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
                <span className="font-medium">{i.name || i.email}</span>
                <span className="text-muted-foreground">{i.email} · {i.kind === 'reset' ? 'password reset' : roleLabel(i.role)}</span>
                <span className="ml-auto text-xs text-muted-foreground">expires {shortDate(i.expires)}</span>
                <Button size="sm" variant="ghost" onClick={() => act({ invite: i.id, action: 'revoke' }, 'Link revoked')}>Revoke</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <SectionTitle>People</SectionTitle>
        {!data.people.length ? <Panel><EmptyState title="No one has joined yet" body="People appear here once they open their invitation link and choose a password." /></Panel> : (
          <DataTable>
            <thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Last active</th><th /></tr></thead>
            <tbody>
              {data.people.map((p) => (
                <tr key={p.id}>
                  <td><div className="font-medium">{p.name}</div><div className="text-xs text-muted-foreground">{p.email}</div></td>
                  <td>
                    <select value={p.role} onChange={(e) => act({ user: p.id, action: 'role', role: e.target.value }, 'Role changed')} className="h-8 rounded-md border bg-card px-2 text-[13px]" aria-label={`Role for ${p.name}`}>
                      {ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </td>
                  <td>{p.disabled ? <Pill tone="muted">Deactivated</Pill> : <Pill tone="ok">Active</Pill>}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{ago(p.last_seen)}</td>
                  <td className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><button aria-label={`Actions for ${p.name}`} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><MoreHorizontal className="size-4" /></button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        {p.disabled ? (
                          <DropdownMenuItem onSelect={() => act({ user: p.id, action: 'reactivate' }, 'Reactivated', p)}>Reactivate</DropdownMenuItem>
                        ) : (
                          <>
                            <DropdownMenuItem onSelect={() => act({ user: p.id, action: 'reset' }, 'Reset link created', p)}>Password reset link</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-blocked focus:text-blocked" onSelect={() => { if (window.confirm(`Deactivate ${p.name}? They are signed out everywhere and the seat is freed.`)) act({ user: p.id, action: 'deactivate' }, `${p.name} deactivated`); }}>Deactivate</DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
    </div>
  );
}

function SubscriptionTab({ data, reload }: { data: Detail; reload: () => void }) {
  const s0 = data.firm.subscription;
  const [s, setS] = React.useState({ ...s0, trial_ends: d10(s0.trial_ends), renews_on: d10(s0.renews_on), plan: s0.plan || 'Pilot', status: s0.status || 'active', currency: s0.currency || 'INR' });
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    const locking = (s.status === 'suspended' || s.status === 'cancelled') && s.status !== s0.status;
    if (locking && !window.confirm(`${s.status === 'suspended' ? 'Suspend' : 'Cancel'} ${data.firm.name}? Everyone at the firm is signed out at once and cannot sign in until you reactivate it. Their data is kept.`)) return;
    setBusy(true);
    try {
      // Dates go only when edited here: a payment recorded under Billing moves them meanwhile.
      const { renews_on, trial_ends, ...rest } = s;
      const subscription: Record<string, unknown> = { ...rest, seats: Number(s.seats) || 1, price_monthly: Number(s.price_monthly) || 0, ai_budget_usd: Number(s.ai_budget_usd) || 0 };
      if (renews_on !== d10(s0.renews_on)) subscription.renews_on = renews_on;
      if (trial_ends !== d10(s0.trial_ends)) subscription.trial_ends = trial_ends;
      await platformApi(`/firms/${data.firm.id}`, { method: 'PATCH', json: { subscription } });
      toast.success('Subscription saved'); reload();
    } catch (e: any) { toast.error(e?.message || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Panel className="p-5 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan"><select value={s.plan} onChange={(e) => setS({ ...s, plan: e.target.value })} className={selectCls}>{['Pilot', 'Standard', 'Enterprise'].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Status" hint="Suspended or cancelled signs everyone at the firm out. Data is kept."><select value={s.status} onChange={(e) => setS({ ...s, status: e.target.value })} className={selectCls}><option value="trial">Trial</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="cancelled">Cancelled</option></select></Field>
        <Field label="Seats"><Input type="number" min={1} value={s.seats} onChange={(e) => setS({ ...s, seats: Number(e.target.value) })} className="h-9" /></Field>
        <Field label="Monthly AI budget (USD)" hint="0 means no cap."><Input type="number" min={0} value={s.ai_budget_usd} onChange={(e) => setS({ ...s, ai_budget_usd: Number(e.target.value) })} className="h-9" /></Field>
        <Field label="Trial ends"><Input type="date" value={s.trial_ends} onChange={(e) => setS({ ...s, trial_ends: e.target.value })} className="h-9" /></Field>
        <Field label="Renews on"><Input type="date" value={s.renews_on} onChange={(e) => setS({ ...s, renews_on: e.target.value })} className="h-9" /></Field>
        <Field label="Price per month"><div className="flex gap-2"><select value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })} className={`${selectCls} w-24`}><option>INR</option><option>USD</option></select><Input type="number" min={0} value={s.price_monthly} onChange={(e) => setS({ ...s, price_monthly: Number(e.target.value) })} className="h-9" /></div></Field>
        <Field label="Billing email"><Input type="email" value={s.billing_email} onChange={(e) => setS({ ...s, billing_email: e.target.value })} className="h-9" /></Field>
      </div>
      <div className="mt-6 border-t pt-4"><Button size="sm" onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save subscription</Button></div>
    </Panel>
  );
}

function SettingsTab({ data, reload }: { data: Detail; reload: () => void }) {
  const country = useCountry();
  const [p, setP] = React.useState({ name: data.firm.name, offices: data.firm.profile.offices || [], practices: data.firm.profile.practices || [], jurisdictions: data.firm.profile.jurisdictions || [], website: data.firm.profile.website || '', contact_name: data.firm.profile.contact_name || '', contact_phone: data.firm.profile.contact_phone || '' });
  const [features, setFeatures] = React.useState(data.firm.features);
  const [notes, setNotes] = React.useState(data.firm.notes);
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    setBusy(true);
    try { await platformApi(`/firms/${data.firm.id}`, { method: 'PATCH', json: { profile: p, features, notes } }); toast.success('Saved'); reload(); }
    catch (e: any) { toast.error(e?.message || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <Panel className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Firm name" className="sm:col-span-2"><Input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} className="h-9" /></Field>
        <Field label="Offices" className="sm:col-span-2"><ChipsInput label="Offices" value={p.offices} onChange={(v) => setP({ ...p, offices: v })} /></Field>
        <Field label="Practice areas" className="sm:col-span-2"><ChipsInput label="Practice areas" value={p.practices} onChange={(v) => setP({ ...p, practices: v })} suggestions={country.practices} /></Field>
        <Field label="Jurisdictions" className="sm:col-span-2"><ChipsInput label="Jurisdictions" value={p.jurisdictions} onChange={(v) => setP({ ...p, jurisdictions: v })} suggestions={country.jurisdictions} /></Field>
        <Field label="Website"><Input value={p.website} onChange={(e) => setP({ ...p, website: e.target.value })} className="h-9" /></Field>
        <Field label="Main contact"><Input value={p.contact_name} onChange={(e) => setP({ ...p, contact_name: e.target.value })} className="h-9" /></Field>
      </Panel>
      <section className="space-y-2">
        <SectionTitle>Features</SectionTitle>
        <Toggle checked={features.voice_agent} onChange={(v) => setFeatures({ ...features, voice_agent: v })} title="Nyaya Setu voice" body="Gemini Live on Google Cloud, United States." />
        <Toggle checked={features.independent_council} onChange={(v) => setFeatures({ ...features, independent_council: v })} title="Independent second opinion" body="A second model family re-reads high-severity issues." />
        <Toggle checked={features.decision_checks} onChange={(v) => setFeatures({ ...features, decision_checks: v })} title="Decision checks" body="Fast typed checks on each finding." />
        <Toggle checked={features.knowledge_graph} onChange={(v) => setFeatures({ ...features, knowledge_graph: v })} title="Knowledge graph" body="Graph tab and graph research in Nyaya Setu's answers." />
        <Toggle checked={!!features.web_browser} onChange={(v) => setFeatures({ ...features, web_browser: v })} title="Nyaya Setu's browser" body={`A browser per ${terms().matter} that Nyaya Setu drives on the web; lawyers watch and take over. US site only.`} />
        {WORKFLOW_FLAGS.map((k) => <Toggle key={k} checked={!!features[k]} onChange={(v) => setFeatures({ ...features, [k]: v })} title={WORKFLOW_LABEL[k]} body={WORKFLOW_HINT[k]} />)}
        <p className="text-xs text-muted-foreground">Models: {data.firm.models.provider || 'as configured on the server'}.</p>
      </section>
      <Field label="Private notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} /></Field>
      <Button size="sm" onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save settings</Button>
    </div>
  );
}

function KnowledgeTab({ firmId, name }: { firmId: string; name: string }) {
  const [lib, setLib] = React.useState<{ documents: any[]; playbooks: any[] } | null>(null);
  const load = React.useCallback(() => { platformApi(`/firms/${firmId}/library`).then(setLib).catch(() => {}); }, [firmId]);
  React.useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-6">
      <Panel className="p-5">
        <SectionTitle>Add to {name}&apos;s library</SectionTitle>
        <KnowledgeUploader firmId={firmId} onDone={load} />
      </Panel>
      {lib && (
        <section>
          <SectionTitle>In the library</SectionTitle>
          {!lib.playbooks.length && !lib.documents.length ? <Panel><EmptyState title="Nothing yet" body="Playbooks, templates and precedents the firm hands over go here." /></Panel> : (
            <DataTable>
              <thead><tr><th>Title</th><th>Kind</th><th>Practice</th><th>Added</th></tr></thead>
              <tbody>
                {lib.playbooks.map((p) => <tr key={p.id}><td>{p.name}</td><td>Playbook · {p.positions} positions</td><td>{p.practice}</td><td className="text-muted-foreground">{shortDate(p.created)}</td></tr>)}
                {lib.documents.map((d) => <tr key={d.id}><td>{d.title}</td><td className="capitalize">{d.kind}</td><td>{d.practice}</td><td className="text-muted-foreground">{shortDate(d.created)}</td></tr>)}
              </tbody>
            </DataTable>
          )}
        </section>
      )}
    </div>
  );
}
