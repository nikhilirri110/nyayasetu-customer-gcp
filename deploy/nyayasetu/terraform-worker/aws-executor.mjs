import { adoptDirectUpload } from './aws-customer-env.mjs';
import { mailSettings } from './aws-mail.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { awsTarget, validAwsTarget, type3StatePrefix } from './config.mjs';
import { directAudience, awsCommand, customerCredentials, awsGoogleConfig, applicationEnvironment } from './aws-access.mjs';
import { managedIdentity, reconcileIdentity } from './managed-ai.mjs';
import { purgeState } from './lifecycle.mjs';
import { waitForApplicationHealth } from './terraform.mjs';

const execute = promisify(execFile);
const ROOT = '/opt/nyayasetu/terraform-aws';

// Terraform output can contain secrets. Only expose fixed diagnostic codes.
export function awsTerraformFailure(error, fallback) {
  if (error?.name === 'AbortError') return new Error('lease_lost');
  const diagnostic = String(error?.stderr || '');
  if (/does not match any of the checksums|doesn't match any of the checksums|inconsistent dependency lock file/i.test(diagnostic))
    return new Error('aws_provider_checksum');
  return new Error(fallback);
}

// Use only fixed diagnostic codes, never raw Terraform output or AWS error text.
export function awsApplyDiagnostic(error) {
  const diagnostic = String(error?.stderr || '');
  if (/AccessDenied|UnauthorizedOperation|not authorized|permission denied/i.test(diagnostic)) {
    if (/UpdateSecret/i.test(diagnostic)) return 'aws_secret_update_denied';
    return 'aws_permission_denied';
  }
  if (/InsufficientInstanceCapacity|InsufficientFreeAddressesInSubnet/i.test(diagnostic)) return 'aws_capacity_unavailable';
  if (/VcpuLimitExceeded|InstanceLimitExceeded|ServiceQuotaExceeded|AddressLimitExceeded/i.test(diagnostic)) return 'aws_quota_exceeded';
  return awsTerraformFailure(error, 'aws_terraform_operation_failed').message;
}

export async function checkAwsState(tf, firmId, accountId) {
  let raw;
  try {
    raw = (await tf(['state', 'pull'])).stdout;
  } catch (error) {
    if (/^No state file was found[.]?$/i.test(String(error?.stderr || '').trim())) return false;
    throw awsTerraformFailure(error, 'aws_state_read_failed');
  }
  if (!raw.trim()) return false;
  try {
    validateAwsState(raw, firmId, accountId);
  } catch (error) {
    if (error.message === 'state_identity_mismatch') throw error;
    throw new Error('aws_state_invalid');
  }
  return true;
}

export function validateAwsState(raw, firmId, accountId) {
  const state = JSON.parse(raw);
  if (state.version !== 4 || !Array.isArray(state.resources)) throw new Error('state_identity_mismatch');
  const name = 'ns-' + firmId;
  const instances = new Set(), allocations = new Set();
  for (const r of state.resources) {
    if (r.type === 'aws_instance' && r.name === 'firm') for (const i of r.instances || []) instances.add(i.attributes?.id);
    if (r.type === 'aws_eip' && r.name === 'firm') for (const i of r.instances || []) allocations.add(i.attributes?.id);
  }
  const allowed = new Set(['aws_secretsmanager_secret.firm','aws_iam_role.vm','aws_iam_role_policy.secret',
    'aws_iam_instance_profile.vm','aws_security_group.web','aws_eip.firm','aws_instance.firm','aws_eip_association.firm']);
  for (const resource of state.resources) {
    if (resource.mode === 'data' && resource.type === 'aws_ami' && resource.name === 'ubuntu') continue;
    if (!allowed.has(resource.type + '.' + resource.name) || resource.mode !== 'managed' || resource.module)
      throw new Error('state_identity_mismatch');
    for (const instance of resource.instances || []) {
      const a = instance.attributes || {};
      if (a.tags && Object.keys(a.tags).length && a.tags.FirmId !== firmId) throw new Error('state_identity_mismatch');
      if (a.arn && !a.arn.split(':').includes(accountId)) throw new Error('state_identity_mismatch');
      if (resource.type === 'aws_iam_role' && a.name !== name + '-vm') throw new Error('state_identity_mismatch');
      if (resource.type === 'aws_secretsmanager_secret' && a.name !== name + '-base-env') throw new Error('state_identity_mismatch');
      if (resource.type === 'aws_security_group' && a.name !== name + '-web') throw new Error('state_identity_mismatch');
      if (resource.type === 'aws_iam_instance_profile' && a.name !== name + '-vm') throw new Error('state_identity_mismatch');
      if (resource.type === 'aws_iam_role_policy' && (a.name !== 'read-firm-secret' || a.role !== name + '-vm')) throw new Error('state_identity_mismatch');
      if (['aws_instance','aws_eip'].includes(resource.type) && a.tags?.FirmId !== firmId) throw new Error('state_identity_mismatch');
      if (resource.type === 'aws_eip_association' && (!a.instance_id || !instances.has(a.instance_id)
        || !a.allocation_id || !allocations.has(a.allocation_id))) throw new Error('state_identity_mismatch');
    }
  }
}

async function verifyAwsAbsent(env, firmId, signal) {
  const tag = 'Name=tag:FirmId,Values=' + firmId;
  const read = async args => JSON.parse((await awsCommand(args, env, signal)).stdout);
  const instances = await read(['ec2','describe-instances','--filters',tag,'Name=instance-state-name,Values=pending,running,stopping,stopped,shutting-down']);
  if (instances.Reservations?.some(r => r.Instances?.length)) throw new Error('firm_resources_remain');
  if ((await read(['ec2','describe-security-groups','--filters',tag])).SecurityGroups?.length
    || (await read(['ec2','describe-addresses','--filters',tag])).Addresses?.length) throw new Error('firm_resources_remain');
  for (const args of [
    ['iam','get-role','--role-name','ns-' + firmId + '-vm'],
    ['iam','get-instance-profile','--instance-profile-name','ns-' + firmId + '-vm'],
  ]) {
    try { await read(args); throw new Error('firm_resources_remain'); }
    catch (e) { if (e.message !== 'aws_not_found') throw e; }
  }
  try {
    const secret = await read(['secretsmanager','describe-secret','--secret-id','ns-' + firmId + '-base-env']);
    if (!secret.DeletedDate) throw new Error('firm_resources_remain');
  } catch (e) { if (e.message !== 'aws_not_found') throw e; }
}

export function awsExecutionMode(direct, aiMode) {
  const managedGoogle = !!direct && aiMode === 'managed_google';
  const customerMode = !!direct && (aiMode === 'customer' || managedGoogle);
  return { customerMode, managedGoogle, managedModels: !!direct && !customerMode };
}

export function createAwsExecutor({ config, secretManager, checkHealth = waitForApplicationHealth }) {
  return { async run(operation, firm, firmId, prefix, signal, onPhase = async () => {}) {
    const target = awsTarget(firm);
    if (!validAwsTarget(target) || firm.deployment_ownership !== 'customer' || firm.id !== firmId
      || prefix !== type3StatePrefix(firmId) || !['apply','destroy','status'].includes(operation))
      throw new Error('firm_job_mismatch');
    const direct = directAudience(target);
    const mode = awsExecutionMode(direct, firm.aws_ai_mode);
    const { customerMode, managedGoogle, managedModels } = mode;
    if (direct && (target.externalId.slice(0, 15) !== firmId || ((managedGoogle || managedModels) && !config.managedPool)))
      throw new Error('firm_job_mismatch');
    const identity = (managedGoogle || managedModels) ? managedIdentity(config, target.accountId, firmId) : null;
    const relay = managedModels && operation === 'apply' && process.env.NS_MAIL_ROOT
      ? mailSettings(firmId) : '';
    const wif = identity?.credentials ?? (customerMode ? null : await awsGoogleConfig(config, target.accountId, secretManager));
    const voiceEnabled = !customerMode || firm.license?.features?.voice !== false;
    const managedGoogleProject = managedGoogle ? config.managedAccount.split('@')[1].split('.iam.gserviceaccount.com')[0] : '';
    const env = await customerCredentials(target, config, signal);
    const workspace = await mkdtemp(path.join(config.workRoot, firmId + '-aws-'));
    const common = { cwd: workspace, env, signal, timeout: 30 * 60000, maxBuffer: 4 * 1024 * 1024 };
    const tf = async args => {
      try { return await execute('terraform', args, common); }
      catch (error) {
        if (['apply','import','destroy'].includes(args[0])) console.error(JSON.stringify({
          event: 'aws_terraform_failed', operation: args[0], error_code: awsApplyDiagnostic(error), firm_id: firmId,
        }));
        throw error;
      }
    };
    try {
      for (const file of ['main.tf','variables.tf','outputs.tf','versions.tf','.terraform.lock.hcl'])
        await cp(path.join(ROOT, file), path.join(workspace, file));
      await mkdir(path.join(workspace, 'scripts'));
      await cp(path.join(ROOT, 'scripts/startup.sh.tftpl'), path.join(workspace, 'scripts/startup.sh.tftpl'));
      await writeFile(path.join(workspace, 'backend.tf'), 'terraform {\n  backend "gcs" {}\n}\n', { mode: 0o600 });
      const variables = {
        account_id: target.accountId, region: target.region, vpc_id: target.vpcId, subnet_id: target.subnetId,
        machine_type: target.machineType, boot_disk_gb: firm.boot_disk_gb, firm_id: firmId,
        firm_slug: firm.sub, firm_name: firm.name, admin_email: firm.admin_email, admin_name: firm.admin_name,
        git_repo: 'https://github.com/nikhilirri110/nyayasetu-customer-gcp.git', git_ref: config.gitRef,
        letsencrypt_email: config.letsencryptEmail, license_seats: firm.license?.seats ?? 5,
        license_expires_on: firm.license?.expires_on || '', monthly_ai_budget_inr: firm.license?.budget_inr ?? 0,
        managed_ai: managedModels, customer_env: customerMode, voice_enabled: voiceEnabled,
        managed_google_project: managedGoogleProject,
        approval_id: directAudience(target) ? target.externalId : '',
        google_wif_b64: wif ? Buffer.from(JSON.stringify(wif)).toString('base64') : '',
      };
      await writeFile(path.join(workspace, 'worker.auto.tfvars.json'), JSON.stringify(variables), { mode: 0o600 });
      try {
        await tf(['init','-input=false','-no-color','-reconfigure','-lockfile=readonly',
          '-backend-config=bucket=' + config.stateBucket, '-backend-config=prefix=' + prefix]);
      } catch (error) {
        throw awsTerraformFailure(error, 'aws_init_failed');
      }
      let exists = await checkAwsState(tf, firmId, target.accountId);
      if (direct && operation !== 'status' && await adoptDirectUpload(tf, target, firmId, exists, env, signal, awsCommand, operation === 'apply' && (customerMode || firm.aws_env_uploaded === true))) {
        exists = await checkAwsState(tf, firmId, target.accountId);
        if (!exists) throw new Error('state_identity_mismatch');
      }
      if (operation === 'destroy') {
        if (!exists) throw new Error('state_identity_mismatch');
        await onPhase('destroy');
        await tf(['destroy','-auto-approve','-input=false','-no-color','-lock-timeout=5m','-var=create_firm_vm=true']);
        if ((await tf(['state','list'])).stdout.trim()) throw new Error('firm_resources_remain');
        await onPhase('destroy','verify_cleanup');
        await verifyAwsAbsent(env, firmId, signal);
        if (identity) await reconcileIdentity(identity, true, signal);
        await onPhase('destroy','purge_state');
        await purgeState(config.stateBucket, firmId, signal);
        return { cleanupVerified: true, outputs: null };
      }
      if (operation === 'apply') {
        // A customer-mode deployment may only use its verified, approval-bound upload.
        if (customerMode && !exists) throw new Error('state_identity_mismatch');
        await onPhase('plan');
        await tf(['apply','-auto-approve','-input=false','-no-color','-lock-timeout=5m',
          '-target=aws_secretsmanager_secret.firm','-var=create_firm_vm=false']);
        const secretId = 'ns-' + firmId + '-base-env';
        const metadata = JSON.parse((await awsCommand(['secretsmanager','describe-secret','--secret-id',secretId], env, signal)).stdout);
        if (!Object.values(metadata.VersionIdsToStages || {}).some(stages => stages.includes('AWSCURRENT'))) {
          if (customerMode || (direct && firm.aws_env_uploaded === true)) throw new Error('state_identity_mismatch');
          await onPhase('secret_upload');
          // A relay deployment always gets only model settings, even for test accounts.
          const source = await applicationEnvironment(relay ? { ...config, fullEnvAccount: '' } : config,
            target.accountId, secretManager, !!identity);
          const payload = relay ? Buffer.concat([source, Buffer.from(relay)]) : source;
          if (relay) source.fill(0);
          const file = path.join(workspace, 'secret.tmp');
          try {
            await writeFile(file, payload, { mode: 0o600, flag: 'wx' });
            await awsCommand(['secretsmanager','put-secret-value','--secret-id',secretId,'--secret-string','file://' + file], env, signal);
          } finally { payload.fill(0); await rm(file, { force: true }); }
        }
        if (identity) await reconcileIdentity(identity, false, signal);
        await onPhase('vm_starting');
        await tf(['apply','-auto-approve','-input=false','-no-color','-lock-timeout=5m','-var=create_firm_vm=true']);
      }
      const values = JSON.parse((await tf(['output','-json'])).stdout);
      const instance = values.instance_name?.value, ip = values.external_ip?.value, url = values.firm_url?.value;
      if (!/^i-[a-f0-9]+$/.test(instance || '') || !/^\d+\.\d+\.\d+\.\d+$/.test(ip || '')
        || url !== 'https://' + firm.sub + '.' + ip.replaceAll('.','-') + '.sslip.io') throw new Error('terraform_outputs_invalid');
      if (operation === 'apply') {
        await onPhase('readiness');
        let previous;
        await checkHealth(url, signal, (identity || customerMode) ? { requireVoice: voiceEnabled, awsStage: async stage => {
          if (stage === 'ai_failed') throw new Error('aws_ai_failed');
          if (stage === 'failed') throw new Error('aws_startup_failed');
          if (stage !== previous && ['provision','admin','ai_check','voice_check','finished'].includes(stage)) {
            await onPhase('readiness', stage);
            previous = stage;
          }
          return stage === 'finished';
        } } : {});
      }
      return { outputs: { instance_name: instance, external_ip: ip, firm_url: url } };
    } catch (e) {
      // Provider output may contain credentials or configuration. Keep it out of logs and jobs.
      if (['aws_ai_failed', 'aws_provider_checksum', 'aws_state_invalid', 'aws_state_read_failed', 'aws_init_failed',
          'state_identity_mismatch','firm_resources_remain','lease_lost','terraform_outputs_invalid',
        'managed_identity_mismatch','managed_identity_unavailable','managed_identity_disabled','managed_identity_timeout',
        'aws_startup_failed','application_health_timeout','voice_health_timeout','voice_credentials_unavailable'].includes(e.message)) throw e;
      throw new Error('aws_deployment_failed');
    } finally { await rm(workspace, { recursive: true, force: true }); }
  } };
}
