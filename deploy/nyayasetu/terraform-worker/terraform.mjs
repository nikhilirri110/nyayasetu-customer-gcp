import { centralDefaults, checkCustomerEnvironment, customerSource, checkResources, diagnostic } from './preflight.mjs';
import { stageReader, verifyAbsent, purgeState } from './lifecycle.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chmod, cp, mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TYPE3_PROJECT_ID, TYPE3_REGION, TYPE3_ZONE, firmOwnership, type3StatePrefix, validRuntimeIdentity } from './config.mjs';
import { impersonatingTokenProvider, isServiceAccountEmail } from './gcp-auth.mjs';

const execFileAsync = promisify(execFile);
const SOURCE_FILES = ['main.tf', 'variables.tf', 'outputs.tf', 'versions.tf', '.terraform.lock.hcl'];
const TARGET_SECRET_ID = (slug) => `${slug}-base-env`;

/**
 * Which project, region, zone, and identity one firm's Terraform run uses.
 * The firm record was verified before this point, so these values are already
 * known-good; this function keeps them in one place instead of scattering
 * constants through the run. It repeats the two checks that matter if that
 * verification were ever bypassed: never our own project, never a missing
 * identity.
 */
export function deploymentTarget(firm) {
  const ownership = firmOwnership(firm);
  const projectId = String(firm.gcp_project_id || '');
  if (ownership === 'nyayasetu' && projectId !== TYPE3_PROJECT_ID) {
    throw new Error('firm_job_mismatch');
  }
  const serviceAccountEmail = ownership === 'customer' ? String(firm.customer_service_account_email || '') : '';
  const runtimeServiceAccountEmail = ownership === 'customer' ? String(firm.customer_runtime_service_account_email || '') : '';
  if (
    ownership === 'customer'
    && (projectId === TYPE3_PROJECT_ID || !projectId || !isServiceAccountEmail(serviceAccountEmail) ||
      (runtimeServiceAccountEmail && (!validRuntimeIdentity(runtimeServiceAccountEmail, projectId) || runtimeServiceAccountEmail === serviceAccountEmail)))
  ) {
    throw new Error('firm_job_mismatch');
  }
  return {
    ownership,
    projectId,
    region: firm.gcp_region || TYPE3_REGION,
    zone: firm.gcp_zone || TYPE3_ZONE,
    serviceAccountEmail,
    runtimeServiceAccountEmail,
  };
}

export function createTerraformExecutor({
  terraformRoot,
  workRoot,
  stateBucket,
  letsencryptEmail,
  workerServiceAccountEmail,
  sourceBaseEnvSecret = '',
  gitRef = 'main',
  secretManager,
  runCommand = execFileAsync,
  checkHealth = waitForApplicationHealth,
  verifyAccess = null,
  resourceCheck = checkResources,
}) {
  return {
    async run(operation, firm, firmId, statePrefix, signal, onPhase = async () => {}, jobId) {
      if (!['apply', 'destroy', 'status'].includes(operation)) throw new Error('unsupported_operation');
      if (firm.id !== firmId || statePrefix !== type3StatePrefix(firmId)) throw new Error('invalid_state_prefix');
      if (operation === 'apply' && (!secretManager || (firmOwnership(firm) !== 'customer' && !sourceBaseEnvSecret))) {
        throw new Error('secret_source_not_configured');
      }
      if (!letsencryptEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(letsencryptEmail)) {
        throw new Error('missing_worker_configuration');
      }

      const target = deploymentTarget(firm);
      if (target.ownership === 'customer' && operation !== 'status' && verifyAccess) {
        // Fail with a precise code, not a half-finished Terraform run, when the
        // customer has revoked the grant or the project is gone.
        await verifyAccess(target);
      }

      if (operation === 'apply' && target.ownership === 'customer') {
        await onPhase('init', 'source_check');
        await checkCustomerEnvironment(secretManager, { ...target, firmSlug: firm.sub }, sourceBaseEnvSecret);
      }
      return this.runTerraform(operation, firm, statePrefix, signal, {
        terraformRoot,
        workRoot,
        stateBucket,
        letsencryptEmail,
        workerServiceAccountEmail,
        sourceBaseEnvSecret,
        gitRef,
        secretManager,
        runCommand,
        checkHealth,
        onPhase,
        jobId,
        target,
      });
    },

    async runTerraform(operation, firm, statePrefix, signal, options) {
      const {
        terraformRoot,
        workRoot,
        stateBucket,
        letsencryptEmail,
        workerServiceAccountEmail,
        sourceBaseEnvSecret,
        gitRef,
        secretManager,
        runCommand,
        checkHealth,
        jobId,
        target,
      } = options;
      let phase = 'init';
      async function onPhase(next, stage) {
        phase = stage || next;
        await options.onPhase(next, stage);
      }
      const workspace = await mkdtemp(path.join(workRoot, `${firm.id}-`));
      try {
        const entries = new Set(await readdir(terraformRoot));
        if (SOURCE_FILES.some((file) => !entries.has(file)) || !entries.has('scripts')) {
          throw new Error('terraform_module_incomplete');
        }
        for (const file of SOURCE_FILES) {
          await cp(path.join(terraformRoot, file), path.join(workspace, file));
        }
        if (target.runtimeServiceAccountEmail) {
          await cp(path.join(terraformRoot, 'customer-managed.tf.tmpl'), path.join(workspace, 'main.tf'));
        }
        await mkdir(path.join(workspace, 'scripts'));
        await cp(
          path.join(terraformRoot, 'scripts', 'startup.sh.tftpl'),
          path.join(workspace, 'scripts', 'startup.sh.tftpl'),
        );
        await writeFile(
          path.join(workspace, 'worker-backend.tf'),
          'terraform {\n  backend "gcs" {}\n}\n',
          { mode: 0o600, flag: 'wx' },
        );
        await writeFile(
          path.join(workspace, 'worker.auto.tfvars.json'),
          JSON.stringify(terraformVariables(firm, letsencryptEmail, workerServiceAccountEmail, gitRef, target)),
          { mode: 0o600, flag: 'wx' },
        );

        const common = { cwd: workspace, signal, timeout: 30 * 60_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true };
        await runCommand('terraform', [
          'init',
          '-input=false',
          '-no-color',
          '-reconfigure',
          '-lockfile=readonly',
          `-backend-config=bucket=${stateBucket}`,
          `-backend-config=prefix=${statePrefix}`,
        ], common);

        if (operation === 'status') {
          const { stdout } = await runCommand('terraform', ['output', '-json'], common);
          return { outputs: safeOutputs(JSON.parse(stdout), firm.sub) };
        }
        if (operation === 'destroy') {
          await onPhase('destroy');
          const snapshot = await runCommand('terraform', ['state', 'pull'], common);
          await resourceCheck(snapshot.stdout, target, firm, signal);
          await runCommand('terraform', [
            'destroy', '-auto-approve', '-input=false', '-no-color', '-lock-timeout=5m',
            '-var=create_firm_vm=true',
          ], common);
          await onPhase('destroy', 'verify_cleanup');
          const remaining = await runCommand('terraform', ['state', 'list'], common);
          if (remaining.stdout.trim()) throw new Error('firm_resources_remain');
          await verifyAbsent(target, firm.sub, signal);
          await onPhase('destroy', 'purge_state');
          await purgeState(stateBucket, firm.id, signal);
          return { outputs: null, cleanupVerified: true };
        }
        if (operation === 'apply') {
          await onPhase('plan', 'resource_check');
          const snapshot = await runCommand('terraform', ['state', 'pull'], common);
          await resourceCheck(snapshot.stdout, target, firm, signal);
          await onPhase('plan');
          if (!target.runtimeServiceAccountEmail) {
            await runCommand('terraform', [
              'apply', '-auto-approve', '-input=false', '-no-color', '-lock-timeout=5m',
              '-target=google_secret_manager_secret_iam_member.base_env_access',
              '-target=google_secret_manager_secret_iam_member.worker_base_env_adder',
              '-target=google_secret_manager_secret_iam_member.worker_base_env_viewer',
              '-var=create_firm_vm=false',
            ], common);
          }

          await onPhase('secret_upload');
          const secretId = TARGET_SECRET_ID(firm.sub);
          // Customer-owned secrets are written by the customer's own account, so
          // the central worker never needs standing access to that project.
          const manager = target.ownership === 'customer'
            ? secretManager.withTokenProvider(impersonatingTokenProvider(target.serviceAccountEmail))
            : secretManager;
          if (!await manager.hasEnabledVersion(target.projectId, secretId, !!target.runtimeServiceAccountEmail)) {
            const source = target.ownership === 'customer'
              ? customerSource(target.projectId)
              : sourceBaseEnvSecret;
            const payload = target.ownership === 'customer' && target.runtimeServiceAccountEmail
              ? await centralDefaults(secretManager, sourceBaseEnvSecret, target.projectId)
              : await secretManager.readSource(source);
            try {
              await manager.addVersion(target.projectId, secretId, payload);
            } finally {
              payload.fill(0);
            }
          }
          if (!await manager.hasEnabledVersion(target.projectId, secretId, !!target.runtimeServiceAccountEmail)) {
            throw new Error('secret_version_missing');
          }

          await onPhase('vm_starting');
          await runCommand('terraform', [
            'apply', '-auto-approve', '-input=false', '-no-color', '-lock-timeout=5m',
            '-var=create_firm_vm=true',
          ], common);
          const { stdout } = await runCommand('terraform', ['output', '-json'], common);
          const outputs = safeOutputs(JSON.parse(stdout), firm.sub);
          await onPhase('readiness');
          const version = await checkHealth(outputs.firm_url, signal, { progress: stageReader(target, firm.sub, signal, onPhase) });
          return { outputs, version };
        }
        throw new Error('unsupported_operation');
      } catch (error) {
        if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') throw new Error('lease_lost');
        if (error?.kind === 'signal') throw new Error('lease_lost');
        const summary = diagnostic(error);
        console.error(JSON.stringify({
          event: 'type3_terraform_diagnostic', operation, phase, ownership: target.ownership,
          job_id: /^[a-z0-9]{15}$/.test(jobId || '') ? jobId : undefined,
          exit_code: Number.isInteger(error?.code) ? error.code : undefined,
          ...summary,
        }));
        if (summary.reason !== 'terraform_operation_failed') throw new Error(summary.reason);
        if (error?.message && /^[a-z0-9_]+$/.test(error.message)) throw error;
        throw new Error('terraform_operation_failed');
      } finally {
        await rm(workspace, { recursive: true, force: true });
      }
    },
  };
}

/**
 * Polls the firm until the app answers and its voice gateway reports usable
 * Google credentials. Both are required: a VM whose voice agent cannot reach
 * Vertex is not a finished deployment, and must not be reported as one.
 *
 * Returns quietly on success. Otherwise the caller gets the precise failure:
 * application_health_timeout (the app never answered), voice_health_timeout
 * (the gateway never became ready) or voice_credentials_unavailable (the
 * gateway is up but Application Default Credentials did not work).
 */
export async function waitForApplicationHealth(firmUrl, signal, options = {}) {
  const {
    timeoutMs = 60 * 60_000,
    progress,
    intervalMs = 10_000,
    requestTimeoutMs = 10_000,
    fetchImpl = fetch,
  } = options;
  const deadline = Date.now() + timeoutMs;
  let appReady = false;
  let version;
  let voice = 'unknown';
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error('lease_lost');
    if (progress) await progress();
    const requestSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)])
      : AbortSignal.timeout(requestTimeoutMs);
    if (!appReady) {
      let stage;
      try {
        const response = await fetchImpl(`${firmUrl}/api/version`, { signal: requestSignal, redirect: 'error' });
        appReady = response.status === 200 && !options.awsStage;
        if (response.status === 200) {
          const body = await response.json();
          stage = body?.awsStage;
          version = typeof body?.commit === 'string' && /^[a-f0-9]{7,40}$/.test(body.commit)
            ? body.commit : undefined;
        }
      } catch {
        if (signal?.aborted) throw new Error('lease_lost');
      }
      if (stage && options.awsStage) appReady = await options.awsStage(stage);
    }
    if (appReady) {
      if (options.requireVoice === false) return version;
      try {
        const response = await fetchImpl(`${firmUrl}/voice/healthz`, { signal: requestSignal });
        if (response.status === 200) {
          const body = await response.json().catch(() => ({}));
          if (body?.credentials === 'ok' && body.ok !== false && body.ready !== false) return version;
          voice = 'missing';
        }
      } catch {
        if (signal?.aborted) throw new Error('lease_lost');
      }
    }
    try {
      if (signal) await delay(intervalMs, undefined, { signal });
      else await delay(intervalMs);
    } catch {
      throw new Error('lease_lost');
    }
  }
  if (!appReady) throw new Error('application_health_timeout');
  throw new Error(voice === 'missing' ? 'voice_credentials_unavailable' : 'voice_health_timeout');
}

function terraformVariables(firm, letsencryptEmail, workerServiceAccountEmail, gitRef, target) {
  return {
    project_id: target.projectId,
    // Customer-owned: the module grants the customer's own deployment account
    // the two secret permissions the upload needs, so no Nyaya Setu identity is
    // granted anything inside the customer project beyond impersonation.
    worker_service_account_email: target.serviceAccountEmail || workerServiceAccountEmail || '',
    region: target.region,
    zone: target.zone,
    firm_slug: firm.sub,
    firm_record_id: firm.id,
    firm_name: firm.name,
    admin_email: firm.admin_email,
    admin_name: firm.admin_name,
    license_seats: firm.license?.seats ?? 5,
    license_expires_on: firm.license?.expires_on || '',
    monthly_ai_budget_inr: firm.license?.budget_inr ?? 0,
    machine_type: firm.gcp_machine_type,
    boot_disk_gb: firm.boot_disk_gb,
    letsencrypt_email: letsencryptEmail,
    git_ref: gitRef || 'main',
    ssh_iap_only: true,
    deployment_ownership: target.ownership,
    impersonate_service_account: target.serviceAccountEmail,
    runtime_service_account_email: target.runtimeServiceAccountEmail || '',
    grant_vm_aiplatform_role: true,
  };
}

function safeOutputs(outputs, firmSlug) {
  const instanceName = outputs?.instance_name?.value;
  const externalIp = outputs?.external_ip?.value;
  const firmUrl = outputs?.firm_url?.value;
  if (
    instanceName !== `ns-${firmSlug}`
    || typeof externalIp !== 'string'
    || isIP(externalIp) !== 4
    || firmUrl !== `https://${firmSlug}.${externalIp.replaceAll('.', '-')}.sslip.io`
  ) throw new Error('terraform_outputs_invalid');
  return { instance_name: instanceName, external_ip: externalIp, firm_url: firmUrl };
}

export function ensureWorkRoot(workRoot) {
  return mkdir(workRoot, { recursive: true, mode: 0o700 }).then(() => chmod(workRoot, 0o700));
}
