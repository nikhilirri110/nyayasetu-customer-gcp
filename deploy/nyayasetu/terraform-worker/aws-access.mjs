import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validAwsTarget } from './config.mjs';

const execute = promisify(execFile);
export async function awsCommand(args, env, signal) {
  try {
    return await execute('aws', [...args, '--output', 'json'], {
      env: { ...env, AWS_PAGER: '' }, signal, timeout: 120000, maxBuffer: 4 * 1024 * 1024,
    });
  } catch (error) {
    if (/\((?:ResourceNotFoundException|NoSuchEntity)\)/.test(error.stderr || '')) throw new Error('aws_not_found');
    throw new Error('aws_api_failed');
  }
}

// Exchange the attached Google identity for a broker role, then assume the
// customer role. Credentials stay in process memory and the child environment.
export async function customerCredentials(target, config, signal) {
  if (!validAwsTarget(target) || !/^arn:aws:iam::\d{12}:role\/[A-Za-z0-9+=,.@_/-]+$/.test(config.awsBrokerRoleArn || ''))
    throw new Error('aws_configuration_missing');
  const response = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=sts.amazonaws.com&format=full', {
    headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!response?.ok) throw new Error('aws_broker_identity_unavailable');
  const dir = await mkdtemp(path.join(tmpdir(), 'aws-identity-'));
  try {
    const file = path.join(dir, 'token');
    await writeFile(file, await response.text(), { mode: 0o600 });
    const base = { ...process.env, AWS_REGION: target.region, AWS_DEFAULT_REGION: target.region,
      AWS_ROLE_ARN: config.awsBrokerRoleArn, AWS_WEB_IDENTITY_TOKEN_FILE: file,
      AWS_ROLE_SESSION_NAME: 'nyayasetu-broker', AWS_EC2_METADATA_DISABLED: 'true',
      AWS_CONFIG_FILE: '/dev/null', AWS_SHARED_CREDENTIALS_FILE: '/dev/null' };
    for (const key of ['AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN','AWS_PROFILE','AWS_SECURITY_TOKEN']) delete base[key];
    const { stdout } = await awsCommand(['sts','assume-role','--role-arn',target.roleArn,
      '--role-session-name','nyayasetu-deploy','--external-id',target.externalId,'--duration-seconds','3600'], base, signal);
    const c = JSON.parse(stdout).Credentials;
    if (!c?.AccessKeyId || !c.SecretAccessKey || !c.SessionToken) throw new Error('aws_assume_role_failed');
    const env = { ...base, AWS_ACCESS_KEY_ID: c.AccessKeyId, AWS_SECRET_ACCESS_KEY: c.SecretAccessKey, AWS_SESSION_TOKEN: c.SessionToken };
    delete env.AWS_ROLE_ARN; delete env.AWS_WEB_IDENTITY_TOKEN_FILE;
    const identity = JSON.parse((await awsCommand(['sts','get-caller-identity'], env, signal)).stdout);
    if (identity.Account !== target.accountId) throw new Error('aws_account_mismatch');
    return env;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export function googleWifConfig(value) {
  try {
    const json = JSON.parse(Buffer.from(value || '', 'base64').toString('utf8'));
    if (json.type !== 'external_account' || !/^\/\/iam\.googleapis\.com\/projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(json.audience)
      || json.token_url !== 'https://sts.googleapis.com/v1/token'
      || !/^https:\/\/iamcredentials\.googleapis\.com\/v1\/projects\/-\/serviceAccounts\/[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com:generateAccessToken$/.test(json.service_account_impersonation_url)
      || !json.credential_source?.environment_id?.startsWith('aws')) throw new Error();
    return json;
  } catch { throw new Error('aws_google_wif_not_configured'); }
}

export function awsSourceName(project, account, kind) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || '') || !/^\d{12}$/.test(account || '')
    || !['base-env','wif'].includes(kind)) throw new Error('aws_configuration_missing');
  return 'projects/' + project + '/secrets/ns-aws-' + account + '-' + kind + '/versions/latest';
}

export async function awsGoogleConfig(config, account, secrets) {
  const data = await secrets.readSource(awsSourceName(config.awsSourceProject, account, 'wif'));
  try { return googleWifConfig(data.toString('base64')); }
  finally { data.fill(0); }
}

export async function verifyAwsAccess(target, config, secrets) {
  const checks = [];
  const check = (id, ok, detail) => checks.push({ id, ok, detail });
  let env;
  try { env = await customerCredentials(target, config); check('role', true, 'Customer role assumed successfully.'); }
  catch { check('role', false, 'Check broker federation, customer role trust, external ID and AssumeRole permissions.'); return { ok: false, checks }; }
  try {
    const subnets = JSON.parse((await awsCommand(['ec2','describe-subnets','--subnet-ids',target.subnetId], env)).stdout).Subnets;
    const subnet = subnets?.[0];
    check('subnet', !!subnet && subnet.VpcId === target.vpcId && subnet.State === 'available', 'Subnet must be available in the selected VPC.');
    let routes = JSON.parse((await awsCommand(['ec2','describe-route-tables','--filters','Name=association.subnet-id,Values='+target.subnetId], env)).stdout).RouteTables;
    if (!routes?.length) routes = JSON.parse((await awsCommand(['ec2','describe-route-tables','--filters','Name=vpc-id,Values='+target.vpcId,'Name=association.main,Values=true'], env)).stdout).RouteTables;
    check('route', !!routes?.some(r => r.Routes?.some(v => v.DestinationCidrBlock === '0.0.0.0/0' && v.GatewayId?.startsWith('igw-') && v.State === 'active')), 'Subnet requires an active internet gateway route.');
  } catch { check('network', false, 'Check EC2 subnet and route table read permissions.'); }
  try { await awsGoogleConfig(config, target.accountId, secrets); check('google', true, 'Customer Google federation configuration is present.'); }
  catch { check('google', false, 'Configure Google AWS workload identity federation on the worker.'); }
  try {
    const data = await secrets.readSource(awsSourceName(config.awsSourceProject, target.accountId, 'base-env'));
    data.fill(0); check('source', true, 'Worker can read the application configuration.');
  } catch { check('source', false, 'Configure a readable application source secret on the worker.'); }
  return { ok: checks.every(c => c.ok), checks };
}
