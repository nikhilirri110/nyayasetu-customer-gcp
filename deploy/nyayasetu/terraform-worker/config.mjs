export const TYPE3_PROJECT_ID = 'main-i59jif';
export const TYPE3_REGION = 'asia-south1';
export const TYPE3_ZONE = 'asia-south1-a';

const POCKETBASE_ID = /^[a-z0-9]{15}$/;
const SUBDOMAIN = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const MACHINE_TYPE = /^e2-(?:standard|highmem|highcpu)-([2-9]|[1-9][0-9])$/;
const OPERATIONS = new Set(['apply', 'destroy', 'status']);
const KIND_TO_OPERATION = {
  type3_apply: 'apply',
  type3_destroy: 'destroy',
  type3_status: 'status',
};

export function isPocketBaseId(value) {
  return typeof value === 'string' && POCKETBASE_ID.test(value);
}

export function type3StatePrefix(firmId) {
  if (!isPocketBaseId(firmId)) throw new Error('invalid_firm_id');
  return `nyayasetu/type3/${firmId}`;
}

export function isType3Operation(value) {
  return typeof value === 'string' && OPERATIONS.has(value);
}

export function operationForJobKind(kind) {
  return KIND_TO_OPERATION[kind] ?? null;
}

export function firmOwnership(firm) {
  const value = firm.deployment_ownership || 'nyayasetu';
  if (!['nyayasetu', 'customer'].includes(value)) throw new Error('invalid_ownership');
  return value;
}
export function validRuntimeIdentity(email, projectId) {
  return typeof email === 'string' && email.length <= 254 &&
    /^[a-z][a-z0-9-]{4,29}@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(email) &&
    email.endsWith('@' + projectId + '.iam.gserviceaccount.com') &&
    email !== 'ns-deployer@' + projectId + '.iam.gserviceaccount.com';
}

export function validCustomerTarget({ projectId, serviceAccountEmail, region, zone, runtimeServiceAccountEmail, firmSlug }) {
  return typeof projectId === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)
    && projectId !== TYPE3_PROJECT_ID && serviceAccountEmail === `ns-deployer@${projectId}.iam.gserviceaccount.com`
    && typeof region === 'string' && /^[a-z]{2,}(?:-[a-z]+)+[0-9]$/.test(region)
    && typeof zone === 'string' && zone.startsWith(region + '-') && /^[a-z]$/.test(zone.slice(region.length + 1))
    && (runtimeServiceAccountEmail
      ? validRuntimeIdentity(runtimeServiceAccountEmail, projectId) && typeof firmSlug === 'string' && SUBDOMAIN.test(firmSlug) && !firmSlug.includes('--')
      : !firmSlug);
}
export function verifyFirmAndJob(job, firm) {
  if (!job || !firm || !isPocketBaseId(job.id) || !isPocketBaseId(firm.id)) {
    throw new Error('invalid_job_or_firm');
  }
  const expectedPrefix = type3StatePrefix(firm.id);
  if (
    job.firm !== firm.id
    || job.firm_id !== firm.id
    || job.firm_slug !== firm.sub
    || job.terraform_state_prefix !== expectedPrefix
    || firm.deployment_type !== 'type3'
    || !['gcp', 'aws'].includes(firm.cloud_provider)
    || firm.terraform_state_prefix !== expectedPrefix
    || firmOwnership(job) !== firmOwnership(firm)
    || (firm.cloud_provider === 'aws'
      ? !validAwsFirm(firm)
      : (firmOwnership(firm) === 'customer' ? !validCustomerTarget({ projectId: firm.gcp_project_id, serviceAccountEmail: firm.customer_service_account_email, region: firm.gcp_region, zone: firm.gcp_zone, runtimeServiceAccountEmail: firm.customer_runtime_service_account_email || undefined, firmSlug: firm.customer_runtime_service_account_email ? firm.sub : undefined }) : (firm.gcp_project_id !== TYPE3_PROJECT_ID || firm.gcp_region !== TYPE3_REGION || firm.gcp_zone !== TYPE3_ZONE)))
    || typeof firm.sub !== 'string'
    || !SUBDOMAIN.test(firm.sub)
    || firm.sub.includes('--')
    || typeof firm.name !== 'string'
    || !firm.name.trim()
    || typeof firm.admin_name !== 'string'
    || !firm.admin_name.trim()
    || typeof firm.admin_email !== 'string'
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(firm.admin_email)
    || (firm.cloud_provider === 'gcp' && (typeof firm.gcp_machine_type !== 'string' || !MACHINE_TYPE.test(firm.gcp_machine_type)))
    || !Number.isInteger(firm.boot_disk_gb)
    || firm.boot_disk_gb < 50
    || firm.boot_disk_gb > 2000
  ) {
    throw new Error('firm_job_mismatch');
  }
  const operation = operationForJobKind(job.kind);
  if (!operation) throw new Error('unsupported_job_kind');
  return { firmId: firm.id, firmSlug: firm.sub, statePrefix: expectedPrefix, operation };
}

export function validAwsConnection(t) {
  return !!t && /^\d{12}$/.test(t.accountId || '')
    && /^arn:aws:iam::\d{12}:role\/[A-Za-z0-9+=,.@_/-]{1,512}$/.test(t.roleArn || '')
    && t.roleArn.split(':')[4] === t.accountId
    && /^[A-Za-z0-9+=,.@:/_-]{16,1224}$/.test(t.externalId || '')
    && /^[a-z]{2}-[a-z]+-\d$/.test(t.region || '')
    && ['m7i-flex.large','m6i.xlarge','m6i.2xlarge','r6i.xlarge'].includes(t.machineType);
}

export function validAwsTarget(t) {
  return validAwsConnection(t)
    && /^vpc-[a-f0-9]{8,17}$/.test(t.vpcId || '')
    && /^subnet-[a-f0-9]{8,17}$/.test(t.subnetId || '');
}

export function awsTarget(f) {
  return { accountId: f.aws_account_id, roleArn: f.aws_role_arn, externalId: f.aws_external_id,
    region: f.aws_region, vpcId: f.aws_vpc_id, subnetId: f.aws_subnet_id, machineType: f.aws_machine_type };
}
function validAwsFirm(f) {
  return f.deployment_ownership === 'customer' && validAwsTarget(awsTarget(f));
}

export function workerConfig(env = process.env) {
  const required = (key) => {
    const value = env[key];
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`missing_${key}`);
    return value.trim();
  };
  const pbUrl = new URL(required('TYPE3_PB_URL'));
  if (!['http:', 'https:'].includes(pbUrl.protocol)) throw new Error('invalid_TYPE3_PB_URL');
  const stateBucket = required('TYPE3_TF_STATE_BUCKET');
  if (!/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(stateBucket)) {
    throw new Error('invalid_TYPE3_TF_STATE_BUCKET');
  }
  const signingKey = required('TYPE3_WORKER_KEY');
  if (signingKey.length < 32) throw new Error('short_TYPE3_WORKER_KEY');
  const workerServiceAccountEmail = required('TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL');
  if (!/^[a-z][a-z0-9-]*@[a-z][a-z0-9-]*\.iam\.gserviceaccount\.com$/.test(workerServiceAccountEmail)) {
    throw new Error('invalid_TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL');
  }
  const maxAttempts = Number(env.TYPE3_MAX_ATTEMPTS ?? 3);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    throw new Error('invalid_TYPE3_MAX_ATTEMPTS');
  }
  const leaseMs = Number(env.TYPE3_LEASE_MS ?? 120_000);
  if (!Number.isInteger(leaseMs) || leaseMs < 30_000 || leaseMs > 600_000) {
    throw new Error('invalid_TYPE3_LEASE_MS');
  }
  const pollMs = Number(env.TYPE3_POLL_MS ?? 5_000);
  if (!Number.isInteger(pollMs) || pollMs < 1_000 || pollMs > 60_000) {
    throw new Error('invalid_TYPE3_POLL_MS');
  }
  const listenPort = Number(env.TYPE3_LISTEN_PORT ?? 8798);
  if (!Number.isInteger(listenPort) || listenPort < 1 || listenPort > 65_535) {
    throw new Error('invalid_TYPE3_LISTEN_PORT');
  }
  const workerId = env.TYPE3_WORKER_ID || `worker-${process.pid}`;
  if (typeof workerId !== 'string' || workerId.length > 200 || /[\r\n]/.test(workerId)) {
    throw new Error('invalid_TYPE3_WORKER_ID');
  }
  const sourceBaseEnvSecret = env.TYPE3_SOURCE_BASE_ENV_SECRET?.trim() || '';
  if (sourceBaseEnvSecret && !/^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/secrets\/[A-Za-z0-9_-]{1,255}\/versions\/latest$/.test(sourceBaseEnvSecret)) {
    throw new Error('invalid_TYPE3_SOURCE_BASE_ENV_SECRET');
  }
  const gitRef = (env.TYPE3_GIT_REF || 'main').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(gitRef) || gitRef.includes('..')) {
    throw new Error('invalid_TYPE3_GIT_REF');
  }
  return {
    pbUrl: pbUrl.toString().replace(/\/$/, ''),
    pbEmail: required('TYPE3_PB_ADMIN_EMAIL'),
    pbPassword: required('TYPE3_PB_ADMIN_PASSWORD'),
    stateBucket,
    signingKey,
    workerServiceAccountEmail,
    maxAttempts,
    terraformRoot: '/opt/nyayasetu/terraform',
    workRoot: '/tmp/type3-worker',
    workerId,
    leaseMs,
    pollMs,
    listenHost: env.TYPE3_LISTEN_HOST || '0.0.0.0',
    listenPort,
    letsencryptEmail: env.TYPE3_LETSENCRYPT_EMAIL || '',
    sourceBaseEnvSecret,
    awsBrokerRoleArn: env.TYPE3_AWS_BROKER_ROLE_ARN || '',
    fullEnvAccount: env.TYPE3_AWS_FULL_ENV_ACCOUNT || '',
    managedPool: env.TYPE3_AWS_AI_POOL || '',
    managedAccount: env.TYPE3_AWS_AI_EMAIL || '',
    managedSource: env.TYPE3_AWS_AI_ENV || '',
    awsSourceProject: env.TYPE3_AWS_SOURCE_PROJECT || '',
    gitRef,
  };
}
