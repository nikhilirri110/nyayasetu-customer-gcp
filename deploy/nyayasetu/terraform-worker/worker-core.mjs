import { codes as preflightCodes } from './preflight.mjs';
import { verifyFirmAndJob } from './config.mjs';

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);
const nowIso = () => new Date().toISOString();

export function createWorkerCore({ pocketbase, locks, terraform, config, logger = () => {}, now = Date.now }) {
  const active = new Set();

  async function loadVerified(jobId, requestedOperation) {
    const job = await pocketbase.getJob(jobId);
    if (!job || !job.firm_id) throw new Error('job_not_found_or_unlinked');
    const firm = await pocketbase.getFirm(job.firm_id);
    const verified = verifyFirmAndJob(job, firm);
    if (requestedOperation && requestedOperation !== verified.operation) {
      throw new Error('operation_job_mismatch');
    }
    return { job, firm, verified };
  }

  async function runJob(jobId, requestedOperation) {
    if (active.has(jobId)) return { accepted: false, reason: 'already_running' };
    active.add(jobId);
    let lock;
    let heartbeatTimer;
    let leaseLost = false;
    let controller;
    let verifiedContext;
    let heartbeatRunning = false;
    let currentPhase = 'init';
    try {
      let context = await loadVerified(jobId, requestedOperation);
      if (TERMINAL.has(context.job.status)) return { accepted: false, reason: 'terminal' };
      if (!canRecover(context.job, now())) return { accepted: false, reason: 'leased' };

      lock = await locks.acquire(context.verified.firmId, config.workerId, config.leaseMs);
      if (!lock) return { accepted: false, reason: 'leased' };

      context = await loadVerified(jobId, requestedOperation);
      if (TERMINAL.has(context.job.status)) return { accepted: false, reason: 'terminal' };
      if (!canRecover(context.job, now())) return { accepted: false, reason: 'leased' };
      verifiedContext = context;

      const attempt = Number(context.job.attempt || 0) + 1;
      const maxAttempts = boundedAttempts(context.job.max_attempts, config.maxAttempts);
      const base = {
        lease_owner: config.workerId,
        lease_expires: new Date(now() + config.leaseMs).toISOString(),
        heartbeat: nowIso(),
        attempt,
        max_attempts: maxAttempts,
        started_at: context.job.started_at || nowIso(),
        finished_at: '',
        last_error: '',
      };
      await pocketbase.updateJob(jobId, { ...base, status: 'leased', phase: 'queued', detail: {} });

      if (context.verified.operation === 'apply') {
        await pocketbase.updateFirm(context.firm.id, { deployment_status: 'provisioning', status: 'provisioning', last_error: '' });
      } else if (context.verified.operation === 'destroy') {
        await pocketbase.updateFirm(context.firm.id, { deployment_status: 'destroying' });
      }
      await pocketbase.updateJob(jobId, {
        status: 'running',
        phase: context.verified.operation === 'destroy' ? 'destroy' : 'init',
      });
      controller = new AbortController();
      heartbeatTimer = setInterval(async () => {
        if (leaseLost || heartbeatRunning) return;
        heartbeatRunning = true;
        try {
          await lock.renew();
          await pocketbase.updateJob(jobId, {
            heartbeat: nowIso(),
            lease_expires: new Date(now() + config.leaseMs).toISOString(),
          });
        } catch {
          leaseLost = true;
          controller.abort();
        } finally {
          heartbeatRunning = false;
        }
      }, Math.max(1_000, Math.floor(config.leaseMs / 3)));
      heartbeatTimer.unref?.();

      if (context.verified.operation === 'destroy') {
        await pocketbase.assertCleanupReady(context.firm.id, jobId);
      }
      const result = await terraform.run(
        context.verified.operation,
        context.firm,
        context.verified.firmId,
        context.verified.statePrefix,
        controller.signal,
        async (phase, stage) => {
          if (leaseLost) throw new Error('lease_lost');
          currentPhase = stage || phase;
          await pocketbase.updateJob(jobId, { phase, detail: stage ? { stage } : {} });
        },
        jobId,
      );
      if (leaseLost) throw new Error('lease_lost');

      if (context.verified.operation === 'apply' || context.verified.operation === 'status') {
        const outputs = result?.outputs;
        if (!outputs) throw new Error('terraform_outputs_missing');
        await pocketbase.updateFirm(context.firm.id, {
          ...(context.verified.operation === 'apply' && result.version ? { version: result.version } : {}),
          instance_name: outputs.instance_name,
          external_ip: outputs.external_ip,
          firm_url: outputs.firm_url,
          deployment_status: 'active',
          status: 'active',
          provisioned_at: nowIso(),
        });
      } else if (context.verified.operation === 'destroy') {
        if (!result?.cleanupVerified) throw new Error('cleanup_verification_failed');
        await pocketbase.assertCleanupReady(context.firm.id, jobId);
        if (leaseLost) throw new Error('lease_lost');
        // Deleting the firm cascades its events and jobs, including this job.
        await pocketbase.deleteFirm(context.firm.id, controller.signal);
        return { accepted: true, status: 'succeeded' };
      }
      await pocketbase.updateJob(jobId, {
        status: 'succeeded',
        phase: 'complete',
        finished_at: nowIso(),
        lease_owner: '',
        lease_expires: '',
        last_error: '',
      });
      return { accepted: true, status: 'succeeded' };
    } catch (error) {
      const code = safeErrorCode(error);
      logger({ event: 'type3_job_failed', job_id: jobId, error_code: code,
        phase: currentPhase, operation: verifiedContext?.verified.operation,
        ownership: verifiedContext?.firm.deployment_ownership === 'customer' ? 'customer' : 'nyayasetu' });
      try {
        if (!lock || !verifiedContext) throw new Error('job_not_owned');
        const job = await pocketbase.getJob(jobId);
        const attempt = Number(job?.attempt || 0);
        const maxAttempts = boundedAttempts(job?.max_attempts, config.maxAttempts);
        const retry = attempt < maxAttempts && isRetryable(code);
        await pocketbase.updateJob(jobId, {
          status: retry ? 'queued' : 'failed',
          phase: retry ? 'queued' : job.phase,
          last_error: code,
          finished_at: retry ? '' : nowIso(),
          lease_owner: '',
          lease_expires: '',
        });
        if (!retry && job?.firm_id) {
          await pocketbase.updateFirm(job.firm_id, isAccessFailure(code)
            ? { deployment_status: 'failed', status: 'failed', customer_access_status: 'failed' }
            : { deployment_status: 'failed', status: 'failed' });
        }
      } catch {
        logger({ event: 'type3_job_failure_persist_failed', job_id: jobId });
      }
      return { accepted: true, status: 'failed', error_code: code };
    } finally {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (lock) {
        try {
          await lock.release();
        } catch {
          logger({ event: 'type3_lock_release_failed', job_id: jobId });
        }
      }
      active.delete(jobId);
    }
  }

  return {
    async enqueue(jobId, operation) {
      const { job } = await loadVerified(jobId, operation);
      if (TERMINAL.has(job.status)) return { accepted: false, status: job.status };
      if (active.has(jobId)) return { accepted: true, status: job.status };
      void runJob(jobId, operation);
      return { accepted: true, status: job.status };
    },
    runJob,
    async getStatus(jobId) {
      const { job, verified } = await loadVerified(jobId);
      return {
        id: job.id,
        operation: verified.operation,
        status: job.status,
        phase: job.phase,
        attempt: job.attempt,
        max_attempts: job.max_attempts,
        last_error: typeof job.last_error === 'string' && job.last_error ? safeErrorCode({ message: job.last_error }) : '',
        created: job.created,
        updated: job.updated,
        started_at: job.started_at,
        finished_at: job.finished_at,
      };
    },
    async poll() {
      let page = 1;
      for (;;) {
        const result = await pocketbase.listRunnableJobs(page);
        for (const job of result.items || []) {
          if (job.status === 'queued' || canRecover(job, now())) {
            void runJob(job.id).catch(() => logger({ event: 'type3_poll_job_failed', job_id: job.id }));
          }
        }
        if (page * Number(result.perPage || 100) >= Number(result.totalItems || 0)) break;
        page += 1;
      }
    },
  };
}

function canRecover(job, now) {
  if (job.status === 'queued') return true;
  if (job.status !== 'leased' && job.status !== 'running') return false;
  if (!job.lease_expires) return true;
  const expiry = Date.parse(job.lease_expires);
  return Number.isFinite(expiry) && expiry <= now;
}

function boundedAttempts(value, fallback) {
  const n = Number(value || fallback);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : fallback;
}

export function safeErrorCode(error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  const known = new Set([
    'aws_ai_failed', 'aws_provider_checksum', 'aws_state_invalid', 'aws_state_read_failed', 'aws_init_failed',
    'state_identity_mismatch', 'resource_conflict', 'cleanup_schema_missing', 'cleanup_verification_failed',
    'firm_resources_remain', 'unexpected_state_object', 'state_cleanup_failed', 'terraform_lock_present',
    'invalid_job_or_firm',
    'invalid_firm_id',
    'firm_job_mismatch',
    'unsupported_job_kind',
    'operation_job_mismatch',
    'job_not_found_or_unlinked',
    'invalid_state_prefix',
    'secret_source_not_configured',
    'secret_source_unavailable',
    'secret_source_invalid_size',
    'secret_version_missing',
    'missing_worker_configuration',
    'terraform_module_incomplete',
    'terraform_outputs_invalid',
    'terraform_outputs_missing',
    'lease_lost',
    'terraform_operation_failed',
    'aws_startup_failed', 'managed_identity_unavailable', 'managed_identity_mismatch', 'managed_identity_disabled', 'managed_identity_timeout', 'aws_deployment_failed', 'aws_configuration_missing', 'aws_google_wif_not_configured',
    'aws_broker_identity_unavailable', 'aws_assume_role_failed', 'aws_account_mismatch', 'aws_api_failed',
    'application_health_timeout',
    'voice_health_timeout',
    'voice_credentials_unavailable',
    'pocketbase_auth_failed',
    'application_default_credentials_unavailable',
    'customer_iam_not_verified',
    'invalid_service_account_email',
    'invalid_customer_project_id',
    'invalid_customer_region',
    'invalid_customer_zone',
    'impersonation_denied',
    'impersonation_failed',
    'impersonation_unavailable',
    'customer_project_inaccessible',
    'customer_project_not_found',
  ]);
  if (
    preflightCodes.has(message) || known.has(message)
    || /^(?:pocketbase_http|gcs_lock_(?:read|content|write|release)|secret_(?:source|version|upload)_http)_[0-9]{3}$/.test(message)
    || /^(?:impersonation|customer_project)_http_[0-9]{3}$/.test(message)
  ) {
    return message;
  }
  return 'worker_operation_failed';
}

/** Failures that mean the customer's grant or project is not usable right now. */
function isAccessFailure(code) {
  return code === 'impersonation_denied'
    || code === 'impersonation_failed'
    || code === 'impersonation_unavailable'
    || code === 'invalid_service_account_email'
    || code === 'invalid_customer_project_id'
    || code === 'invalid_customer_region'
    || code === 'invalid_customer_zone'
    || code === 'customer_iam_not_verified'
    || code === 'customer_project_inaccessible'
    || code === 'customer_project_not_found'
    || /^(?:impersonation|customer_project)_http_4[0-9]{2}$/.test(code);
}

export function isRetryable(code) {
  const permanent = new Set([
    'aws_ai_failed', 'aws_provider_checksum', 'aws_state_invalid', 'aws_startup_failed',
    'state_identity_mismatch', 'resource_conflict', 'unexpected_state_object', 'cleanup_schema_missing',
    'secret_source_not_configured',
    'secret_source_unavailable',
    'secret_source_invalid_size',
    'secret_version_missing',
    'missing_worker_configuration',
    'terraform_module_incomplete',
    'terraform_outputs_invalid',
    'terraform_outputs_missing',
    'invalid_state_prefix',
    'customer_iam_not_verified',
    'invalid_service_account_email',
    'invalid_customer_project_id',
    'invalid_customer_region',
    'invalid_customer_zone',
    'impersonation_denied',
    'impersonation_failed',
    'customer_project_inaccessible',
    'customer_project_not_found',
  ]);
  if (preflightCodes.has(code) && !['customer_source_unavailable','terraform_operation_failed','resource_lookup_failed'].includes(code)) return false;
  if (permanent.has(code)) return false;
  const responseStatus = code.match(/^secret_(?:source|version|upload)_http_(\d{3})$/)?.[1]
    || code.match(/^(?:impersonation|customer_project)_http_(\d{3})$/)?.[1];
  if (responseStatus && responseStatus[0] === '4' && responseStatus !== '429') return false;
  return true;
}
