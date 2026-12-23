'use client';
// Nyaya Setu console: onboard a firm. One form: who the firm is, where it runs,
// who its first admin is, and its license. Submitting starts its instance, on
// the shared server or on a VM of its own.
import { EC2_TYPES, ec2Label } from '@/lib/os/ec2';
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
import { GcpApiReadiness, GcpPermissionReadiness, type GcpApiStatus, type GcpPermissionGroup } from './gcp-api-readiness';

const SUB_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const suggest = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 24);
const inThreeMonths = () => { const d = new Date(); d.setMonth(d.getMonth() + 3); return d.toISOString().slice(0, 10); };

const PLACES = [
  { value: 'shared', title: 'Shared server', body: 'Ready in a few minutes. Runs beside the other firms on the India server.' },
  { value: 'type3', title: 'Its own VM', body: 'A dedicated GCP or AWS VM with its own database, secret and disk. Takes 20 to 45 minutes.' },
] as const;

export function ConsoleOnboard() {
  const router = useRouter();
  const [name, setName] = React.useState('');
  const [sub, setSub] = React.useState('');
  const [subTouched, setSubTouched] = React.useState(false);
  const [where, setWhere] = React.useState<'shared' | 'type3'>('shared');
  const [ownership, setOwnership] = React.useState('nyayasetu');
  const [cloud, setCloud] = React.useState<'gcp' | 'aws'>('gcp');
  const [aws, setAws] = React.useState({ accountId: '', roleArn: '', externalId: '', region: 'us-east-2', vpcId: '', subnetId: '', machineType: 'm7i-flex.large' });
  const [brokerArn, setBrokerArn] = React.useState('');
  const [approvalEmail, setApprovalEmail] = React.useState('');
  const [request, setRequest] = React.useState<{ id: string; key: string } | null>(null);
  const [managed, setManaged] = React.useState(false);
  type Network = { vpcId: string; subnetId: string; zone: string };
  const [networks, setNetworks] = React.useState<Network[]>([]);
  const accountReady = /^\d{12}$/.test(aws.accountId) && /^[a-z]{2}-[a-z]+-\d$/.test(aws.region);
  const discover = async () => {
    setBusy(true);
    setVerification('Checking access and finding public subnets...');
    const { accountId, region, machineType, roleArn, externalId } = aws;
    try {
      const report = await consoleApi<{ networks: Network[] }>('/type3/verify-aws', {
        json: { discover: true, connection: { accountId, region, machineType, roleArn, externalId } },
      });
      setNetworks(report.networks);
      const first = report.networks[0];
      if (!first) { setVerification('No public subnet with free addresses supports this instance type. Check the region or size.'); return; }
      setAws(a => ({ ...a, vpcId: first.vpcId, subnetId: first.subnetId }));
      setVerification('Review the selected network, then verify access.');
    } catch {
      setVerification('Could not connect. Check stack completion, role ARN, external ID and broker access.');
    } finally { setBusy(false); }
  };
  React.useEffect(() => {
    if (where === 'type3' && cloud === 'aws') {
      void consoleApi<{ brokerRoleArn: string; managed: boolean }>('/type3/verify-aws').then(r => {
        setBrokerArn(r.brokerRoleArn);
        setManaged(r.managed);
      }).catch(() => setBrokerArn(''));
    }
  }, [where, cloud]);
  const changeAws = (key: keyof typeof aws, value: string) => {
    const v = value.trim();
    setRequest(null);
    setNetworks([]);
    if (key === 'accountId') {
      let externalId = '';
      if (/^\d{12}$/.test(v)) {
        const storage = 'ns:aws:external:' + v;
        externalId = localStorage.getItem(storage) || crypto.randomUUID();
        localStorage.setItem(storage, externalId);
      }
      setAws(a => ({ ...a, accountId: v, roleArn: '',
        externalId, vpcId: '', subnetId: '' }));
    } else {
      if (key === 'externalId' && accountReady) localStorage.setItem('ns:aws:external:' + aws.accountId, v);
      setAws(a => ({ ...a, [key]: v, ...(key === 'vpcId' || key === 'subnetId' ? {} : { vpcId: '', subnetId: '' }) }));
    }
    setVerification('');
  };
  const [projectId, setProjectId] = React.useState('');
  const [runtimeEmail, setRuntimeEmail] = React.useState('');
  const [region, setRegion] = React.useState('asia-south1');
  const [zone, setZone] = React.useState('asia-south1-a');
  const [verification, setVerification] = React.useState('');
  const [gcpResult, setGcpResult] = React.useState<{ key: string; ok: boolean; message: string; statuses?: GcpApiStatus[]; permissions?: GcpPermissionGroup[] } | null>(null);
  const [envFile, setEnvFile] = React.useState<File | null>(null);
  const [uploadedFor, setUploadedFor] = React.useState('');
  const [uploadMessage, setUploadMessage] = React.useState('');
  const customerId = cloud === 'aws' ? aws.accountId : projectId;
  const customerKey = cloud + ':' + customerId;
  const customerDeployment = where === 'type3' && (cloud === 'aws' ? !managed : ownership === 'customer');
  const uploadEnv = async () => {
    if (!envFile) return;
    if (envFile.size > 65536 || !envFile.size) { setUploadMessage('Choose a file up to 64 KB.'); return; }
    const destination = customerKey;
    setBusy(true); setUploadMessage('');
    try {
      const bytes = new Uint8Array(await envFile.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      await consoleApi('/type3/customer-env', { json: { cloud, id: customerId, data: btoa(binary) } });
      bytes.fill(0);
      setUploadedFor(destination);
      setUploadMessage('Environment saved securely.');
      setVerification('');
      setGcpResult(null);
    } catch (e: any) { setUploadMessage(e.message || 'Upload failed'); }
    finally { setBusy(false); }
  };
  const customer = { projectId, serviceAccountEmail: `ns-deployer@${projectId}.iam.gserviceaccount.com`, region, zone,
    runtimeServiceAccountEmail: runtimeEmail, firmSlug: sub };
  const gcpKey = JSON.stringify(customer);
  const currentGcpResult = gcpResult?.key === gcpKey ? gcpResult : null;
  const gcpReady = !!currentGcpResult?.ok && !!currentGcpResult.statuses &&
    currentGcpResult.statuses.filter(s => s.required).length === 7 &&
    currentGcpResult.statuses.filter(s => s.required).every(s => s.status === 'enabled') &&
    !!currentGcpResult.permissions && currentGcpResult.permissions.length === 5 &&
    currentGcpResult.permissions.every(g => g.permissions.length > 0 && g.permissions.every(p => p.status === 'granted'));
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
  const diskError = where === 'type3' && (!Number.isInteger(disk) || disk < 50 || disk > 2000 || disk % 10 !== 0)
    ? 'Choose 50–2,000 ' + (cloud === 'aws' ? 'GiB' : 'GB') + ' in increments of 10.' : '';

  const approvalKey = JSON.stringify([aws.accountId, aws.region, aws.machineType, disk, name, sub]);
  const sendRequest = async () => {
    setBusy(true);
    setVerification('');
    try {
      const result = await consoleApi('/type3/aws-approval', { json: {
        accountId: aws.accountId, region: aws.region, machineType: aws.machineType,
        name, sub, disk, email: approvalEmail.trim(),
      } });
      sessionStorage.setItem('ns:approval:' + approvalKey, result.approval);
      setRequest({ id: result.approval, key: approvalKey });
      setNetworks([]);
      setAws(a => ({ ...a, externalId: '', roleArn: '', vpcId: '', subnetId: '' }));
      setVerification('Email sent. Waiting for AWS approval...');
    } catch (e: any) { setVerification(e.message || 'Could not send email'); }
    finally { setBusy(false); }
  };
  React.useEffect(() => {
    if (!managed || where !== 'type3' || cloud !== 'aws') return;
    const id = sessionStorage.getItem('ns:approval:' + approvalKey);
    setRequest(id ? { id, key: approvalKey } : null);
    setVerification('');
    setNetworks([]);
    setAws(a => a.roleArn.includes(':role/NyayaSetuDirect-') ?
      { ...a, roleArn: '', externalId: '', vpcId: '', subnetId: '' } : a);
  }, [managed, where, cloud, approvalKey]);
  React.useEffect(() => {
    if (cloud !== 'aws' || where !== 'type3' || !request || request.key !== approvalKey) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const result = await consoleApi('/type3/aws-approval', {
          json: { check: true, approval: request.id }, signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setNetworks(result.networks);
        setAws(result.target);
        setVerification(result.report.ok ? 'Access verified' :
          result.report.checks.filter((c: any) => !c.ok).map((c: any) => c.detail).join(' '));
        setRequest(null);
      } catch (e: any) {
        if (controller.signal.aborted) return;
        if (e.status !== 502) { setVerification(e.message); setRequest(null); return; }
        setVerification('Waiting for AWS access. If the stack is complete, check the worker and role trust.');
        timer = setTimeout(check, 20000);
      }
    };
    void check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [request, approvalKey, cloud, where]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await consoleApi('/firms', {
        json: {
          name, sub, admin, deployment: where,
          ...(where === 'type3' ? { boot_disk_gb: disk, ...(cloud === 'gcp' ? { machine_type: machine } : {}) } : {}),
          ...(where === 'type3' ? { cloud } : {}),
          ...(where === 'type3' && cloud === 'gcp' && ownership === 'customer' ? { customer } : {}),
          ...(where === 'type3' && cloud === 'aws' ? { aws } : {}),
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
        <Field label="Firm name"><Input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Medha's Law" autoFocus /></Field>
        <Field label="Address" hint={subError || (where === 'type3' ? 'Names the firm and its VM. The VM reports its own address when it is up.' : `https://${sub || 'firm'}.${DOMAIN_ROOT}`)}>
          <div className="flex items-center rounded-lg border bg-card focus-within:ring-2 focus-within:ring-ring/30">
            <input required value={sub} onChange={(e) => { setSubTouched(true); setSub(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')); }} aria-label="Subdomain" className="h-9 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" />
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
          <Field label="Cloud provider"><select className={selectCls} value={cloud} onChange={e => { setCloud(e.target.value as 'gcp' | 'aws'); setVerification(''); }}><option value="gcp">GCP</option><option value="aws">AWS</option></select></Field>
          {cloud === 'gcp' && <Field label="Infrastructure ownership"><select className={selectCls} value={ownership} onChange={e => { setOwnership(e.target.value); setVerification(''); }}><option value="nyayasetu">Nyaya Setu managed GCP</option><option value="customer">Customer-owned GCP</option></select></Field>}
          {cloud === 'aws' && <>
            <fieldset disabled={busy} className="space-y-3">
              <Field label="Customer AWS account ID"><Input required value={aws.accountId} onChange={e => changeAws('accountId', e.target.value)} /></Field>
              <Field label="AWS region"><Input required value={aws.region} onChange={e => changeAws('region', e.target.value)} /></Field>
              <Field label="EC2 instance type">
                <select aria-label="EC2 instance type" className={selectCls} value={aws.machineType} onChange={e => changeAws('machineType', e.target.value)}>
                  {EC2_TYPES.map(type => <option key={type} value={type}>{ec2Label(type)}</option>)}
                </select>
              </Field>
              <Field label="EBS root volume (GiB)" hint={diskError || 'gp3 · 50–2,000 GiB'}>
                <Input required type="number" min={50} max={2000} step={10} value={disk} onChange={e => setDisk(Number(e.target.value))} />
              </Field>
              {managed && <p className="text-sm">Nyaya Setu manages Google AI. No customer Google keys or environment upload required.</p>}
              {managed && <div className="space-y-3 rounded-lg border p-3">
                <Field label="AWS administrator email" hint="The administrator reviews the permissions in AWS. The link expires in 24 hours.">
                  <Input value={approvalEmail} onChange={e => setApprovalEmail(e.target.value)} placeholder="cloud-admin@example.com" />
                </Field>
                <Button type="button" disabled={!accountReady || !approvalEmail || !name || !sub || !!subError || !!diskError || !!request}
                  onClick={sendRequest}>Send AWS authorization request</Button>
                {request && <Button type="button" variant="outline" onClick={() => {
                  sessionStorage.removeItem('ns:approval:' + approvalKey);
                  setRequest(null); setVerification('Stopped checking. The email remains valid until expiry.');
                }}>Stop checking</Button>}
              </div>}
              <details open={!managed} className="space-y-2">
                <summary>Existing broker stack or manual setup</summary>
                <a href="/nyayasetu-aws-customer.yaml" className="underline" download>Download customer CloudFormation template</a>
                <Field label="Nyaya Setu broker role ARN"><Input readOnly value={brokerArn || 'Broker not configured'} /></Field>
                <Field label="Deployment role ARN"><Input value={aws.roleArn} onChange={e => changeAws('roleArn', e.target.value)} /></Field>
                <Field label="External ID"><Input value={aws.externalId} onChange={e => changeAws('externalId', e.target.value)} /></Field>
              </details>
              <Button type="button" disabled={!!request || !accountReady || !aws.externalId || !aws.roleArn} onClick={discover}>Find available networks</Button>
              {networks.length > 0 && <Field label="Public subnet"><select className={selectCls} value={aws.subnetId} onChange={e => {
                const network = networks.find(n => n.subnetId === e.target.value);
                if (network) { setAws(a => ({ ...a, vpcId: network.vpcId, subnetId: network.subnetId })); setVerification(''); }
              }}>{networks.map(n => <option key={n.subnetId} value={n.subnetId}>{n.zone} / {n.vpcId} / {n.subnetId}</option>)}</select></Field>}
              <details><summary>Enter network manually</summary>
                <Field label="VPC ID"><Input value={aws.vpcId} onChange={e => changeAws('vpcId', e.target.value)} /></Field>
                <Field label="Public subnet ID"><Input value={aws.subnetId} onChange={e => changeAws('subnetId', e.target.value)} /></Field>
              </details>
            </fieldset>
            <Button type="button" disabled={busy || !!request || !aws.accountId || !aws.roleArn || !aws.vpcId || !aws.subnetId} onClick={async () => {
              setBusy(true); setVerification('');
              try { const report = await consoleApi('/type3/verify-aws', { json: aws }); setVerification(report.ok ? 'Access verified' : 'Verification failed: ' + (report.checks || []).filter((c: any) => !c.ok).map((c: any) => c.detail).join(', ')); }
              catch (e: any) { setVerification(e.message || 'Verification failed'); } finally { setBusy(false); }
            }}>Verify AWS access</Button>
            <p className="text-sm" role="status">{verification}</p>
          </>}
          {cloud === 'gcp' && ownership === 'customer' && <>
            <Field label="Customer project ID"><Input required value={projectId} onChange={e => { setProjectId(e.target.value.trim()); setVerification(''); }} /></Field>
            <Field label="Deployment service account"><Input readOnly value={customer.serviceAccountEmail} /></Field>
            <Field label="Client-managed VM service account" hint="Enter a separate service account created by the client in this project.">
              <Input required type="email" value={runtimeEmail} onChange={e => { setRuntimeEmail(e.target.value.trim()); setGcpResult(null); }} placeholder="ns-runtime@PROJECT_ID.iam.gserviceaccount.com" />
            </Field>
            <p className="text-xs text-muted-foreground">
              The client must enable all listed APIs, pre-create the secret <code>{sub || 'FIRM_ADDRESS'}-base-env</code>, grant the VM account Secret Accessor on it and Vertex AI User on the project, and grant ns-deployer Service Account User on the VM account. Terraform will leave these IAM policies unchanged.
            </p>
            <Field label="Region"><Input required value={region} onChange={e => { setRegion(e.target.value); setVerification(''); }} /></Field>
            <Field label="Zone"><Input required value={zone} onChange={e => { setZone(e.target.value); setVerification(''); }} /></Field>
            <GcpApiReadiness projectId={projectId} statuses={currentGcpResult?.statuses} />
            <GcpPermissionReadiness groups={currentGcpResult?.permissions} />
            <Button type="button" disabled={busy || !projectId || !runtimeEmail || !sub || !SUB_RE.test(sub) || sub.includes('--')} onClick={async () => {
              const key = gcpKey;
              setBusy(true); setGcpResult(null);
              try {
                const report = await consoleApi('/type3/verify', { json: customer });
                const message = report.ok ? 'Access verified' : 'Verification failed: ' + (report.checks || []).filter((c: any) => !c.ok).map((c: any) => c.detail).join('; ');
                setGcpResult({ key, ok: report.ok === true, message, statuses: report.api_status, permissions: report.permission_status });
              } catch (e: any) {
                setGcpResult({ key, ok: false, message: e.message || 'Verification failed' });
              } finally { setBusy(false); }
            }}>Verify GCP access</Button>
            <p className="text-sm" role="status">{currentGcpResult?.message}</p>
          </>}
        </div>}
        {where === 'type3' && cloud === 'gcp' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Machine size" hint="4 vCPU is the test size; 8 suits a busy firm.">
              <select className={selectCls} value={machine} onChange={(e) => setMachine(e.target.value)} aria-label="Machine size">
                <option value="e2-standard-4">e2-standard-4 · 4 vCPU, 16 GB</option>
                <option value="e2-standard-8">e2-standard-8 · 8 vCPU, 32 GB</option>
                <option value="e2-highmem-4">e2-highmem-4 · 4 vCPU, 32 GB</option>
              </select>
            </Field>
            <Field label="Disk (GB)" hint={diskError || '50 GB is the minimum; Docker images take about 20 GB.'}>
              <Input type="number" min={50} max={2000} step={10} value={disk} onChange={(e) => setDisk(Number(e.target.value))} />
            </Field>
          </div>
        )}
        {customerDeployment && <div className="space-y-3 rounded-lg border p-3">
          <Field label="Customer environment file (optional)" hint="Upload a .env file up to 64 KB before verifying access. Leave empty to use the preconfigured customer secret.">
            <Input type="file" accept=".env,.txt,text/plain" onChange={e => {
              setEnvFile(e.target.files?.[0] || null); setUploadedFor(''); setUploadMessage('');
            }} />
          </Field>
          {envFile && <Button type="button" disabled={busy || !customerId || uploadedFor === customerKey} onClick={uploadEnv}>
            {busy && <Loader2 className="animate-spin" />}Upload environment
          </Button>}
          {uploadMessage && <p className="text-sm" role="status">{uploadMessage}</p>}
        </div>}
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
        <Button type="submit" disabled={busy || !!subError || !!diskError || !sub || (customerDeployment && !!envFile && uploadedFor !== customerKey) || (where === 'type3' && (cloud === 'aws' ? verification !== 'Access verified' : ownership === 'customer' && !gcpReady))}>{busy && <Loader2 className="animate-spin" />}{where === 'type3' ? (cloud === 'aws' ? 'Deploy firm' : 'Build its VM') : 'Start the instance'}</Button>
      </div>
    </form>
  );
}
