// (server-only) Type 3: the job records the Terraform worker polls. The console
// only ever queues them; the worker owns leases, Terraform and status updates.
import { adminPb } from './server';
import { type3TerraformStatePrefix } from './type3-deployment';

export interface Type3Job {
  id: string;
  kind: 'type3_apply' | 'type3_destroy' | 'type3_status';
  status: 'queued' | 'leased' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  phase: string;
  stage?: string;
  attempt: number;
  max_attempts: number;
  last_error: string;
  updated: string;
}

/** Queue one job for a Type 3 firm and pin its state prefix, both from its id. */
export async function queueType3Job(
  firmId: string,
  sub: string,
  kind: Type3Job['kind'],
  by: string,
): Promise<{ id: string }> {
  const pb = await adminPb();
  const terraform_state_prefix = type3TerraformStatePrefix(firmId);
  const firm = await pb.collection('ns_firms').getOne(firmId);
  await pb.collection('ns_firms').update(firmId, { terraform_state_prefix });
  const job = await pb.collection('ns_jobs').create({
    deployment_ownership: firm.deployment_ownership || 'nyayasetu',
    firm: firmId,
    kind,
    status: 'queued',
    phase: 'queued',
    firm_id: firmId,
    firm_slug: sub,
    terraform_state_prefix,
    attempt: 0,
    max_attempts: 3,
    by,
  });
  return { id: String(job.id) };
}

/** The latest job for a firm, in the shape the console page shows. */
export async function latestType3Job(firmId: string): Promise<Type3Job | null> {
  const pb = await adminPb();
  const page = await pb
    .collection('ns_jobs')
    .getList<any>(1, 1, { filter: pb.filter('firm = {:firm}', { firm: firmId }), sort: '-created,-updated' });
  const job = page?.items?.[0];
  if (!job) return null;
  return {
    id: String(job.id),
    kind: job.kind,
    status: job.status,
    phase: job.phase,
    stage: typeof job.detail?.stage === 'string' ? job.detail.stage : undefined,
    attempt: Number(job.attempt || 0),
    max_attempts: Number(job.max_attempts || 3),
    last_error: String(job.last_error || ''),
    updated: String(job.updated || ''),
  };
}
