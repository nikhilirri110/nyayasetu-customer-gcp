'use client';
// Nyaya Setu console: onboard a firm. One form: who the firm is, where it runs,
// who its first admin is, and its license. Submitting starts its instance, on
// the shared server or on a VM of its own.
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, SectionTitle } from '@/components/os/ui';
import { ErrorNote } from '@/components/os/admin/shared';
import { Field, Toggle, selectCls } from '@/components/os/platform/fields';
import { consoleApi, DOMAIN_ROOT } from './api';

const SUB_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const suggest = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 24);
const inThreeMonths = () => { const d = new Date(); d.setMonth(d.getMonth() + 3); return d.toISOString().slice(0, 10); };

const PLACES = [
  { value: 'shared', title: 'Shared server', body: 'Ready in a few minutes. Runs beside the other firms on the India server.' },
  { value: 'type3', title: 'Its own VM', body: 'A dedicated GCP VM with its own database, secret and disk. Takes 20 to 45 minutes.' },
] as const;

export function ConsoleOnboard() {
  const router = useRouter();
  const [name, setName] = React.useState('');
  const [sub, setSub] = React.useState('');
  const [subTouched, setSubTouched] = React.useState(false);
  const [where, setWhere] = React.useState<'shared' | 'type3'>('shared');
  const [ownership, setOwnership] = React.useState('nyayasetu');
  const [projectId, setProjectId] = React.useState('');
  const [region, setRegion] = React.useState('asia-south1');
  const [zone, setZone] = React.useState('asia-south1-a');
  const [verification, setVerification] = React.useState('');
  const [cloudAdminEmail, setCloudAdminEmail] = React.useState('');
  const [guideBusy, setGuideBusy] = React.useState<'send' | 'download' | null>(null);
  const [guideStatus, setGuideStatus] = React.useState<{ key: string; message: string; ok: boolean } | null>(null);
  const customer = { projectId, serviceAccountEmail: `ns-deployer@${projectId}.iam.gserviceaccount.com`, region, zone };
  const [machine, setMachine] = React.useState('e2-standard-4');
  const [disk, setDisk] = React.useState(50);
  const [admin, setAdmin] = React.useState({ name: '', email: '' });
  const [seats, setSeats] = React.useState(5);
  const [expires, setExpires] = React.useState(inThreeMonths());
  const [budget, setBudget] = React.useState(10000);
  const [voice, setVoice] = React.useState(true);
  const [causelists, setCauselists] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => { if (!subTouched) setSub(suggest(name)); }, [name, subTouched]);
  const subError = sub && (!SUB_RE.test(sub) || sub.includes('--')) ? 'Use 3 to 32 lowercase letters, digits or single dashes, starting with a letter' : '';
  const diskError = where === 'type3' && (!Number.isInteger(disk) || disk < 50) ? 'A VM needs at least 50 GB' : '';

  const customerOwned = where === 'type3' && ownership === 'customer';
  const guideDetails = { name, sub, customer, machine_type: machine, boot_disk_gb: disk };
  const guideKey = JSON.stringify({ ...guideDetails, email: cloudAdminEmail.trim() });
  const guideReady = customerOwned && name.trim().length >= 2 && !!sub && !subError && !diskError &&
    Number.isInteger(disk) && disk <= 2000 && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) &&
    /^[a-z]{2,}(?:-[a-z]+)+[0-9]$/.test(region) && zone.startsWith(region + '-') && /^[a-z]$/.test(zone.slice(region.length + 1));
  const emailReady = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cloudAdminEmail.trim());
  const locked = busy || !!guideBusy;

  const requestGuide = async (action: 'send' | 'download') => {
    if (locked || !guideReady || (action === 'send' && !emailReady)) return;
    setGuideBusy(action); setGuideStatus(null);
    try {
      const json = { ...guideDetails, action, ...(action === 'send' ? { email: cloudAdminEmail.trim() } : {}) };
      const result = await consoleApi('/type3/gcp-onboarding', { json });
      if (action === 'send') {
        if (result.sent !== true) throw new Error('Email delivery was not confirmed. Download the guide or retry.');
        setGuideStatus({ key: guideKey, ok: true, message: 'Setup guide sent. Ask the customer to complete setup, then verify GCP access.' });
      } else {
        const bytes = Uint8Array.from(atob(result.content), c => c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
        const link = document.createElement('a');
        link.href = url; link.download = result.filename;
        document.body.appendChild(link);
        link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setGuideStatus({ key: guideKey, ok: true, message: 'Setup guide downloaded.' });
      }
    } catch (err: any) {
      setGuideStatus({ key: guideKey, ok: false, message: err?.message || 'Could not prepare the setup guide' });
    } finally { setGuideBusy(null); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked || (customerOwned && verification !== 'Access verified')) return;
    setBusy(true); setError('');
    try {
      await consoleApi('/firms', {
        json: {
          name, sub, admin, deployment: where,
          ...(where === 'type3' ? { machine_type: machine, boot_disk_gb: disk } : {}),
          ...(where === 'type3' && ownership === 'customer' ? { customer } : {}),
          license: { seats, expires_on: expires, budget_inr: budget, inr_per_usd: 84, features: { voice, causelists } },
        },
      });
      toast.success(where === 'type3' ? `${name} is queued. Its VM takes 20 to 45 minutes.` : `${name} is starting. This takes a few minutes.`);
      router.push(`/console/firms/${sub}`);
    } catch (err: any) { setError(err?.message || 'Could not onboard the firm'); setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Onboard a firm" meta="The firm gets its own private instance: its own database, files and address." />
      {error && <ErrorNote message={error} />}
      <Panel className="space-y-4 p-5">
        <SectionTitle>Firm</SectionTitle>
        <Field label="Firm name"><Input required disabled={locked} minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Medha's Law" autoFocus /></Field>
        <Field label="Address" hint={subError || (where === 'type3' ? 'Names the firm and its VM. The VM reports its own address when it is up.' : `https://${sub || 'firm'}.${DOMAIN_ROOT}`)}>
          <div className="flex items-center rounded-lg border bg-card focus-within:ring-2 focus-within:ring-ring/30">
            <input required disabled={locked} value={sub} onChange={(e) => { setSubTouched(true); setSub(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')); }} aria-label="Subdomain" className="h-9 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" />
            <span className="shrink-0 pr-3 text-sm text-muted-foreground">{where === 'type3' ? 'own VM' : `.${DOMAIN_ROOT}`}</span>
          </div>
        </Field>
      </Panel>
      <Panel className="space-y-4 p-5">
        <SectionTitle>Where it runs</SectionTitle>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Where it runs">
          {PLACES.map((p) => (
            <button
              key={p.value}
              type="button"
              disabled={locked}
              role="radio"
              aria-checked={where === p.value}
              onClick={() => setWhere(p.value)}
              className={`rounded-lg border p-3 text-left transition ${where === p.value ? 'border-foreground/40 bg-muted/40' : 'hover:bg-muted/30'}`}
            >
              <span className="flex items-center gap-2 text-sm font-medium">{where === p.value ? <Check className="size-4" /> : <span className="size-4" />}{p.title}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{p.body}</span>
            </button>
          ))}
        </div>
        {where === 'type3' && <div className="space-y-3">
          <Field label="Infrastructure ownership"><select disabled={locked} className={selectCls} value={ownership} onChange={e => { setOwnership(e.target.value); setVerification(''); }}><option value="nyayasetu">Nyaya Setu managed GCP</option><option value="customer">Customer-owned GCP</option></select></Field>
          {ownership === 'customer' && <>
            <Field label="Customer project ID"><Input required disabled={locked} value={projectId} onChange={e => { setProjectId(e.target.value.trim()); setVerification(''); }} /></Field>
            <Field label="Deployment service account"><Input readOnly value={customer.serviceAccountEmail} /></Field>
            <Field label="Region"><Input required disabled={locked} value={region} onChange={e => { setRegion(e.target.value); setVerification(''); }} /></Field>
            <Field label="Zone"><Input required disabled={locked} value={zone} onChange={e => { setZone(e.target.value); setVerification(''); }} /></Field>
          </>}
        </div>}
        {where === 'type3' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Machine size" hint="4 vCPU is the test size; 8 suits a busy firm.">
              <select disabled={locked} className={selectCls} value={machine} onChange={(e) => setMachine(e.target.value)} aria-label="Machine size">
                <option value="e2-standard-4">e2-standard-4 · 4 vCPU, 16 GB</option>
                <option value="e2-standard-8">e2-standard-8 · 8 vCPU, 32 GB</option>
                <option value="e2-highmem-4">e2-highmem-4 · 4 vCPU, 32 GB</option>
              </select>
            </Field>
            <Field label="Disk (GB)" hint={diskError || '50 GB is the minimum; Docker images take about 20 GB.'}>
              <Input disabled={locked} type="number" min={50} max={2000} step={10} value={disk} onChange={(e) => setDisk(Number(e.target.value))} />
            </Field>
          </div>
        )}
        {customerOwned && <>
            <div className="space-y-3 rounded-lg border p-3">
              <Field label="GCP administrator email" hint="Send the setup document to the person authorized to review and grant access to the customer project. This is separate from the first firm admin.">
                <Input disabled={locked} type="text" inputMode="email" autoComplete="email" value={cloudAdminEmail} onChange={e => setCloudAdminEmail(e.target.value)} placeholder="cloud-admin@example.com" />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={locked || !guideReady || !emailReady} onClick={() => void requestGuide('send')}>
                  {guideBusy === 'send' && <Loader2 className="animate-spin" />}Email setup document
                </Button>
                <Button type="button" variant="outline" disabled={locked || !guideReady} onClick={() => void requestGuide('download')}>
                  {guideBusy === 'download' && <Loader2 className="animate-spin" />}Download setup document
                </Button>
              </div>
              {guideStatus?.key === guideKey && <p className="text-sm" role={guideStatus.ok ? 'status' : 'alert'}>{guideStatus.message}</p>}
            </div>
            <Button type="button" disabled={locked || !projectId} onClick={async () => { setBusy(true); setVerification(''); try { const report = await consoleApi('/type3/verify', { json: customer }); setVerification(report.ok ? 'Access verified' : 'Verification failed: ' + (report.checks || []).filter((c: any) => !c.ok).map((c: any) => c.detail).join('; ')); } catch (e: any) { setVerification(e.message || 'Verification failed'); } finally { setBusy(false); } }}>Verify GCP access</Button>
            <p className="text-sm" role="status">{verification}</p>
        </>}
      </Panel>
      <Panel className="space-y-4 p-5">
        <SectionTitle>First admin</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input required value={admin.name} onChange={(e) => setAdmin({ ...admin, name: e.target.value })} /></Field>
          <Field label="Email" hint="Gets the invitation to set a password."><Input required type="email" value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} /></Field>
        </div>
      </Panel>
      <Panel className="space-y-4 p-5">
        <SectionTitle>License</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Seats"><Input required type="number" min={1} max={500} value={seats} onChange={(e) => setSeats(Number(e.target.value))} /></Field>
          <Field label="Valid until"><Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></Field>
          <Field label="AI budget a month (₹)" hint="0 for no cap"><Input type="number" min={0} step={500} value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></Field>
        </div>
        <Toggle checked={voice} onChange={setVoice} title="Voice" body="Talk to Nyaya Setu in English, Telugu or Hindi." />
        <Toggle checked={causelists} onChange={setCauselists} title="Cause lists" body="Telangana and Andhra Pradesh High Court lists each evening and at 7:00, with the 6:30 morning summary." />
        {where === 'type3' && <p className="text-xs text-muted-foreground">The license is applied when the VM finishes its first boot.</p>}
      </Panel>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.push('/console')}>Cancel</Button>
        <Button type="submit" disabled={locked || !!subError || !!diskError || !sub || (where === 'type3' && ownership === 'customer' && verification !== 'Access verified')}>{busy && <Loader2 className="animate-spin" />}{where === 'type3' ? 'Build its VM' : 'Start the instance'}</Button>
      </div>
    </form>
  );
}
