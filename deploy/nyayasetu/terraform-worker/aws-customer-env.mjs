import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { awsCommand, applicationEnvironment, customerCredentials, directAudience } from './aws-access.mjs';
import { validAwsConnection } from './config.mjs';
import { mailSettings } from './aws-mail.mjs';

const nameFor = firmId => 'ns-' + firmId + '-base-env';
const descriptionFor = approval => 'Nyaya Setu direct environment upload: ' + approval;
export function directSecretArn(arn, target, firmId) {
  const prefix = 'arn:aws:secretsmanager:' + target.region + ':' + target.accountId + ':secret:' + nameFor(firmId) + '-';
  return typeof arn === 'string' && arn.startsWith(prefix) && /^[A-Za-z0-9]{6}$/.test(arn.slice(prefix.length));
}

export function validateUploadedSecret(metadata, target, firmId, requireMarker = true) {
  const tags = Object.fromEntries((metadata.Tags || []).map(t => [t.Key, t.Value]));
  if (!directAudience(target) || target.externalId.slice(0, 15) !== firmId || metadata.Name !== nameFor(firmId)
    || !directSecretArn(metadata.ARN, target, firmId) || metadata.DeletedDate
    || (requireMarker && metadata.Description !== descriptionFor(target.externalId))
    || tags.Application !== 'nyayasetu' || tags.FirmId !== firmId || tags.Ownership !== 'customer'
    || !Object.values(metadata.VersionIdsToStages || {}).some(stages => stages.includes('AWSCURRENT')))
    throw new Error('state_identity_mismatch');
  return metadata.ARN;
}

// Customer bytes and filtered model settings are written to the final AWS
// secret atomically. No customer value is stored in GCP/PocketBase/TF state.
export async function uploadDirectAwsEnv(payload, bytes, config, secrets,
  { credentials = customerCredentials, command = awsCommand, mail = mailSettings, env = process.env } = {}) {
  const target = payload?.target;
  const aiMode = payload.aiMode ?? 'managed';
  if (!['managed','managed_google','customer'].includes(aiMode)) throw new Error('invalid_customer_target');
  if (!validAwsConnection(target) || !directAudience(target) || payload.id !== target.accountId
    || payload.approval !== target.externalId || (aiMode !== 'customer' && !config.managedPool)) throw new Error('invalid_customer_target');
  const firmId = target.externalId.slice(0, 15);
  let safe, combined, dir;
  try {
    // Reject invalid UTF-8 rather than allowing the AWS CLI to reinterpret bytes.
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('invalid_env_file'); }
    // Never include the unfiltered operator source, even in a test account.
    if (aiMode === 'managed') {
      safe = await applicationEnvironment({ ...config, fullEnvAccount: '' }, target.accountId, secrets);
      const relay = env.NS_MAIL_ROOT ? mail(firmId, env) : '';
      combined = Buffer.concat([bytes, Buffer.from('\n'), safe, Buffer.from(relay)]);
    } else {
      // Customer configuration is authoritative: do not read or merge any operator secret.
      combined = Buffer.from(bytes);
    }
    if (combined.length > 65536) throw new Error('invalid_env_file');
    const signal = AbortSignal.timeout(50000);
    const awsEnv = await credentials(target, config, signal);
    dir = await mkdtemp(path.join(tmpdir(), 'aws-customer-env-'));
    const file = path.join(dir, 'environment');
    // The worker /tmp is tmpfs. Passing a file path avoids secrets in process arguments.
    await writeFile(file, combined, { mode: 0o600, flag: 'wx' });
    const { stdout } = await command(['secretsmanager','create-secret','--name',nameFor(firmId),
      '--description',descriptionFor(target.externalId), '--tags',
      'Key=Application,Value=nyayasetu','Key=FirmId,Value=' + firmId,'Key=Ownership,Value=customer',
      '--secret-string','file://' + file], awsEnv, signal);
    const result = JSON.parse(stdout);
    if (!directSecretArn(result.ARN, target, firmId) || typeof result.VersionId !== 'string' || !result.VersionId)
      throw new Error('aws_secret_upload_unconfirmed');
    return { ok: true };
  } finally {
    safe?.fill(0); combined?.fill(0);
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

// The normal Terraform job adopts only the exact tagged, approval-bound secret
// we created. It imports metadata only, never its value, under the job's lease.
export async function adoptDirectUpload(tf, target, firmId, stateExists, env, signal, command = awsCommand, required = false) {
  if (!directAudience(target) || target.externalId.slice(0, 15) !== firmId) throw new Error('state_identity_mismatch');
  const tracked = stateExists && (await tf(['state','list'])).stdout.split(/\r?\n/).includes('aws_secretsmanager_secret.firm');
  if (tracked && !required) return false;
  let metadata;
  try {
    metadata = JSON.parse((await command(['secretsmanager','describe-secret','--secret-id',nameFor(firmId)],env,signal)).stdout);
  } catch (e) {
    if (e.message === 'aws_not_found') {
      if (required) throw new Error('state_identity_mismatch');
      return false;
    }
    throw e;
  }
  const arn = validateUploadedSecret(metadata, target, firmId, !tracked);
  if (tracked) return false;
  await tf(['import','-input=false','-no-color','-lock-timeout=5m','-var=create_firm_vm=false','aws_secretsmanager_secret.firm',arn]);
  return true;
}
