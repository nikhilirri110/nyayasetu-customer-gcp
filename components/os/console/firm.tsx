'use client';
// Nyaya Setu console: one firm. Its license, people, usage, version and
// backups, plus the history of everything the console did to it. A Type 3 firm
// runs on its own VM, so the page shows the deployment job instead.
import { deploymentSpecs } from '@/lib/os/ec2';
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, Pill, SectionTitle, Stat } from '@/components/os/ui';
import { DataTable, ErrorNote, StatGrid } from '@/components/os/admin/shared';
import { Field, Toggle, selectCls } from '@/components/os/platform/fields';
import { ago } from '@/components/os/platform/api';
import { consoleApi, DOMAIN_ROOT, inr, isType3, NeedsCode, type License, type NsFirm, type Type3Job } from './api';
import { spendInr, STATUS } from './firms';

interface Detail {
  firm: NsFirm;
  job?: Type3Job | null;
  events: { id: string; kind: string; summary: string; created: string; by: string; detail?: any }[];
  people: { people?: any[]; invites?: any[]; error?: string } | null;
}

const PHASES: Record<string, string> = {
  queued: 'Queued for the worker',
  init: 'Checking the request',
  plan: 'Planning the VM',
  apply: 'Applying',
  secret_upload: 'Copying the firm secret',
  vm_starting: 'Starting the VM and building the app',
  readiness: 'Waiting for the app to answer',
  destroy: 'Removing the VM',
  complete: 'Done',
};

const RECOVERY: Record<string, string> = {
  network_policy_denied: 'Check compute.networks.updatePolicy on the default VPC for the deployment identity.',
  instance_labels_denied: 'Check compute.instances.setLabels on the target VM. Review role bindings before retrying.',
  customer_source_missing: 'Create the customer configuration in the operator project and enable the latest secret version.',
  customer_source_invalid: 'Check that the latest customer secret version is enabled and nonempty.',
  customer_source_denied: 'Grant the central worker access to this customer configuration only.',
  customer_source_unavailable: 'Check access to Secret Manager in the operator project.',
  firewall_reconciliation_required: 'A firewall name conflicts with this deployment. Compare the firm state and rule ownership before retrying.',
  vm_reconciliation_required: 'A VM with this name is outside the expected state. Review its identity before retrying.',
  vm_owned_elsewhere: 'This VM belongs to a different firm record. Check the selected project and subdomain.',
  aws_provider_checksum: 'AWS provider checksum mismatch. Verify the Linux provider lock file and rebuild the worker before retrying.',
  aws_init_failed: 'Terraform initialization failed. Check backend access, provider downloads and the worker configuration.',
  aws_state_read_failed: 'Terraform could not read AWS deployment state. Check worker access to the state bucket. Preserve the existing state.',
  aws_state_invalid: 'Terraform returned unreadable AWS state. Stop and review the state with the operator.',
  aws_ai_failed: 'EC2 started but the Gemini check failed. Review the AI diagnostic in /var/log/nyayasetu-startup.log before retrying.',
  aws_startup_failed: 'EC2 startup failed. Check /var/log/nyayasetu-startup.log on the instance before retrying.',
  state_identity_mismatch: 'The Terraform state does not match this firm. Stop and review cloud account, location and state prefix.',
  resource_lookup_failed: 'The deployment account could not inspect the target VM or firewall rules. Check its read permissions.',
  terraform_permission_denied: 'Check the effective permissions and IAM conditions in the selected project.',
  resource_conflict: 'A resource name is already in use. Verify ownership and state before retrying.',
};
const BUILD_STEPS = ['image_app', 'image_engine', 'image_voice', 'image_pocketbase', 'image_provisioner'];
const AFTER_BUILD = ['provision', 'containers', 'admin', 'ai_check', 'voice_check', 'finished'];
const STAGES: Record<string, string> = {
  source_check: 'Checking customer configuration access',
  resource_check: 'Checking existing VM and firewall ownership',
  docker: 'Installing Docker', checkout: 'Downloading the release', proxy: 'Starting Traefik',
  build: 'Preparing Docker images', image_app: 'Building image 1 of 5 — Application',
  image_engine: 'Building image 2 of 5 — Engine', image_voice: 'Building image 3 of 5 — Voice',
  image_pocketbase: 'Building image 4 of 5 — PocketBase', image_provisioner: 'Building image 5 of 5 — Provisioner',
  provision: 'Starting firm containers', containers: 'Containers started, checking database and app health', admin: 'App running, setting up the administrator and license',
  ai_check: 'Testing Gemini on the new VM', voice_check: 'Checking voice credentials', finished: 'Checking public application and voice endpoints',
  failed: 'Startup reported an error. Check the firm VM startup log.',
  verify_cleanup: 'Checking for remaining cloud resources', purge_state: 'Removing Terraform state versions',
};

export function ConsoleFirm({ sub }: { sub: string }) {
  const [d, setD] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState('');
  const removing = React.useRef(false);
  const load = React.useCallback(async () => {
    try {
      const next = await consoleApi<Detail>(`/firms/${sub}`);
      removing.current = next.job?.kind === 'type3_destroy';
      setD(next);
      setError('');
    }
    catch (e: any) {
      if (removing.current && e?.status === 404) {
        window.location.replace('/console');
        return;
      }
      if (!(e instanceof NeedsCode)) setError(e?.message || 'Could not load'); }
  }, [sub]);
  React.useEffect(() => { void load(); }, [load]);
  const t3 = !!d && isType3(d.firm);
  // Dedicated firms follow durable worker jobs. Shared firms use provisioner events.
  const inFlight = ['queued', 'leased', 'running'].includes(d?.job?.status || '');
  const working = t3
    ? inFlight || d?.firm.deployment_status === 'destroying' || d?.firm.status === 'provisioning'
    : d?.firm.status === 'provisioning' || !!d?.events[0]?.kind.endsWith('.started');
  const locked = !!busy || working;
  React.useEffect(() => {
    if (!working) return;
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, [working, load]);

  const act = async (action: string, json: unknown = {}, done = '') => {
    setBusy(action);
    try { await consoleApi(`/firms/${sub}/${action}`, { json }); if (action === 'destroy') removing.current = true; if (done) toast.success(done); await load(); }
    catch (e: any) { toast.error(e?.message || 'That did not work'); }
    finally { setBusy(''); }
  };

  if (error) return <ErrorNote message={error} />;
  if (!d) return <div className="grid place-items-center py-20"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  const f = d.firm;
  const spec = deploymentSpecs(f);
  const u = f.usage || {};
  const invite = d.events.find((e) => e.kind === 'provision.firm')?.detail?.invite_link;
  const job = d.job || null;
  const code = job?.last_error || f.last_error || '';
  const deleting = job?.kind === 'type3_destroy';
  const failed = !inFlight && (job?.status === 'failed' || f.status === 'failed');
  const stage = job?.stage && job.status === 'running' && Object.hasOwn(STAGES, job.stage)
    ? STAGES[job.stage] : undefined;
  // A cached Docker build can finish between polls. The next sequential
  // stage confirms all preceding builds completed.
  const buildStep = spec.aws && stage && job?.stage
    ? (AFTER_BUILD.includes(job.stage) ? BUILD_STEPS.length : BUILD_STEPS.indexOf(job.stage)) : -1;
  const address = t3 && f.firm_url ? f.firm_url.replace(/^https?:\/\//, '') : `${f.sub}.${DOMAIN_ROOT}`;

  return (
    <div className="space-y-6">
      <Link href="/console" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />Firms</Link>
      <PageHeader
        title={f.name}
        meta={<span className="inline-flex flex-wrap items-center gap-2">
          <Pill tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Pill>
          {t3 && <span className="text-xs text-muted-foreground">own VM</span>}
          {t3 && !f.firm_url
            ? <span className="text-muted-foreground">{address}</span>
            : <a href={t3 ? f.firm_url : `https://${address}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">{address}<ExternalLink className="size-3" /></a>}
        </span>}
        actions={<Button size="sm" variant="ghost" onClick={load} aria-label="Refresh"><RefreshCw /></Button>}
      />
      {f.status === 'provisioning' && !t3 && <Panel className="flex items-center gap-3 p-4 text-[13.5px]"><Loader2 className="size-4 animate-spin" />Starting the instance: containers, then the firm and its admin. This takes a few minutes; you can leave this page.</Panel>}
      {t3 && (inFlight || failed || f.status === 'provisioning') && (
        <Panel className="space-y-2 p-4 text-[13.5px]">
          <div className="flex items-center gap-3">
            {failed ? <span className="font-medium">{deleting ? 'Removal failed' : 'Deployment failed'}</span> : <><Loader2 className="size-4 animate-spin" /><span className="font-medium" role="status">{stage || (job ? PHASES[job.phase] || job.phase : 'Waiting for the worker')}</span></>}
          </div>
          {buildStep > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground" aria-label="Completed Docker images">
              {BUILD_STEPS.slice(0, buildStep).map((key) => (
                <li key={key}>{STAGES[key].replace('Building image', 'Built image')}</li>
              ))}
            </ul>
          )}
          {job && (
            <p className="text-muted-foreground">
              {spec.aws && 'AWS EC2 · '}{spec.machine}, {spec.disk} in {spec.location} · attempt {job.attempt || 1} of {job.max_attempts} · {job.status}
              {job.updated && <span> · updated {ago(job.updated)}</span>}
            </p>
          )}
          {!failed && !deleting && <p className="text-muted-foreground">The first boot builds five Docker images, so 20 to 45 minutes is normal. You can leave this page.</p>}
          {code && <ErrorNote message={Object.hasOwn(RECOVERY, code) ? RECOVERY[code] + ' (' + code + ')' : code} />}
          {failed && !deleting && <div><Button size="sm" onClick={() => act('retry', {}, 'Another attempt is queued')} disabled={!!busy}>{busy === 'retry' && <Loader2 className="animate-spin" />}Try again</Button></div>}
        </Panel>
      )}
      {f.status === 'failed' && !t3 && (
        <Panel className="space-y-3 p-4">
          <ErrorNote message={f.last_error || 'Provisioning failed'} />
          <Button size="sm" onClick={() => act('retry', {}, 'Trying again')} disabled={!!busy}>{busy === 'retry' && <Loader2 className="animate-spin" />}Clean up and try again</Button>
        </Panel>
      )}
      {invite && f.status === 'active' && (
        <Panel className="space-y-1 p-4 text-[13px]">
          <div className="font-medium">Invitation for {f.admin_name}</div>
          <p className="text-muted-foreground">Emailed to {f.admin_email}. If it did not arrive, send this link (one use, 7 days):</p>
          <code className="block select-all break-all rounded bg-muted px-2 py-1 text-[12px]">{invite}</code>
        </Panel>
      )}

      {t3 ? (
        <Panel className="space-y-3 p-5">
          <SectionTitle>Deployment</SectionTitle>
          <DataTable>
            <tbody>
              <tr><td className="text-muted-foreground">{spec.aws ? 'AWS EC2' : 'Machine'}</td><td>{spec.machine} · {spec.disk}</td></tr>
              <tr><td className="text-muted-foreground">{spec.aws ? 'AWS region' : 'Zone'}</td><td>{spec.location}</td></tr>
              {spec.aws && <tr><td className="text-muted-foreground">VPC / subnet</td><td>{f.aws_vpc_id || '-'} / {f.aws_subnet_id || '-'}</td></tr>}
              <tr><td className="text-muted-foreground">Instance</td><td>{f.instance_name || 'not yet'}</td></tr>
              <tr><td className="text-muted-foreground">Address</td><td>{f.external_ip || 'not yet'}</td></tr>
              <tr><td className="text-muted-foreground">State</td><td><code className="text-xs">{f.terraform_state_prefix || '·'}</code></td></tr>
              <tr><td className="text-muted-foreground">License</td><td>{f.license?.seats ?? '·'} seats{f.license?.expires_on ? `, until ${new Date(`${f.license.expires_on}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ', no end date'}</td></tr>
              <tr><td className="text-muted-foreground">Admin</td><td>{f.admin_name} · {f.admin_email}</td></tr>
            </tbody>
          </DataTable>
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="ghost"
              disabled={locked}
              onClick={() => {
                const confirm = window.prompt(`Permanently remove ${f.name} from ${spec.aws ? 'AWS account ' + (f.aws_account_id || 'unknown') + ' in ' + spec.location : f.gcp_project_id}? This deletes the VM, disk, firm secret, network rules, state and console history. Type ${f.sub} to confirm.`);
                if (confirm === f.sub) void act('destroy', { firmId: f.id, confirm }, 'Removal queued');
              }}
            >
              {busy === 'destroy' && <Loader2 className="animate-spin" />}{deleting && failed ? 'Retry removal' : 'Remove firm'}
            </Button>
          </div>
        </Panel>
      ) : (
        <>
          <StatGrid>
            <Stat label="AI this month" value={inr(spendInr(f))} hint={f.license?.budget_inr ? `of ${inr(f.license.budget_inr)}` : 'no cap'} tone={u.hold === 'budget' ? 'judgment' : undefined} />
            <Stat label="People" value={`${u.active_people ?? 0} of ${f.license?.seats ?? '?'}`} hint={u.invited ? `${u.invited} invited` : undefined} />
            <Stat label="Cases" value={u.cases ?? '·'} hint={u.documents != null ? `${u.documents} documents` : undefined} />
            <Stat label="Voice and transcription" value={`${Math.round((u.voice_minutes || 0) + (u.transcribe_minutes || 0))} min`} hint={f.usage_at ? `updated ${ago(f.usage_at)}` : undefined} />
          </StatGrid>
          {u.hold && <ErrorNote message={u.hold_message} />}
          {f.status !== 'provisioning' && f.status !== 'failed' && <LicenseForm firm={f} busy={busy === 'license'} onSave={(l) => act('license', l, 'License saved')} />}
          <Panel className="space-y-3 p-5">
            <SectionTitle>Version and backups</SectionTitle>
            <div className="grid gap-3 text-[13.5px] sm:grid-cols-2">
              <div>Running <code className="text-xs">{f.version || '·'}</code>{f.previous_version && <span className="text-muted-foreground"> (was <code className="text-xs">{f.previous_version}</code>)</span>}</div>
              <div className="text-muted-foreground">Last backup: {f.last_backup ? ago(f.last_backup.split(' ')[0]) : 'not yet'} · nightly at 1:30</div>
            </div>
            <Toggle checked={f.auto_upgrade} onChange={(on) => act('auto-upgrade', { on }, on ? 'Auto-upgrade on' : 'Auto-upgrade off')} title="Auto-upgrade" body="Move to each new version at 2:00 India time, with a backup first." />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={locked || f.status !== 'active'} onClick={() => act('upgrade', {}, 'Upgrade started: backup first')}>Upgrade to newest</Button>
              <Button size="sm" variant="outline" disabled={locked || !f.previous_version} onClick={() => { if (window.confirm(`Roll ${f.name} back to ${f.previous_version}? Data returns to the backup taken before the upgrade.`)) void act('rollback', {}, 'Rollback started'); }}>Roll back</Button>
              <Button size="sm" variant="outline" disabled={locked || f.status !== 'active'} onClick={() => act('backup', {}, 'Backup started')}>Back up now</Button>
              {f.status === 'active' && <Button size="sm" variant="ghost" disabled={locked} onClick={() => { if (window.confirm(`Suspend ${f.name}? Its site stops until you resume it. Data is kept.`)) void act('suspend', {}, 'Suspending'); }}>Suspend</Button>}
              {f.status === 'suspended' && <Button size="sm" disabled={locked} onClick={() => act('resume', {}, 'Resuming')}>Resume</Button>}
            </div>
          </Panel>
          {d.people && <People firm={f} data={d.people} busy={busy} act={act} />}
        </>
      )}

      <Panel className="p-5">
        <SectionTitle>History</SectionTitle>
        <ol className="mt-2 space-y-2 text-[13px]">
          {d.events.map((e) => (
            <li key={e.id} className="flex gap-3"><span className="w-28 shrink-0 text-muted-foreground">{ago(e.created)}</span><span>{e.summary}{e.by && <span className="text-muted-foreground"> · {e.by}</span>}</span></li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

function LicenseForm({ firm, busy, onSave }: { firm: NsFirm; busy: boolean; onSave: (l: License) => void }) {
  const [l, setL] = React.useState<License>(firm.license || { seats: 5, expires_on: '', budget_inr: 0, inr_per_usd: 84, features: { voice: true, causelists: true } });
  return (
    <Panel className="space-y-4 p-5">
      <SectionTitle>License</SectionTitle>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Seats"><Input type="number" min={1} max={500} value={l.seats} onChange={(e) => setL({ ...l, seats: Number(e.target.value) })} /></Field>
        <Field label="Valid until" hint="Empty for no end date"><Input type="date" value={l.expires_on} onChange={(e) => setL({ ...l, expires_on: e.target.value })} /></Field>
        <Field label="AI budget a month (₹)" hint="0 for no cap"><Input type="number" min={0} step={500} value={l.budget_inr} onChange={(e) => setL({ ...l, budget_inr: Number(e.target.value) })} /></Field>
      </div>
      <Toggle checked={l.features.voice} onChange={(v) => setL({ ...l, features: { ...l.features, voice: v } })} title="Voice" body="Talk to Nyaya Setu in English, Telugu or Hindi." />
      <Toggle checked={l.features.causelists} onChange={(v) => setL({ ...l, features: { ...l.features, causelists: v } })} title="Cause lists" body="Telangana and Andhra Pradesh High Court lists and the 6:30 morning summary." />
      <div className="flex justify-end"><Button size="sm" disabled={busy} onClick={() => onSave(l)}>{busy && <Loader2 className="animate-spin" />}Save license</Button></div>
    </Panel>
  );
}

const ROLES = [['admin', 'Admin'], ['partner', 'Partner'], ['associate', 'Associate'], ['paralegal', 'Paralegal']] as const;

function People({ firm, data, busy, act }: { firm: NsFirm; data: NonNullable<Detail['people']>; busy: string; act: (a: string, j?: unknown, done?: string) => Promise<void> }) {
  const [p, setP] = React.useState({ name: '', email: '', role: 'associate' });
  if (data.error) return <ErrorNote message={`People: ${data.error}`} />;
  const people = data.people || [];
  return (
    <Panel className="space-y-4 p-5">
      <SectionTitle>People</SectionTitle>
      {!!people.length && (
        <DataTable>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
          <tbody>
            {people.map((x) => (
              <tr key={x.id}>
                <td className="font-medium">{x.name}</td><td className="text-muted-foreground">{x.email}</td><td className="capitalize">{x.role}</td>
                <td className="text-right">
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act('person-state', { id: x.id, disabled: !x.disabled }, x.disabled ? 'Reactivated' : 'Deactivated')}>{x.disabled ? 'Reactivate' : 'Deactivate'}</Button>
                </td>
              </tr>
            ))}
            {(data.invites || []).map((x) => <tr key={x.id}><td>{x.name}</td><td className="text-muted-foreground">{x.email}</td><td className="capitalize">{x.role}</td><td className="text-right text-xs text-muted-foreground">invited</td></tr>)}
          </tbody>
        </DataTable>
      )}
      {people.some((x) => x.disabled) && <p className="text-xs text-muted-foreground">Deactivated people cannot sign in and get no email. Reactivate someone, then they set a password with Forgot password on the sign-in page.</p>}
      <form className="grid gap-3 sm:grid-cols-[1fr_1fr_9rem_auto]" onSubmit={(e) => { e.preventDefault(); void act('person', p, `Invited ${p.name}`).then(() => setP({ name: '', email: '', role: 'associate' })); }}>
        <Input required placeholder="Name" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} aria-label="Name" />
        <Input required type="email" placeholder="Email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} aria-label="Email" />
        <select className={selectCls} value={p.role} onChange={(e) => setP({ ...p, role: e.target.value })} aria-label="Role">{ROLES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
        <Button type="submit" size="sm" className="h-9" disabled={!!busy || firm.status !== 'active'}>{busy === 'person' && <Loader2 className="animate-spin" />}Invite</Button>
      </form>
    </Panel>
  );
}
