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
import { CUSTOMER_GCP_APIS, GcpApiReadiness, GcpPermissionReadiness, type GcpApiStatus, type GcpPermissionGroup } from './gcp-api-readiness';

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
  const [request, setRequest] = React.useState<{ id: string; key: string; manual?: boolean; reviewUrl?: string } | null>(null);
  type AwsMode = 'managed' | 'managed_google' | 'customer';
  const [configuredMode, setConfiguredMode] = React.useState<AwsMode>('customer');
  const [awsEnvReady, setAwsEnvReady] = React.useState(false);
  const [approvedMode, setApprovedMode] = React.useState<AwsMode | null>(null);
  const effectiveMode = approvedMode ?? configuredMode;
  const [invitationIssues, setInvitationIssues] = React.useState<string[] | null>(null);
  const [invitationConfigError, setInvitationConfigError] = React.useState(false);
  const [invitationRetry, setInvitationRetry] = React.useState(0);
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
    setInvitationIssues(null);
    setInvitationConfigError(false);
    if (where !== 'type3' || cloud !== 'aws') return;
    const controller = new AbortController();
    void consoleApi<{ brokerRoleArn: string; managed: boolean; aiMode?: AwsMode; invitationIssues: string[] }>('/type3/verify-aws', { signal: controller.signal }).then(r => {
      if (controller.signal.aborted) return;
      setBrokerArn(r.brokerRoleArn || '');
      setConfiguredMode(r.aiMode === 'managed_google' ? 'managed_google' : r.managed === true ? 'managed' : 'customer');
      // A stale or unavailable server cannot claim that sending is ready.
      if (!Array.isArray(r.invitationIssues)) { setInvitationConfigError(true); return; }
      setInvitationIssues(r.invitationIssues);
    }).catch(() => {
      if (!controller.signal.aborted) { setBrokerArn(''); setConfiguredMode('customer'); setInvitationConfigError(true); }
    });
    return () => controller.abort();
  }, [where, cloud, invitationRetry]);
  const changeAws = (key: keyof typeof aws, value: string) => {
    const v = value.trim();
    setRequest(null);
    setNetworks([]);
    setApprovedMode(null);
    setAwsEnvReady(false);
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
  const [cloudAdminEmail, setCloudAdminEmail] = React.useState('');
  const [guideBusy, setGuideBusy] = React.useState<'send' | 'download' | null>(null);
  const [guideStatus, setGuideStatus] = React.useState<{ key: string; message: string; ok: boolean } | null>(null);
  const [gcpResult, setGcpResult] = React.useState<{ key: string; ok: boolean; message: string; statuses?: GcpApiStatus[]; permissions?: GcpPermissionGroup[]; sourceDetail?: string } | null>(null);
  const [envFile, setEnvFile] = React.useState<File | null>(null);
  const envInput = React.useRef<HTMLInputElement>(null);
  const [uploadedFor, setUploadedFor] = React.useState('');
  const [uploadMessage, setUploadMessage] = React.useState('');
  const customerId = cloud === 'aws' ? aws.accountId : projectId;
  const awsDirect = cloud === 'aws' && (!aws.roleArn || aws.roleArn.includes(':role/NyayaSetuDirect-'));
  const customerKey = cloud + ':' + customerId + (cloud === 'gcp' ? ':' + sub : '') + (awsDirect ? ':' + aws.region + ':' + aws.externalId : '');
  const customerDeployment = where === 'type3' && (cloud === 'aws' || ownership === 'customer');
  // An upload to AWS must wait for the customer-authorized role and verification.
  const directUploadReady = !awsDirect || (verification === 'Access verified' && !request &&
    /^[a-f0-9]{24}$/.test(aws.externalId) && aws.roleArn === 'arn:aws:iam::' + aws.accountId + ':role/NyayaSetuDirect-' + aws.externalId);
  const uploadModeReady = cloud !== 'aws' || !!aws.roleArn || (invitationIssues !== null && !invitationConfigError);
  const customerIdValid = cloud === 'aws' ? /^\d{12}$/.test(customerId)
    : /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(customerId) && customerId !== 'main-i59jif';
  const uploadPending = customerDeployment && !!envFile && uploadedFor !== customerKey;
  const clearEnvFile = () => {
    setEnvFile(null);
    setUploadMessage(uploadedFor === customerKey
      ? 'File selection cleared. The saved customer configuration remains in Secret Manager.'
      : 'File selection cleared. You can verify and use an existing configuration.');
    setUploadedFor('');
    if (envInput.current) envInput.current.value = '';
  };
  // Never carry a selected file or its upload status into another customer.
  React.useEffect(() => {
    setEnvFile(null);
    setGcpResult(null);
    setUploadedFor('');
    setUploadMessage('');
    if (envInput.current) envInput.current.value = '';
  }, [customerKey, customerDeployment]);
  const [envPhase, setEnvPhase] = React.useState<'upload' | 'verify' | null>(null);
  const uploadEnv = async () => {
    if (!envFile || !customerIdValid || !customerDeployment || !directUploadReady || !uploadModeReady || locked) return;
    if (cloud === 'gcp' && gcpInputIssue) { setUploadMessage(gcpInputIssue); return; }
    if (envFile.size > 65536 || !envFile.size) { setUploadMessage('Choose a non-empty file up to 64 KB.'); return; }
    const destination = customerKey;
    const recheck = cloud === 'gcp' ? !gcpInputIssue : !!aws.roleArn && !!aws.vpcId && !!aws.subnetId && !request;
    setBusy(true); setEnvPhase('upload'); setUploadMessage('');
    if (cloud === 'gcp') setGcpResult(null);
    let bytes: Uint8Array | undefined;
    try {
      bytes = new Uint8Array(await envFile.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const json = { cloud, id: customerId, ...(cloud === 'gcp' ? { customer } : {}),
        ...(awsDirect ? { approval: aws.externalId } : {}), data: btoa(binary) };
      let result = await consoleApi('/type3/customer-env', { json });
      if (cloud === 'gcp' && result?.confirmVersion) {
        if (!window.confirm(`Add a new version of ${sub}-base-env in ${projectId}? The uploaded file will replace version ${result.confirmVersion} as the latest configuration immediately. Older versions will be retained.`)) {
          setUploadMessage('No change made. Remove the selected file and verify access to keep the current configuration.');
          return;
        }
        result = await consoleApi('/type3/customer-env', { json: { ...json, replaceVersion: result.confirmVersion } });
      }
      if (result?.ok !== true) throw new Error('The worker did not confirm the upload.');
      setUploadedFor(destination);
      setUploadMessage('Environment saved securely.');
      setVerification('');
      setGcpResult(null);
      // Preserve the requirement for fresh verification, but do not leave the
      // operator stuck on a disabled build button after a successful upload.
      if (recheck) {
        setEnvPhase('verify');
        if (cloud === 'gcp') await verifyGcpAccess();
        else await verifyAwsTarget();
      }
    } catch (e: any) { setUploadMessage(e.message || 'Upload failed'); }
    finally { bytes?.fill(0); setEnvPhase(null); setBusy(false); }
  };
  const customer = { projectId, serviceAccountEmail: `ns-deployer@${projectId}.iam.gserviceaccount.com`, region, zone,
    runtimeServiceAccountEmail: runtimeEmail, firmSlug: sub };
  const gcpKey = JSON.stringify(customer);
  const currentGcpResult = gcpResult?.key === gcpKey ? gcpResult : null;
  const gcpReady = currentGcpResult?.ok === true;
  const [machine, setMachine] = React.useState('e2-standard-4');
  const [disk, setDisk] = React.useState(50);
  const [admin, setAdmin] = React.useState({ name: '', email: '' });
  const [seats, setSeats] = React.useState(5);
  const [expires, setExpires] = React.useState(inThreeMonths());
  const [budget, setBudget] = React.useState(10000);
  const [voice, setVoice] = React.useState(true);
  const [voiceTouched, setVoiceTouched] = React.useState(false);
  React.useEffect(() => {
    if (!voiceTouched) setVoice(where === "type3" && cloud === "aws" && awsDirect ? effectiveMode !== "customer" : true);
  }, [voiceTouched, where, cloud, effectiveMode, awsDirect]);
  const [causelists, setCauselists] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => { if (!subTouched) setSub(suggest(name)); }, [name, subTouched]);
  const subError = sub && (!SUB_RE.test(sub) || sub.includes('--')) ? 'Use 3 to 32 lowercase letters, digits or single dashes, starting with a letter' : '';
  const diskError = where === 'type3' && (!Number.isInteger(disk) || disk < 50 || disk > 2000 || disk % 10 !== 0)
    ? 'Choose 50Ã¢â‚¬â€œ2,000 ' + (cloud === 'aws' ? 'GiB' : 'GB') + ' in increments of 10.' : '';

  const approvalKey = JSON.stringify([aws.accountId, aws.region, aws.machineType, disk, name, sub]);
  const invitationReady = invitationIssues?.length === 0 && !invitationConfigError;
  const awsEmailReady = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(approvalEmail.trim()) && approvalEmail.trim().length <= 254;
  const canCreateAws = invitationReady && accountReady && name.trim().length >= 2 && !!sub && !subError && !diskError && !request;
  const canSendAws = canCreateAws && awsEmailReady;
  const sendRequest = async (manual = false) => {
    if (!(manual ? canCreateAws : canSendAws) || busy) return;
    setBusy(true);
    setVerification('');
    try {
      const result = await consoleApi('/type3/aws-approval', { json: {
        accountId: aws.accountId, region: aws.region, machineType: aws.machineType,
        name, sub, disk, ...(manual ? { manual: true } : { email: approvalEmail.trim() }),
      } });
      if (!/^[a-f0-9]{24}$/.test(result.approval) || (manual
          ? result.manual !== true || typeof result.reviewUrl !== 'string' || !/^https:\/\/[a-zA-Z0-9.-]+\/api\/aws\/authorize\?token=[a-f0-9]{64}$/.test(result.reviewUrl)
          : result.sent !== true)) throw new Error(manual ? 'Could not prepare a valid authorization template. Retry the request.' : 'Email delivery was not confirmed. Retry the request.');
      // Keep only the approval ID and method in session storage, not the private review token.
      sessionStorage.setItem('ns:approval:' + approvalKey, (manual ? 'manual:' : '') + result.approval);
      setRequest({ id: result.approval, key: approvalKey, manual, ...(manual ? { reviewUrl: result.reviewUrl } : {}) });
      setNetworks([]);
      setApprovedMode(null); setAwsEnvReady(false);
      setAws(a => ({ ...a, externalId: '', roleArn: '', vpcId: '', subnetId: '' }));
      setVerification(manual ? 'Template ready. Create the stack in the customer AWS account, then verify access.' : 'Authorization email sent. Waiting for AWS approval...');
    } catch (e: any) { setVerification(e.message || (manual ? 'Could not prepare AWS authorization' : 'Could not send email')); }
    finally { setBusy(false); }
  };
  React.useEffect(() => {
    if (where !== 'type3' || cloud !== 'aws') return;
    const saved = sessionStorage.getItem('ns:approval:' + approvalKey) || '';
    const manual = saved.startsWith('manual:');
    const id = manual ? saved.slice(7) : saved;
    setRequest(/^[a-f0-9]{24}$/.test(id) ? { id, key: approvalKey, manual } : null);
    setVerification('');
    setNetworks([]);
    setAws(a => a.roleArn.includes(':role/NyayaSetuDirect-') ?
      { ...a, roleArn: '', externalId: '', vpcId: '', subnetId: '' } : a);
  }, [where, cloud, approvalKey]);
  React.useEffect(() => {
    if (cloud !== 'aws' || where !== 'type3' || !request || request.manual || request.key !== approvalKey) return;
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
        setApprovedMode(result.report.aiMode || null);
        setAwsEnvReady(result.report.aiMode === "customer" || result.report.aiMode === "managed_google" ? result.report.sourceReady === true : result.report.sourceReady !== false);
        setVerification(result.report.ok ? 'Access verified' :
          result.report.checks.filter((c: any) => !c.ok).map((c: any) => c.detail).join(' '));
        setRequest(null);
      } catch (e: any) {
        if (controller.signal.aborted) return;
        if (e.status !== 502) { sessionStorage.removeItem('ns:approval:' + approvalKey); setVerification(e.message); setRequest(null); return; }
        setVerification('Waiting for AWS access. If the stack is complete, check the worker and role trust.');
        timer = setTimeout(check, 20000);
      }
    };
    void check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [request, approvalKey, cloud, where]);

  // Manual approval deliberately requires an explicit verification after the
  // customer creates the stack. The worker still derives the exact role from
  // the server-side approval; downloading a template never proves access.
  const verifyManualApproval = async () => {
    if (!request?.manual || request.key !== approvalKey || busy) return;
    setBusy(true); setVerification('Checking customer AWS access...');
    try {
      const result = await consoleApi('/type3/aws-approval', { json: { check: true, approval: request.id } });
      setNetworks(result.networks);
      setAws(result.target);
      setApprovedMode(result.report.aiMode || null);
      setAwsEnvReady(result.report.aiMode === "customer" || result.report.aiMode === "managed_google" ? result.report.sourceReady === true : result.report.sourceReady !== false);
      setVerification(result.report.ok ? 'Access verified' :
        'Verification failed: ' + (result.report.checks || []).filter((c: any) => !c.ok).map((c: any) => c.detail).join(', '));
      setRequest(null);
    } catch (e: any) {
      if (e.status === 410) { sessionStorage.removeItem('ns:approval:' + approvalKey); setRequest(null); }
      setVerification(e.status === 502 ? 'Waiting for AWS access. Complete the stack and retry Verify AWS access.' : (e.message || 'Could not verify AWS access. Retry after the stack is complete.'));
    } finally { setBusy(false); }
  };

  const customerOwned = where === 'type3' && cloud === 'gcp' && ownership === 'customer';
  const guideDetails = { name, sub, customer, machine_type: machine, boot_disk_gb: disk };
  const guideKey = JSON.stringify({ ...guideDetails, email: cloudAdminEmail.trim(), cloud, ownership });
  const gcpInputIssue = !customerIdValid ? 'Enter a valid customer project ID.'
    : !sub || subError ? 'Enter a valid firm address.'
    : !/^[a-z][a-z0-9-]{4,29}@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(runtimeEmail) ||
      !runtimeEmail.endsWith(`@${projectId}.iam.gserviceaccount.com`) || runtimeEmail === customer.serviceAccountEmail
      ? 'Enter a separate VM service account for this customer project.'
    : !/^[a-z]{2,}(?:-[a-z]+)+[0-9]$/.test(region) || !zone.startsWith(region + '-') || !/^[a-z]$/.test(zone.slice(region.length + 1))
      ? 'Enter a valid GCP region and a zone in that region.' : '';
  const guideReady = customerOwned && name.trim().length >= 2 && !diskError && !gcpInputIssue;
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

  const verifyGcpAccess = async () => {
    const key = gcpKey;
    setBusy(true); setGcpResult(null);
    try {
      const report = await consoleApi('/type3/verify', { json: customer });
      const checks = Array.isArray(report?.checks) ? report.checks : [];
      const statuses: GcpApiStatus[] = Array.isArray(report?.api_status)
        ? report.api_status.filter((s: GcpApiStatus) => typeof s?.api === 'string') : [];
      const permissions: GcpPermissionGroup[] = Array.isArray(report?.permission_status)
        ? report.permission_status.filter((g: GcpPermissionGroup) => typeof g?.id === 'string' &&
          Array.isArray(g.permissions) && g.permissions.every(p => typeof p?.permission === 'string')) : [];
      const required = statuses.filter(s => s.required);
      const groups = ['services', 'accounts', 'secrets', 'compute', 'lookup'];
      const complete = required.length === CUSTOMER_GCP_APIS.length &&
        CUSTOMER_GCP_APIS.every(({ api }) => required.some(s => s.api === api)) &&
        permissions.length === groups.length && groups.every(id =>
          permissions.some(g => g.id === id && g.permissions.length > 0));
      const failures = checks.filter((c: any) => !c?.ok);
      const ok = report?.ok === true && complete && !failures.length &&
        required.every(s => s.status === 'enabled') &&
        permissions.every(g => g.permissions.every(p => p.status === 'granted'));
      const message = ok ? 'Access verified' : failures.map((c: any) => c?.detail).filter(Boolean).join('; ') ||
        (!complete ? 'Incomplete GCP verification. Retry Verify GCP access.' : 'Check the GCP APIs and permissions above, then verify again.');
      setGcpResult({ key, ok, message, statuses, permissions,
        sourceDetail: checks.find((c: any) => c?.id === 'source' && c.ok)?.detail });
    } catch (e: any) {
      setGcpResult({ key, ok: false, message: e.message || 'Verification failed' });
    } finally { setBusy(false); }
  };
  const verifyAwsTarget = async () => {
    setBusy(true); setVerification('');
    try {
      const report = await consoleApi('/type3/verify-aws', { json: aws });
      setApprovedMode(report.aiMode || null);
      setAwsEnvReady(report.aiMode === "customer" || report.aiMode === "managed_google" ? report.sourceReady === true : report.sourceReady !== false);
      setVerification(report.ok ? 'Access verified' : 'Verification failed: ' + (report.checks || []).filter((c: any) => !c.ok).map((c: any) => c.detail).join(', '));
    } catch (e: any) { setVerification(e.message || 'Verification failed'); }
    finally { setBusy(false); }
  };
  const directCustomerMode = awsDirect && effectiveMode !== "managed";
  const environmentUpload = customerDeployment && <div className="space-y-3 rounded-lg border p-3">
    <Field label={directCustomerMode ? "Customer environment file (required)" : "Customer environment file (optional)"} hint={cloud === 'gcp' ? 'Upload a complete firm .env (up to 64 KiB), or leave this blank and select Verify GCP access.' : directCustomerMode ? (effectiveMode === 'managed_google' ? 'Upload your own complete application .env. Voice uses managed Google authentication; you do not need to upload a Google credential or change your text-model provider.' : 'After AWS access verification, upload your approved .env directly to AWS. Your model and integration settings are used unchanged. No operator settings are inherited.') : awsDirect ? 'After AWS authorization and access verification, upload directly to the customerÃ¢â‚¬â„¢s AWS Secrets Manager. Managed Google AI settings are retained. Leave empty for managed defaults.' : 'Upload a customer-specific .env file (up to 64 KB), or use an existing customer secret. Missing values are not inherited from the main console.'}>
      <Input ref={envInput} key={customerKey} disabled={locked || !directUploadReady || !uploadModeReady} type="file" accept=".env,.txt,text/plain" onChange={e => {
        setEnvFile(e.target.files?.[0] || null); setUploadedFor(''); setUploadMessage('');
      }} />
    </Field>
    {cloud === 'gcp' && <p className="text-xs text-muted-foreground">Without an upload, the existing firm secret takes priority. If empty, the worker uses central Gemini model and voice defaults with the customer’s Google identity. Operator credentials are excluded. Uploads save immediately to this firm’s secret.</p>}
    {envFile && <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={locked || !directUploadReady || !uploadModeReady || !customerIdValid || (cloud === 'gcp' && !!gcpInputIssue) || uploadedFor === customerKey} onClick={uploadEnv}>
        {busy && <Loader2 className="animate-spin" />}Upload environment
      </Button>
      <Button type="button" variant="outline" disabled={locked} onClick={clearEnvFile}>Remove file</Button>
    </div>}
    {envPhase && <p role="status">{envPhase === 'upload' ? 'Uploading environment...' : 'Verifying cloud access...'}</p>}
    {uploadMessage && <p className="text-sm" role="status">{uploadMessage}</p>}
  </div>;
  const deploymentBlockReason = envPhase ? 'Wait for the environment check to finish.' : uploadPending ? 'Upload the selected environment file or remove it to use the existing configuration.'
    : where === 'type3' && cloud === 'aws' && verification !== 'Access verified' ? 'Verify AWS access before deploying.'
    : where === 'type3' && cloud === 'aws' && directCustomerMode && !awsEnvReady ? 'Upload your customer environment and verify access before deploying.'
    : customerOwned && !gcpReady ? gcpInputIssue || currentGcpResult?.message || 'Verify GCP access before building the VM.' : '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked || deploymentBlockReason) return;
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
          <Field label="Cloud provider"><select disabled={locked} className={selectCls} value={cloud} onChange={e => { setCloud(e.target.value as 'gcp' | 'aws'); setVerification(''); }}><option value="gcp">GCP</option><option value="aws">AWS</option></select></Field>
          {cloud === 'gcp' && <Field label="Infrastructure ownership"><select disabled={locked} className={selectCls} value={ownership} onChange={e => { setOwnership(e.target.value); setVerification(''); }}><option value="nyayasetu">Nyaya Setu managed GCP</option><option value="customer">Customer-owned GCP</option></select></Field>}
          {cloud === 'aws' && <>
            <fieldset disabled={busy} className="space-y-3">
              <Field label="Customer AWS account ID"><Input required value={aws.accountId} onChange={e => changeAws('accountId', e.target.value)} /></Field>
              <Field label="AWS region"><Input required value={aws.region} onChange={e => changeAws('region', e.target.value)} /></Field>
              <Field label="EC2 instance type">
                <select aria-label="EC2 instance type" className={selectCls} value={aws.machineType} onChange={e => changeAws('machineType', e.target.value)}>
                  {EC2_TYPES.map(type => <option key={type} value={type}>{ec2Label(type)}</option>)}
                </select>
              </Field>
              <Field label="EBS root volume (GiB)" hint={diskError || 'gp3 Ã‚Â· 50Ã¢â‚¬â€œ2,000 GiB'}>
                <Input required type="number" min={50} max={2000} step={10} value={disk} onChange={e => setDisk(Number(e.target.value))} />
              </Field>
              {effectiveMode === "managed" ? <p className="text-sm">Nyaya Setu manages Google AI. Optional customer environment files are uploaded after authorization.</p> : effectiveMode === "managed_google" ? <p className="text-sm">Managed Google authentication for Voice. Upload your own application environment; your text-model provider is not changed.</p> : <p className="text-sm">Use your own application environment and AI provider. Upload the approved .env after AWS authorization. Google credentials are only needed for Google-backed features such as voice.</p>}
              <div className="space-y-3 rounded-lg border p-3">
                <p className="text-sm font-medium">Manual AWS authorization (no email required)</p>
                <p className="text-xs text-muted-foreground">Generate the customer-specific CloudFormation template, review it with the customer, create the stack in their AWS account, and then verify access.</p>
                <Button type="button" disabled={!canCreateAws || busy} onClick={() => sendRequest(true)}>Generate AWS authorization template</Button>
                <Field label="AWS administrator email" hint="Optional alternative: send a secure 24-hour authorization link to the customer AWS administrator, separate from the first firm admin.">
                  <Input type="text" inputMode="email" autoComplete="email" disabled={!!request} value={approvalEmail} onChange={e => setApprovalEmail(e.target.value)} placeholder="cloud-admin@example.com" />
                </Field>
                {invitationConfigError ? <div className="space-y-2">
                  <p className="text-sm" role="alert">Could not check AWS invitation settings. Verify the console is running the latest release.</p>
                  <Button type="button" variant="outline" onClick={() => setInvitationRetry(i => i + 1)}>Retry configuration check</Button>
                </div> : invitationIssues === null ? <p role="status" className="text-sm text-muted-foreground">Checking AWS invitation settings...</p> : invitationIssues.length > 0 ? <p className="text-sm" role="alert">
                  AWS direct authorization is not configured. Ask the console operator to configure {invitationIssues.join(', ')} (see the AWS direct approval guide), then restart the console and worker.
                </p> : <p className="text-xs text-muted-foreground">Manual authorization does not require SMTP. Email authorization uses the console mail service. The customer must approve in AWS before you can deploy.</p>}
                <Button type="button" disabled={!canSendAws || busy} onClick={() => sendRequest(false)}>
                  {busy && <Loader2 className="animate-spin" />}Send AWS authorization request
                </Button>
                {request && <>
                  {request.manual ? <>
                    <p className="text-sm" role="status">Manual authorization created. Create the stack and verify access within 24 hours.</p>
                    {request.reviewUrl ? <div className="flex flex-wrap gap-3 text-sm">
                      <a href={request.reviewUrl + '&download=1'} download="nyayasetu-aws-direct.yaml" referrerPolicy="no-referrer" className="underline">Download prefilled CloudFormation template</a>
                      <a href={request.reviewUrl} target="_blank" rel="noopener noreferrer" className="underline">Open customer review page</a>
                    </div> : <p className="text-xs text-muted-foreground">The template link was not retained after refresh. Use the template already downloaded or stop checking and generate a new authorization.</p>}
                    <p className="text-xs text-muted-foreground">Stack name: NyayaSetu-{request.id}. Keep the template parameters unchanged, acknowledge named IAM resources and wait for CREATE_COMPLETE. Keep the authorization link private.</p>
                  </> : <p className="text-sm" role="status">Authorization email sent. Waiting for customer approval.</p>}
                  <Button type="button" variant="outline" onClick={() => {
                    sessionStorage.removeItem('ns:approval:' + approvalKey);
                    setRequest(null); setVerification(request.manual ? 'Stopped checking. Any created AWS authorization stack must be removed by the customer if unused.' : 'Stopped checking. The email remains valid until expiry.');
                  }}>Stop checking</Button>
                </>}
              </div>
              <details className="space-y-2">
                <summary>Existing legacy broker stack (not direct authorization)</summary>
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
            {environmentUpload}
            <Button type="button" disabled={locked || (uploadPending && !awsDirect) || (request?.manual ? request.key !== approvalKey : !!request || !aws.accountId || !aws.roleArn || !aws.vpcId || !aws.subnetId)} onClick={request?.manual ? verifyManualApproval : verifyAwsTarget}>Verify AWS access</Button>
            <p className="text-sm" role="status">{verification}</p>
          </>}
          {cloud === 'gcp' && ownership === 'customer' && <>
            <Field label="Customer project ID"><Input required disabled={locked} value={projectId} onChange={e => { setProjectId(e.target.value.trim()); setVerification(''); }} /></Field>
            <Field label="Deployment service account"><Input readOnly value={customer.serviceAccountEmail} /></Field>
            <Field label="Client-managed VM service account" hint="Enter a separate service account created by the client in this project.">
              <Input required disabled={locked} type="email" value={runtimeEmail} onChange={e => { setRuntimeEmail(e.target.value.trim()); setGcpResult(null); }} placeholder="ns-runtime@PROJECT_ID.iam.gserviceaccount.com" />
            </Field>
            <p className="text-xs text-muted-foreground">
              The client must enable all listed APIs, pre-create the secret <code>{sub || 'FIRM_ADDRESS'}-base-env</code>, grant the VM account Secret Accessor on it and Vertex AI User on the project, and grant ns-deployer Service Account User on the VM account. Terraform will leave these IAM policies unchanged.
            </p>
            <Field label="Region"><Input required disabled={locked} value={region} onChange={e => { setRegion(e.target.value); setVerification(''); }} /></Field>
            <Field label="Zone"><Input required disabled={locked} value={zone} onChange={e => { setZone(e.target.value); setVerification(''); }} /></Field>
          </>}
        </div>}
        {where === 'type3' && cloud === 'gcp' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Machine size" hint="4 vCPU is the test size; 8 suits a busy firm.">
              <select disabled={locked} className={selectCls} value={machine} onChange={(e) => setMachine(e.target.value)} aria-label="Machine size">
                <option value="e2-standard-4">e2-standard-4 Ã‚Â· 4 vCPU, 16 GB</option>
                <option value="e2-standard-8">e2-standard-8 Ã‚Â· 8 vCPU, 32 GB</option>
                <option value="e2-highmem-4">e2-highmem-4 Ã‚Â· 4 vCPU, 32 GB</option>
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
            <GcpApiReadiness projectId={projectId} statuses={currentGcpResult?.statuses} />
            <GcpPermissionReadiness groups={currentGcpResult?.permissions} />
            {environmentUpload}
            <Button type="button" disabled={locked || uploadPending || !!gcpInputIssue} onClick={verifyGcpAccess}>Verify GCP access</Button>
            <p className="text-sm" role="status">{currentGcpResult?.message}</p>
            {currentGcpResult?.sourceDetail && <p className="text-xs text-muted-foreground">{currentGcpResult.sourceDetail}</p>}
        </>}
        {where === 'type3' && cloud === 'aws' && <Field label="Disk (GB)"><Input disabled={locked} type="number" min={50} max={2000} step={10} value={disk} onChange={e => setDisk(Number(e.target.value))} /></Field>}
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
          <Field label="AI budget a month (Ã¢â€šÂ¹)" hint="0 for no cap"><Input type="number" min={0} step={500} value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></Field>
        </div>
        <Toggle checked={voice} onChange={value => { setVoiceTouched(true); setVoice(value); }} title="Voice" body={where === "type3" && cloud === "aws" && awsDirect && effectiveMode === "managed_google" ? "Google authentication is provided automatically by Nyaya Setu." : where === "type3" && cloud === "aws" && awsDirect && effectiveMode === "customer" ? "Requires customer-owned Google credentials in the uploaded environment." : "Talk to Nyaya Setu in English, Telugu or Hindi."} />
        <Toggle checked={causelists} onChange={setCauselists} title="Cause lists" body="Telangana and Andhra Pradesh High Court lists each evening and at 7:00, with the 6:30 morning summary." />
        {where === 'type3' && <p className="text-xs text-muted-foreground">The license is applied when the VM finishes its first boot.</p>}
      </Panel>
      {deploymentBlockReason && <p className="text-sm text-muted-foreground" role="status">{deploymentBlockReason}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.push('/console')}>Cancel</Button>
        <Button type="submit" disabled={locked || !!subError || !!diskError || !sub || !!deploymentBlockReason}>{busy && <Loader2 className="animate-spin" />}{where === 'type3' ? (cloud === 'aws' ? 'Deploy firm' : 'Build its VM') : 'Start the instance'}</Button>
      </div>
    </form>
  );
}
