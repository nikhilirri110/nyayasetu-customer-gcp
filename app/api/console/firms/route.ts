// GET  /api/console/firms: every firm instance, plus server headroom.
// POST /api/console/firms: onboard a firm: record it, then provision in the background.
// A firm runs either on the shared server (shared, the default) or on its own
// GCP or AWS VM (type3). Type 3 only records the firm and queues a job; the Terraform
// worker owns everything after that.
import { deploymentSpecs } from '@/lib/os/ec2';
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { checkSub, jobJson, nsEvent, runJob, takenSubs, withServer, type ServerStatus } from '@/lib/os/console';
import { LicenseSchema } from '@/lib/os/license';
import { provisionFirm } from '@/lib/os/console-flow';
import { GcpMachineTypeSchema, TYPE3_PROJECT_ID, TYPE3_REGION, TYPE3_ZONE } from '@/lib/os/type3-deployment';
import { CustomerTarget, verifyCustomer } from '@/lib/os/type3-customer';
import { matchesDeployment, approvalMode, type AwsAiMode } from '@/lib/os/aws-approval';
import { AwsTarget, verifyAws } from '@/lib/os/type3-aws';
import { queueType3Job } from '@/lib/os/type3-jobs';
import { requireConsoleAdmin } from '../_auth';

const Body = z.object({
  name: z.string().trim().min(2).max(200),
  sub: z.string().trim().toLowerCase(),
  admin: z.object({ name: z.string().trim().min(1).max(300), email: z.string().trim().toLowerCase().email().max(300) }),
  license: LicenseSchema,
  deployment: z.enum(['shared', 'type3']).default('shared'),
  customer: CustomerTarget.optional(),
  cloud: z.enum(['gcp', 'aws']).default('gcp'),
  aws: AwsTarget.optional(),
  machine_type: GcpMachineTypeSchema.optional(),
  boot_disk_gb: z.number().int().min(50).max(2000).optional(),
});

export const GET = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const pb = await adminPb();
  const firms = await pb.collection('ns_firms').getFullList<any>({ sort: 'name', filter: 'status != "destroyed"' });
  let server: ServerStatus | null = null;
  try { server = jobJson(await runJob('status', ['--json'], 60_000)); } catch { /* provisioner busy or down */ }
  return Response.json({ firms: withServer(firms.map(({ console_key: _console_key, ...f }) => f), server), server });
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireConsoleAdmin(req);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the form');
  const b = parsed.data;
  const pb = await adminPb();

  if (b.customer && b.deployment !== 'type3') throw new HttpError(400, 'Customer cloud requires Type 3');
  if (b.customer?.runtimeServiceAccountEmail && b.customer.firmSlug !== b.sub) throw new HttpError(400, 'Runtime secret must match the firm address');
  if (b.cloud === 'aws' && (b.deployment !== 'type3' || !b.aws || b.customer)) throw new HttpError(400, 'AWS requires a customer-owned Type 3 target');
  if (b.cloud !== 'aws' && b.aws) throw new HttpError(400, 'AWS target requires AWS cloud');
  if (b.deployment === 'type3') {
    // The provisioner on the shared server knows nothing about Type 3, so the
    // only thing to check here is the console's own records.
    const taken = takenSubs(await pb.collection('ns_firms').getFullList<any>({ fields: 'sub', filter: 'status != "destroyed"' }), null);
    const why = checkSub(b.sub, taken);
    if (why) throw new HttpError(400, why);
    const machine_type = b.machine_type || 'e2-standard-4';
    const boot_disk_gb = b.boot_disk_gb || 50;
    let awsEnvUploaded = false;
    let awsAiMode: AwsAiMode | undefined;
    if (b.cloud === 'aws' && b.aws) {
      if (b.aws.roleArn.includes(':role/NyayaSetuDirect-')) {
        if (!/^[a-f0-9]{24}$/.test(b.aws.externalId)) throw new HttpError(400, 'Invalid approval');
        const approval = await pb.collection('ns_aws_approvals').getFirstListItem('approval = "' + b.aws.externalId + '"');
        if (!matchesDeployment({ connected: approval.connected, details: approval.details, approval: approval.approval }, b.aws, b.sub, b.name, boot_disk_gb))
          throw new HttpError(409, 'Deployment details differ from the AWS authorization request.');
        awsEnvUploaded = approval.env_uploaded === true;
        awsAiMode = approvalMode(approval.ai_mode);
      }
      const report = await verifyAws(b.aws, false, awsAiMode);
      if (report.ok !== true) throw new HttpError(400, 'Customer AWS access verification failed');
      if ((awsAiMode === 'customer' || awsAiMode === 'managed_google') && report.sourceReady !== true) throw new HttpError(409, 'Upload the customer environment file and verify it before deploying.');
    } else if (b.customer) {
      const report = await verifyCustomer(b.customer);
      if (report.ok !== true) throw new HttpError(400, 'Customer GCP access verification failed');
    }
    const record = {
      sub: b.sub,
      name: b.name,
      server: b.cloud === 'aws' ? 'aws-type3' : 'gcp-type3',
      status: 'provisioning',
      auto_upgrade: false,
      license: b.license,
      admin_name: b.admin.name,
      admin_email: b.admin.email,
      deployment_type: 'type3',
      cloud_provider: b.cloud,
      ...(b.cloud === 'aws' && b.aws ? {
        ...(b.aws.roleArn.includes(':role/NyayaSetuDirect-') ? { id: b.aws.externalId.slice(0, 15) } : {}),
        deployment_ownership: 'customer', customer_access_status: 'verified',
        customer_access_checked_at: new Date().toISOString(),
        aws_env_uploaded: awsEnvUploaded,
        ...(awsAiMode ? { aws_ai_mode: awsAiMode } : {}),
        aws_account_id: b.aws.accountId, aws_role_arn: b.aws.roleArn,
        aws_external_id: b.aws.externalId, aws_region: b.aws.region,
        aws_vpc_id: b.aws.vpcId, aws_subnet_id: b.aws.subnetId, aws_machine_type: b.aws.machineType,
      } : {}),
      ...(b.customer ? { deployment_ownership: 'customer', customer_service_account_email: b.customer.serviceAccountEmail, customer_runtime_service_account_email: b.customer.runtimeServiceAccountEmail || '', customer_access_status: 'verified', customer_access_checked_at: new Date().toISOString() } : {}),
      ...(b.cloud === 'gcp' ? {
        gcp_project_id: b.customer?.projectId || TYPE3_PROJECT_ID,
        gcp_region: b.customer?.region || TYPE3_REGION,
        gcp_zone: b.customer?.zone || TYPE3_ZONE,
        gcp_machine_type: machine_type,
      } : {}),
      boot_disk_gb,
      deployment_status: 'pending',
    };
    const rec = await pb.collection('ns_firms').create(record);
    await nsEvent(rec.id, 'onboarded', `${user.email} onboarded ${b.name} on its own VM`, {}, user.email);
    try {
      const job = await queueType3Job(rec.id, b.sub, 'type3_apply', user.email);
      await pb.collection('ns_firms').update(rec.id, { terraform_job_id: job.id });
      const spec = deploymentSpecs(record);
      await nsEvent(rec.id, 'type3.queued', `Provisioning queued: ${spec.machine}, ${spec.disk} in ${spec.location}`, {}, user.email);
    } catch (e: any) {
      await pb.collection('ns_firms').update(rec.id, {
        status: 'failed',
        deployment_status: 'failed',
        last_error: 'The provisioning job could not be queued',
      }).catch(() => {});
      throw new HttpError(502, 'The firm was saved but its job could not be queued. Open the firm and try again.');
    }
    return Response.json({ id: rec.id, sub: b.sub, deployment: 'type3' }, { status: 202 });
  }

  let server: ServerStatus | null = null;
  try { server = jobJson(await runJob('status', ['--json'], 60_000)); } catch { throw new HttpError(503, 'The provisioner is busy; try again in a minute'); }
  const taken = takenSubs(await pb.collection('ns_firms').getFullList<any>({ fields: 'sub', filter: 'status != "destroyed"' }), server);
  const why = checkSub(b.sub, taken);
  if (why) throw new HttpError(400, why);
  const rec = await pb.collection('ns_firms').create({ sub: b.sub, name: b.name, server: 'india-1', status: 'provisioning', auto_upgrade: false, license: b.license, admin_name: b.admin.name, admin_email: b.admin.email });
  await nsEvent(rec.id, 'onboarded', `${user.email} onboarded ${b.name}`, {}, user.email);
  void provisionFirm(rec.id, user.email);
  return Response.json({ id: rec.id, sub: b.sub }, { status: 202 });
});
