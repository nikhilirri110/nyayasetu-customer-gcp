import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signRequest } from '../deploy/nyayasetu/terraform-worker/auth.mjs';
import { operationForJobKind, type3StatePrefix, verifyFirmAndJob, workerConfig } from '../deploy/nyayasetu/terraform-worker/config.mjs';
import { GcsLockStore } from '../deploy/nyayasetu/terraform-worker/gcs-lock.mjs';
import { createWorkerApi } from '../deploy/nyayasetu/terraform-worker/server.mjs';
import { createTerraformExecutor } from '../deploy/nyayasetu/terraform-worker/terraform.mjs';
import { createWorkerCore } from '../deploy/nyayasetu/terraform-worker/worker-core.mjs';

const firmId = '12345abcde67890';
const jobId = 'abcde12345fghij';
const signingKey = 'a'.repeat(48);
const sourceBaseEnvSecret = 'projects/main-i59jif/secrets/nyayasetu-base-env/versions/latest';
const workerServiceAccountEmail = 'ns-type3-worker@main-i59jif.iam.gserviceaccount.com';

function records(overrides = {}) {
  const firm = {
    id: firmId,
    sub: 'acmefirm',
    name: 'Acme Law',
    admin_name: 'Firm Admin',
    admin_email: 'admin@example.test',
    deployment_type: 'type3',
    cloud_provider: 'gcp',
    gcp_project_id: 'main-i59jif',
    gcp_region: 'asia-south1',
    gcp_zone: 'asia-south1-a',
    gcp_machine_type: 'e2-standard-4',
    boot_disk_gb: 100,
    terraform_state_prefix: `nyayasetu/type3/${firmId}`,
  };
  const job = {
    id: jobId,
    firm: firmId,
    firm_id: firmId,
    firm_slug: firm.sub,
    terraform_state_prefix: `nyayasetu/type3/${firmId}`,
    kind: 'type3_status',
    status: 'queued',
    phase: 'queued',
    attempt: 0,
    max_attempts: 1,
  };
  return { firm: { ...firm, ...overrides.firm }, job: { ...job, ...overrides.job } };
}

function fakePocketBase(initial) {
  const data = { firm: { ...initial.firm }, job: { ...initial.job } };
  return {
    data,
    getJob: vi.fn(async () => ({ ...data.job })),
    getFirm: vi.fn(async () => ({ ...data.firm })),
    updateJob: vi.fn(async (_id, fields) => Object.assign(data.job, fields)),
    updateFirm: vi.fn(async (_id, fields) => Object.assign(data.firm, fields)),
    listRunnableJobs: vi.fn(async () => ({ items: [], perPage: 100, totalItems: 0 })),
  };
}

function memoryLocks() {
  const held = new Set();
  return {
    acquire: vi.fn(async (id) => {
      if (held.has(id)) return null;
      held.add(id);
      return {
        renew: async () => {},
        release: async () => held.delete(id),
      };
    }),
  };
}

function makeCore({ pb = fakePocketBase(records()), locks = memoryLocks(), run } = {}) {
  return {
    pb,
    locks,
    core: createWorkerCore({
      pocketbase: pb,
      locks,
      terraform: { run: run || vi.fn(async () => ({ outputs: {
        instance_name: 'ns-acmefirm',
        external_ip: '203.0.113.10',
        firm_url: 'https://acmefirm.example.test',
      } })) },
      config: { workerId: 'worker-test', leaseMs: 30_000, maxAttempts: 3 },
      logger: vi.fn(),
    }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Type 3 Terraform worker', () => {
  it('requires a valid dedicated worker service account identity', () => {
    const env = {
      TYPE3_PB_URL: 'http://pocketbase:8090',
      TYPE3_PB_ADMIN_EMAIL: 'admin@example.test',
      TYPE3_PB_ADMIN_PASSWORD: 'not-a-real-password',
      TYPE3_TF_STATE_BUCKET: 'test-state-bucket',
      TYPE3_WORKER_KEY: signingKey,
      TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL: workerServiceAccountEmail,
    };
    expect(workerConfig(env).workerServiceAccountEmail).toBe(workerServiceAccountEmail);
    expect(() => workerConfig({ ...env, TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL: 'not-an-identity' }))
      .toThrow('invalid_TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL');
    expect(workerConfig(env).gitRef).toBe('main');
    expect(workerConfig({ ...env, TYPE3_GIT_REF: 'v5.0.1' }).gitRef).toBe('v5.0.1');
    expect(() => workerConfig({ ...env, TYPE3_GIT_REF: 'bad ref' })).toThrow('invalid_TYPE3_GIT_REF');
    expect(() => workerConfig({ ...env, TYPE3_GIT_REF: 'a..b' })).toThrow('invalid_TYPE3_GIT_REF');
    expect(() => workerConfig({ ...env, TYPE3_GIT_REF: '../etc' })).toThrow('invalid_TYPE3_GIT_REF');
  });

  it('allows only fixed job operations and derives the firm state prefix', () => {
    expect(operationForJobKind('type3_apply')).toBe('apply');
    expect(operationForJobKind('type3_destroy')).toBe('destroy');
    expect(operationForJobKind('type3_status')).toBe('status');
    expect(operationForJobKind('terraform')).toBeNull();
    expect(type3StatePrefix(firmId)).toBe(`nyayasetu/type3/${firmId}`);
    expect(() => type3StatePrefix('../untrusted')).toThrow('invalid_firm_id');
  });

  it('rejects mismatched firm, job, and state identities', () => {
    const data = records();
    expect(verifyFirmAndJob(data.job, data.firm).statePrefix).toBe(`nyayasetu/type3/${firmId}`);
    expect(() => verifyFirmAndJob(
      { ...data.job, terraform_state_prefix: 'nyayasetu/type3/otherfirm12345' },
      data.firm,
    )).toThrow('firm_job_mismatch');
    expect(() => verifyFirmAndJob(data.job, { ...data.firm, deployment_type: 'type2' }))
      .toThrow('firm_job_mismatch');
  });

  it('does not execute or mutate a job whose PocketBase firm relation is inconsistent', async () => {
    const data = records({ job: { firm: 'zzzzz12345fghij' } });
    const pb = fakePocketBase(data);
    const run = vi.fn();
    const { core } = makeCore({ pb, run });
    await core.runJob(jobId);
    expect(run).not.toHaveBeenCalled();
    expect(pb.updateJob).not.toHaveBeenCalled();
  });

  it('rejects unsigned worker requests and extra request fields', async () => {
    const worker = { enqueue: vi.fn(async () => ({ accepted: true })), getStatus: vi.fn() };
    const server = createServer(createWorkerApi({ worker, signingKey }));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;
    try {
      const unsigned = await fetch(`${base}/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ job_id: jobId, operation: 'apply' }),
      });
      expect(unsigned.status).toBe(401);

      const invalidOperationBody = JSON.stringify({ job_id: jobId, operation: 'terraform' });
      const timestamp = String(Date.now());
      const invalidOperationSignature = signRequest(signingKey, timestamp, 'POST', '/jobs', invalidOperationBody);
      const invalidOperation = await fetch(`${base}/jobs`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-type3-timestamp': timestamp,
          'x-type3-signature': invalidOperationSignature,
        },
        body: invalidOperationBody,
      });
      expect(invalidOperation.status).toBe(400);

      const body = JSON.stringify({ job_id: jobId, operation: 'apply', secret: 'must-not-be-accepted' });
      const extraTimestamp = String(Date.now());
      const signature = signRequest(signingKey, extraTimestamp, 'POST', '/jobs', body);
      const extra = await fetch(`${base}/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-type3-timestamp': extraTimestamp, 'x-type3-signature': signature },
        body,
      });
      expect(extra.status).toBe(400);

      const validBody = JSON.stringify({ job_id: jobId, operation: 'status' });
      const validTimestamp = String(Date.now());
      const validSignature = signRequest(signingKey, validTimestamp, 'POST', '/jobs', validBody);
      const valid = await fetch(`${base}/jobs`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-type3-timestamp': validTimestamp,
          'x-type3-signature': validSignature,
        },
        body: validBody,
      });
      expect(valid.status).toBe(202);
      expect(worker.enqueue).toHaveBeenCalledOnce();
      expect(worker.enqueue).toHaveBeenCalledWith(jobId, 'status');
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it('prevents a second worker from claiming a firm job while the first holds its lease', async () => {
    const { pb, locks } = makeCore();
    let started;
    const hasStarted = new Promise((resolve) => { started = resolve; });
    let complete;
    const waitForCompletion = new Promise((resolve) => { complete = resolve; });
    const run = vi.fn(async () => {
      started();
      await waitForCompletion;
      return { outputs: null };
    });
    const coreA = makeCore({ pb, locks, run }).core;
    const coreB = makeCore({ pb, locks, run }).core;
    const first = coreA.runJob(jobId);
    await hasStarted;
    const second = await coreB.runJob(jobId);
    expect(second.reason).toBe('leased');
    expect(run).toHaveBeenCalledTimes(1);
    complete();
    await first;
  });

  it('records only a safe error code and retries a failed operation within its bound', async () => {
    const { pb, core } = makeCore({
      run: vi.fn(async () => { throw new Error('provider response included secret-value-123'); }),
    });
    const result = await core.runJob(jobId);
    expect(result.status).toBe('failed');
    expect(pb.data.job.status).toBe('failed');
    expect(pb.data.job.last_error).toBe('worker_operation_failed');
    expect(JSON.stringify(pb.data.job)).not.toContain('secret-value-123');
  });

  it('does not execute Terraform apply before a secret provisioning flow exists', async () => {
    const runCommand = vi.fn();
    const executor = createTerraformExecutor({
      terraformRoot: 'unused',
      workRoot: 'unused',
      stateBucket: 'test-state-bucket',
      letsencryptEmail: 'ops@example.test',
      runCommand,
    });
    await expect(executor.run('apply', records().firm, firmId, type3StatePrefix(firmId)))
      .rejects.toThrow('secret_source_not_configured');
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('stages infrastructure, uploads and verifies the secret, then creates and checks the VM', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'type3-stage-test-'));
    const workRoot = path.join(root, 'work');
    await mkdir(workRoot);
    const events = [];
    let versionExists = false;
    const runCommand = vi.fn(async (_command, args) => {
      events.push(`terraform:${args[0]}:${args.find((arg) => arg.startsWith('-var=')) || ''}`);
      if (args[0] === 'output') {
        return { stdout: JSON.stringify({
          instance_name: { value: 'ns-acmefirm' },
          external_ip: { value: '203.0.113.10' },
          firm_url: { value: 'https://acmefirm.203-0-113-10.sslip.io' },
        }) };
      }
      return { stdout: '', stderr: '' };
    });
    const secretManager = {
      hasEnabledVersion: vi.fn(async () => {
        events.push('secret:check');
        return versionExists;
      }),
      readSource: vi.fn(async () => {
        events.push('secret:read-source');
        return Buffer.from('SERVER_SIDE_SECRET_CONTENT');
      }),
      addVersion: vi.fn(async (_project, _id, payload) => {
        events.push('secret:upload');
        expect(payload).toEqual(Buffer.from('SERVER_SIDE_SECRET_CONTENT'));
        versionExists = true;
      }),
    };
    const checkHealth = vi.fn(async () => { events.push('application:healthy'); });
    const executor = createTerraformExecutor({
      terraformRoot: path.resolve('deploy/nyayasetu/terraform'),
      workRoot,
      stateBucket: 'state-bucket-under-test',
      letsencryptEmail: 'ops@example.test',
      workerServiceAccountEmail,
      sourceBaseEnvSecret,
      secretManager,
      runCommand,
      resourceCheck: vi.fn(async () => {}),
      checkHealth,
    });
    try {
      await executor.run('apply', records().firm, firmId, type3StatePrefix(firmId), undefined, async (phase) => {
        events.push(`phase:${phase}`);
      });
      expect(events.indexOf('terraform:apply:-var=create_firm_vm=false'))
        .toBeLessThan(events.indexOf('secret:read-source'));
      const bootstrapArgs = runCommand.mock.calls.find((call) => call[1].includes('-var=create_firm_vm=false'))[1];
      expect(bootstrapArgs).toContain('-target=google_secret_manager_secret_iam_member.base_env_access');
      expect(bootstrapArgs).toContain('-target=google_secret_manager_secret_iam_member.worker_base_env_adder');
      expect(bootstrapArgs).toContain('-target=google_secret_manager_secret_iam_member.worker_base_env_viewer');
      expect(events.indexOf('secret:upload'))
        .toBeLessThan(events.indexOf('terraform:apply:-var=create_firm_vm=true'));
      expect(events.indexOf('secret:check', events.indexOf('secret:upload')))
        .toBeLessThan(events.indexOf('terraform:apply:-var=create_firm_vm=true'));
      expect(events.indexOf('terraform:apply:-var=create_firm_vm=true'))
        .toBeLessThan(events.indexOf('application:healthy'));
      expect(runCommand.mock.calls.flatMap((call) => call[1]).join(' '))
        .not.toContain('SERVER_SIDE_SECRET_CONTENT');
      expect(checkHealth).toHaveBeenCalledWith(
        'https://acmefirm.203-0-113-10.sslip.io',
        undefined,
        { progress: expect.any(Function) },
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('never creates the VM when a secret version is missing after upload', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'type3-secret-missing-test-'));
    const workRoot = path.join(root, 'work');
    await mkdir(workRoot);
    const commands = [];
    const runCommand = vi.fn(async (_command, args) => {
      commands.push(args);
      return { stdout: '', stderr: '' };
    });
    const secretManager = {
      hasEnabledVersion: vi.fn(async () => false),
      readSource: vi.fn(async () => Buffer.from('SERVER_SIDE_SECRET_CONTENT')),
      addVersion: vi.fn(async () => {}),
    };
    const executor = createTerraformExecutor({
      terraformRoot: path.resolve('deploy/nyayasetu/terraform'),
      workRoot,
      stateBucket: 'state-bucket-under-test',
      letsencryptEmail: 'ops@example.test',
      workerServiceAccountEmail,
      sourceBaseEnvSecret,
      secretManager,
      runCommand,
      resourceCheck: vi.fn(async () => {}),
      checkHealth: vi.fn(),
    });
    try {
      await expect(executor.run('apply', records().firm, firmId, type3StatePrefix(firmId)))
        .rejects.toThrow('secret_version_missing');
      expect(commands.some((args) => args.includes('-var=create_firm_vm=true'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('initializes each firm with an isolated GCS prefix and no hardcoded bucket', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'type3-backend-test-'));
    const workRoot = path.join(root, 'work');
    await mkdir(workRoot);
    const initArgs = [];
    const runCommand = vi.fn(async (_command, args) => {
      if (args[0] === 'init') initArgs.push(args);
      const firm = args[0] === 'output' ? currentFirm : null;
      if (args[0] === 'output') {
        return { stdout: JSON.stringify({
          instance_name: { value: `ns-${firm.sub}` },
          external_ip: { value: '203.0.113.10' },
          firm_url: { value: `https://${firm.sub}.203-0-113-10.sslip.io` },
        }) };
      }
      return { stdout: '', stderr: '' };
    });
    let currentFirm = records().firm;
    const executor = createTerraformExecutor({
      terraformRoot: path.resolve('deploy/nyayasetu/terraform'),
      workRoot,
      stateBucket: 'operator-supplied-bucket',
      letsencryptEmail: 'ops@example.test',
      workerServiceAccountEmail,
      runCommand,
    });
    try {
      await executor.run('status', currentFirm, firmId, type3StatePrefix(firmId));
      const secondFirmId = '12345abcde67891';
      currentFirm = { ...records().firm, id: secondFirmId, sub: 'otherfirm' };
      await executor.run('status', currentFirm, secondFirmId, type3StatePrefix(secondFirmId));
      expect(initArgs).toHaveLength(2);
      expect(initArgs[0]).toContain('-lockfile=readonly');
      expect(initArgs[0]).toContain('-backend-config=bucket=operator-supplied-bucket');
      expect(initArgs[0]).toContain(`-backend-config=prefix=nyayasetu/type3/${firmId}`);
      expect(initArgs[1]).toContain(`-backend-config=prefix=nyayasetu/type3/${secondFirmId}`);
      expect(initArgs[0]).not.toContain(initArgs[1].find((arg) => arg.startsWith('-backend-config=prefix=')));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not retry the permanent missing-secret-source failure', async () => {
    const data = records({ job: { kind: 'type3_apply', max_attempts: 3 } });
    const pb = fakePocketBase(data);
    const run = vi.fn(async () => { throw new Error('secret_source_not_configured'); });
    const { core } = makeCore({ pb, run });
    const result = await core.runJob(jobId);
    expect(result.error_code).toBe('secret_source_not_configured');
    expect(pb.data.job.status).toBe('failed');
    expect(pb.data.job.attempt).toBe(1);
    expect(run).toHaveBeenCalledOnce();
  });

  it('uses a conditional GCS object create to prevent duplicate firm leases', async () => {
    let generation = 0;
    let object;
    const fetchImpl = vi.fn(async (url, options = {}) => {
      const parsed = new URL(url);
      if (options.method === 'POST') {
        expect(parsed.searchParams.get('name')).toBe(`nyayasetu/type3/${firmId}/worker.lock.json`);
        const expected = parsed.searchParams.get('ifGenerationMatch');
        if (expected === '0' && object) return new Response('', { status: 412 });
        if (expected !== '0' && String(generation) !== expected) return new Response('', { status: 412 });
        generation += 1;
        object = JSON.parse(options.body);
        return Response.json({ generation: String(generation) });
      }
      if (options.method === 'DELETE') {
        object = null;
        return new Response(null, { status: 204 });
      }
      if (!object) return new Response('', { status: 404 });
      if (parsed.searchParams.get('alt') === 'media') return Response.json(object);
      return Response.json({ generation: String(generation) });
    });
    const store = new GcsLockStore({
      bucket: 'test-state-bucket',
      fetchImpl,
      tokenProvider: async () => 'test-token',
      now: () => 1_000,
    });
    const first = await store.acquire(firmId, 'worker-a', 30_000);
    const second = await store.acquire(firmId, 'worker-b', 30_000);
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    await first.release();
  });
});

describe('Type 3 removal', () => {
  function removal(run) {
    const pb = fakePocketBase(records({ job: { kind: 'type3_destroy' } }));
    pb.assertCleanupReady = vi.fn();
    pb.deleteFirm = vi.fn();
    return makeCore({ pb, run });
  }

  it('deletes the parent only after verified destruction and never patches its cascaded job', async () => {
    const run = vi.fn(async () => ({ cleanupVerified: true }));
    const { core, pb } = removal(run);
    expect((await core.runJob(jobId)).status).toBe('succeeded');
    expect(pb.assertCleanupReady).toHaveBeenCalledTimes(2);
    expect(pb.deleteFirm).toHaveBeenCalledWith(firmId, expect.any(AbortSignal));
    expect(pb.deleteFirm.mock.invocationCallOrder[0]).toBeGreaterThan(run.mock.invocationCallOrder[0]);
    expect(pb.updateJob.mock.invocationCallOrder.at(-1)).toBeLessThan(pb.deleteFirm.mock.invocationCallOrder[0]);
  });

  it('does not destroy infrastructure before the migration is installed', async () => {
    const run = vi.fn();
    const { core, pb } = removal(run);
    pb.assertCleanupReady.mockRejectedValue(new Error('cleanup_schema_missing'));
    expect((await core.runJob(jobId)).status).toBe('failed');
    expect(run).not.toHaveBeenCalled();
    expect(pb.deleteFirm).not.toHaveBeenCalled();
  });

  it.each([false, true])('retains a retryable record on unverified or failed destroy (%s)', async (fail) => {
    const { core, pb } = removal(async () => {
      if (fail) throw new Error('firm_resources_remain');
      return {};
    });
    expect((await core.runJob(jobId)).status).toBe('failed');
    expect(pb.data.firm.status).toBe('failed');
    expect(pb.deleteFirm).not.toHaveBeenCalled();
  });
});
