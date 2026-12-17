'use client';
// One-time onboarding of a law firm by the super admin: profile, subscription,
// people, features, review. On create: one invitation link per person, then
// the firm's playbooks and templates go into its library.
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader, Panel, SectionTitle } from '@/components/os/ui';
import { useCountry } from '@/components/os/country';
import { money, platformApi } from './api';
import { ChipsInput, Field, KnowledgeUploader, LinkList, selectCls, Toggle, type IssuedLink } from './fields';
import { terms } from '@/lib/os/country';

const ROLES: [string, string][] = [['admin', 'Firm admin'], ['partner', 'Partner'], ['associate', 'Associate'], ['paralegal', 'Paralegal'], ['knowledge', 'Knowledge lawyer']];
const STEPS = ['Firm', 'Subscription', 'People', 'Features', 'Review'] as const;

const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

interface Person { name: string; email: string; role: string }

export function OnboardFirm() {
  const country = useCountry();
  const india = country.code === 'IN';
  const [step, setStep] = React.useState(0);
  const [firm, setFirm] = React.useState({ name: '', offices: [] as string[], practices: [] as string[], jurisdictions: [] as string[], website: '', contact_name: '', contact_phone: '' });
  const [sub, setSub] = React.useState({ plan: 'Pilot', status: 'trial', seats: 5, trial_ends: plusDays(30), renews_on: '', price_monthly: 0, currency: india ? 'INR' : 'USD', ai_budget_usd: 100, billing_email: '' });
  const [people, setPeople] = React.useState<Person[]>([{ name: '', email: '', role: 'admin' }]);
  const [features, setFeatures] = React.useState({ voice_agent: true, independent_council: true, decision_checks: true, knowledge_graph: true });
  const [notes, setNotes] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<{ id: string; links: IssuedLink[] } | null>(null);

  const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
  const problems: string[][] = [
    [firm.name.trim().length < 2 ? 'Enter the firm name' : ''].filter(Boolean),
    [!(sub.seats >= 1) ? 'At least one seat' : '', sub.billing_email && !emailOk(sub.billing_email) ? 'Check the billing email' : ''].filter(Boolean),
    [
      people.some((p) => !p.name.trim() || !emailOk(p.email)) ? 'Every person needs a name and a valid email' : '',
      !people.some((p) => p.role === 'admin') ? 'Add at least one firm admin' : '',
      people.length > sub.seats ? `${people.length} people but ${sub.seats} seats. Raise the seats or remove someone.` : '',
      new Set(people.map((p) => p.email.trim().toLowerCase())).size !== people.length ? 'The same email is listed twice' : '',
    ].filter(Boolean),
    [], [],
  ];
  const next = () => {
    if (problems[step].length) { setError(problems[step][0]); return; }
    setError(null); setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const create = async () => {
    const all = problems.flat();
    if (all.length) { setError(all[0]); return; }
    setBusy(true); setError(null);
    try {
      const r = await platformApi<{ id: string; links: IssuedLink[] }>('/firms', {
        method: 'POST',
        json: {
          firm, features, notes,
          subscription: { ...sub, seats: Number(sub.seats), price_monthly: Number(sub.price_monthly) || 0, ai_budget_usd: Number(sub.ai_budget_usd) || 0 },
          people: people.map((p) => ({ ...p, email: p.email.trim().toLowerCase(), name: p.name.trim() })),
        },
      });
      setDone(r);
      toast.success(`${firm.name} is set up`);
      window.scrollTo({ top: 0 });
    } catch (e: any) { setError(e?.message || 'Could not create the firm'); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="space-y-6">
        <PageHeader title={`${firm.name} is set up`} meta="Invitations are on their way. One step left: load the firm's knowledge." actions={<Button size="sm" variant="outline" asChild><Link href={`/platform/firms/${done.id}`}>Open the firm</Link></Button>} />
        <LinkList links={done.links} title="1. Invitations" />
        <Panel className="p-5">
          <SectionTitle>2. Load the firm&apos;s playbooks and templates</SectionTitle>
          <p className="mb-4 text-[13px] text-muted-foreground">These go into {firm.name}&apos;s own library, visible only to its people. You can add more later from the firm page.</p>
          <KnowledgeUploader firmId={done.id} />
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Onboard a law firm" meta={`${country.name} site. Only the super admin can create a firm or add people to one.`} />
      <ol className="flex flex-wrap gap-1.5" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button type="button" onClick={() => (i < step ? setStep(i) : undefined)} className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px]', i === step ? 'border-primary/40 bg-accent-soft font-medium' : i < step ? 'text-foreground' : 'text-muted-foreground')} aria-current={i === step ? 'step' : undefined}>
              <span className={cn('grid size-4 place-items-center rounded-full text-[11px]', i < step ? 'bg-ok text-white' : 'bg-muted')}>{i < step ? <Check className="size-2.5" /> : i + 1}</span>{s}
            </button>
          </li>
        ))}
      </ol>

      <Panel className="p-5 sm:p-6">
        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Firm name" className="sm:col-span-2"><Input value={firm.name} onChange={(e) => setFirm({ ...firm, name: e.target.value })} placeholder={india ? 'Iyer & Associates' : 'Hale & Partners LLP'} autoFocus className="h-9" /></Field>
            <Field label="Offices" hint="City names. Press Enter after each." className="sm:col-span-2"><ChipsInput label="Offices" value={firm.offices} onChange={(v) => setFirm({ ...firm, offices: v })} suggestions={india ? ['New Delhi', 'Mumbai', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Pune', 'Gurugram'] : ['New York', 'Washington, DC', 'Chicago', 'San Francisco', 'Los Angeles', 'Boston']} placeholder="Add a city" /></Field>
            <Field label="Practice areas" className="sm:col-span-2"><ChipsInput label="Practice areas" value={firm.practices} onChange={(v) => setFirm({ ...firm, practices: v })} suggestions={country.practices} placeholder="Add a practice area" /></Field>
            <Field label="Jurisdictions and courts" className="sm:col-span-2"><ChipsInput label="Jurisdictions" value={firm.jurisdictions} onChange={(v) => setFirm({ ...firm, jurisdictions: v })} suggestions={country.jurisdictions} placeholder="Add a jurisdiction" /></Field>
            <Field label="Website"><Input value={firm.website} onChange={(e) => setFirm({ ...firm, website: e.target.value })} placeholder="https://" className="h-9" /></Field>
            <div />
            <Field label="Main contact"><Input value={firm.contact_name} onChange={(e) => setFirm({ ...firm, contact_name: e.target.value })} className="h-9" /></Field>
            <Field label="Contact phone"><Input value={firm.contact_phone} onChange={(e) => setFirm({ ...firm, contact_phone: e.target.value })} placeholder={india ? '+91' : '+1'} className="h-9" /></Field>
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Plan"><select value={sub.plan} onChange={(e) => setSub({ ...sub, plan: e.target.value })} className={selectCls}>{['Pilot', 'Standard', 'Enterprise'].map((p) => <option key={p}>{p}</option>)}</select></Field>
            <Field label="Status"><select value={sub.status} onChange={(e) => setSub({ ...sub, status: e.target.value })} className={selectCls}><option value="trial">Trial</option><option value="active">Active (paying)</option></select></Field>
            <Field label="Seats" hint="People plus open invitations. The firm cannot go over this."><Input type="number" min={1} max={500} value={sub.seats} onChange={(e) => setSub({ ...sub, seats: Number(e.target.value) })} className="h-9" /></Field>
            {sub.status === 'trial'
              ? <Field label="Trial ends"><Input type="date" value={sub.trial_ends} onChange={(e) => setSub({ ...sub, trial_ends: e.target.value })} className="h-9" /></Field>
              : <Field label="Renews on"><Input type="date" value={sub.renews_on} onChange={(e) => setSub({ ...sub, renews_on: e.target.value })} className="h-9" /></Field>}
            <Field label="Price per month"><div className="flex gap-2"><select value={sub.currency} onChange={(e) => setSub({ ...sub, currency: e.target.value })} className={cn(selectCls, 'w-24')}><option>INR</option><option>USD</option></select><Input type="number" min={0} value={sub.price_monthly} onChange={(e) => setSub({ ...sub, price_monthly: Number(e.target.value) })} className="h-9" /></div></Field>
            <Field label="Monthly AI budget (USD)" hint="Nyaya Setu pauses model work for this firm once the month's spend reaches it. 0 means no cap."><Input type="number" min={0} value={sub.ai_budget_usd} onChange={(e) => setSub({ ...sub, ai_budget_usd: Number(e.target.value) })} className="h-9" /></Field>
            <Field label="Billing email" className="sm:col-span-2"><Input type="email" value={sub.billing_email} onChange={(e) => setSub({ ...sub, billing_email: e.target.value })} className="h-9" /></Field>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted-foreground">Everyone who will use Nyaya Setu at this firm. Each gets a one-time link to choose a password. At least one firm admin. {people.length} of {sub.seats} seats.</p>
            {people.map((p, i) => (
              <div key={i} className="grid gap-2 rounded-lg border bg-surface-muted/60 p-3 sm:grid-cols-[1.1fr_1.3fr_160px_auto] sm:items-end">
                <Field label="Name"><Input value={p.name} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className="h-9" /></Field>
                <Field label="Email"><Input type="email" value={p.email} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} className="h-9" /></Field>
                <Field label="Role"><select value={p.role} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} className={selectCls}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <Button type="button" size="sm" variant="ghost" onClick={() => setPeople(people.filter((_, j) => j !== i))} disabled={people.length === 1} aria-label="Remove person"><Trash2 /></Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => setPeople([...people, { name: '', email: '', role: 'associate' }])} disabled={people.length >= sub.seats}><Plus />Add person</Button>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted-foreground">Everything is on for the pilot. The firm&apos;s admin can see these under Admin; only you can change them.</p>
            <Toggle checked={features.voice_agent} onChange={(v) => setFeatures({ ...features, voice_agent: v })} title="Nyaya Setu voice" body="Talk to Nyaya Setu and fill forms by voice (Gemini Live on Google Cloud, United States)." />
            <Toggle checked={features.independent_council} onChange={(v) => setFeatures({ ...features, independent_council: v })} title="Independent second opinion" body="A second model family re-reads high-severity issues (needs the OpenRouter key on the server)." />
            <Toggle checked={features.decision_checks} onChange={(v) => setFeatures({ ...features, decision_checks: v })} title="Decision checks" body="Fast typed checks on each finding before it reaches the lawyer." />
            <Toggle checked={features.knowledge_graph} onChange={(v) => setFeatures({ ...features, knowledge_graph: v })} title="Knowledge graph" body={`Map each ${terms().matter} into a graph of people, events, laws and claims; Nyaya Setu uses it for cross-document questions.`} />
            <Field label="Private notes (only you see these)"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Who referred them, what they want to see in the pilot" /></Field>
          </div>
        )}

        {step === 4 && (
          <dl className="grid gap-x-8 gap-y-4 text-[13.5px] sm:grid-cols-2">
            <Row k="Firm" v={firm.name} />
            <Row k="Offices" v={firm.offices.join(', ') || 'Not given'} />
            <Row k="Practice areas" v={firm.practices.join(', ') || 'Not given'} />
            <Row k="Jurisdictions" v={firm.jurisdictions.join(', ') || 'Not given'} />
            <Row k="Plan" v={`${sub.plan}, ${sub.status === 'trial' ? `trial until ${sub.trial_ends || 'open'}` : 'active'}`} />
            <Row k="Price" v={sub.price_monthly ? `${money(sub.price_monthly, sub.currency)} a month` : 'No charge'} />
            <Row k="Seats" v={`${sub.seats} (${people.length} invited now)`} />
            <Row k="AI budget" v={sub.ai_budget_usd ? `${money(sub.ai_budget_usd, 'USD')} a month` : 'No cap'} />
            <Row k="People" v={people.map((p) => `${p.name} (${ROLES.find((r) => r[0] === p.role)?.[1]})`).join(', ')} />
            <Row k="Features" v={[features.voice_agent && 'Nyaya Setu voice', features.independent_council && 'second opinion', features.decision_checks && 'decision checks', features.knowledge_graph && 'knowledge graph'].filter(Boolean).join(', ') || 'None'} />
          </dl>
        )}

        {error && <p role="alert" className="mt-4 text-[13px] text-blocked">{error}</p>}
        <div className="mt-6 flex items-center gap-2 border-t pt-4">
          {step > 0 && <Button variant="ghost" size="sm" onClick={() => { setError(null); setStep(step - 1); }}><ArrowLeft />Back</Button>}
          <div className="ml-auto">
            {step < STEPS.length - 1
              ? <Button size="sm" onClick={next}>Next<ArrowRight /></Button>
              : <Button size="sm" onClick={create} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Create firm and send invitations</Button>}
          </div>
        </div>
      </Panel>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5">{v}</dd></div>;
}
