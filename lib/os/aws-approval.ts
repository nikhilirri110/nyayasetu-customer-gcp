import { EC2_TYPES } from './ec2';
import { createHash } from 'node:crypto';
import { z } from 'zod';

const InvitationBase = z.object({
  accountId: z.string().regex(/^\d{12}$/),
  region: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/),
  machineType: z.enum(EC2_TYPES),
  disk: z.number().int().min(50).max(2000),
  sub: z.string().regex(/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/),
  name: z.string().trim().min(1).max(200).regex(/^[^\r\n]+$/),
});

// Manual authorizations carry no email address. Both paths remain bound to
// the same immutable customer, region, firm and sizing details.
export const Invitation = z.union([
  InvitationBase.extend({ email: z.string().email().max(254) }).strict(),
  InvitationBase.extend({ manual: z.literal(true) }).strict(),
]);

export type InvitationDetails = z.infer<typeof Invitation>;
// Only return configuration *names*, never the values or credentials. The
// same preflight is used by the console status endpoint and the send endpoint.
const templateUrlPattern = /^https:\/\/[a-z0-9-]+\.s3[.-][a-z0-9-]+\.amazonaws\.com\/[^\s#]+$/;
export function awsInvitationIssues(env: Readonly<Record<string, string | undefined>> = process.env): string[] {
  const issues: string[] = [];
  const explicit = env.TYPE3_AWS_AI_MODE;
  if (explicit && !['customer', 'managed_google', 'managed'].includes(explicit)) issues.push('TYPE3_AWS_AI_MODE');
  const needsPool = configuredAwsMode(env) !== 'customer';
  if (needsPool && !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]{4,32}$/.test(env.TYPE3_AWS_AI_POOL || '')) issues.push('TYPE3_AWS_AI_POOL');
  if (needsPool && !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(env.TYPE3_AWS_AI_EMAIL || '')) issues.push('TYPE3_AWS_AI_EMAIL');
  if (env.TYPE3_AWS_GOOGLE_SUBJECT && !/^\d{15,25}$/.test(env.TYPE3_AWS_GOOGLE_SUBJECT)) issues.push('TYPE3_AWS_GOOGLE_SUBJECT');
  if (!/^https:\/\/[a-zA-Z0-9.-]+$/.test(env.APP_URL || '')) issues.push('APP_URL (CONSOLE_DOMAIN)');
  if (env.TYPE3_AWS_TEMPLATE_URL && !templateUrlPattern.test(env.TYPE3_AWS_TEMPLATE_URL)) issues.push('TYPE3_AWS_TEMPLATE_URL (optional)');
  return issues;
}

export type AwsAiMode = 'managed' | 'managed_google' | 'customer';
export function configuredAwsMode(env: Readonly<Record<string, string | undefined>> = process.env): AwsAiMode {
  if (env.TYPE3_AWS_AI_MODE === 'managed_google' || env.TYPE3_AWS_AI_MODE === 'managed' || env.TYPE3_AWS_AI_MODE === 'customer') return env.TYPE3_AWS_AI_MODE;
  return env.TYPE3_AWS_AI_POOL || env.TYPE3_AWS_AI_EMAIL || env.TYPE3_AWS_AI_ENV ? 'managed' : 'customer';
}
// Existing direct approvals/firm records predate this field and used managed Gemini.
export function approvalMode(mode: unknown): AwsAiMode {
  return mode === 'customer' || mode === 'managed_google' ? mode : 'managed';
}
export async function awsGoogleSubject(env: Readonly<Record<string, string | undefined>> = process.env): Promise<string> {
  const override = env.TYPE3_AWS_GOOGLE_SUBJECT;
  if (override) {
    if (!/^\d{15,25}$/.test(override)) throw new Error('invalid_google_subject');
    return override;
  }
  // This is Google-to-AWS authorization, independent of the optional AWS-to-Google AI pool.
  // Obtain the public numeric subject from the trusted local GCE metadata server.
  const metadata = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/';
  const get = async (path: string) => {
    const r = await fetch(metadata + path, { headers: { 'Metadata-Flavor': 'Google' }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('worker_identity_unavailable');
    return (await r.text()).trim();
  };
  const audience = 'https://sts.amazonaws.com/nyayasetu/identity-check';
  const email = await get('email');
  if (!env.TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL || email !== env.TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL) throw new Error('worker_identity_mismatch');
  const token = await get('identity?audience=' + encodeURIComponent(audience) + '&format=full');
  const claims = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8'));
  if (claims.aud !== audience || !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
      || typeof claims.sub !== 'string' || !/^\d{15,25}$/.test(claims.sub) || (claims.email && claims.email !== email))
    throw new Error('worker_identity_unavailable');
  return claims.sub;
}
export async function awsAuthorizationSettings(env: Readonly<Record<string, string | undefined>> = process.env) {
  const issues = awsInvitationIssues(env);
  let subject = '';
  try { subject = await awsGoogleSubject(env); }
  catch { if (!issues.includes('TYPE3_AWS_GOOGLE_SUBJECT')) issues.push('GCE worker identity (attached service account)'); }
  return { issues, subject, mode: configuredAwsMode(env) };
}

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export function activeInvite(expires: string, now = Date.now()) {
  return Date.parse(expires) > now;
}
export function connectionFor(data: InvitationDetails, approval: string) {
  const { accountId, region, machineType } = data;
  return { accountId, region, machineType, externalId: approval,
    roleArn: 'arn:aws:iam::' + accountId + ':role/NyayaSetuDirect-' + approval };
}

export function launchUrl(data: InvitationDetails, approval: string, subject: string, template: string) {
  const { accountId, region } = Invitation.parse(data);
  if (!/^[a-f0-9]{24}$/.test(approval) || !/^\d{15,25}$/.test(subject) ||
      !templateUrlPattern.test(template))
    throw new Error('invalid_aws_setup');
  const params = new URLSearchParams({
    templateURL: template, stackName: 'NyayaSetu-' + approval,
    param_CustomerAccount: accountId, param_DeploymentRegion: region,
    param_FirmId: approval.slice(0,15), param_ApprovalId: approval, param_GoogleSubject: subject,
  });
  return 'https://' + region + '.console.aws.amazon.com/cloudformation/home?region=' + region +
    '#/stacks/quickcreate?' + params.toString();
}

export function matchesDeployment(record: { connected: boolean; details: InvitationDetails; approval: string },
  aws: ReturnType<typeof connectionFor>, sub: string, name: string, disk: number) {
  const d = record.details;
  return record.connected && d.accountId === aws.accountId && d.region === aws.region &&
    d.machineType === aws.machineType && d.disk === disk && d.sub === sub && d.name === name &&
    aws.externalId === record.approval && aws.roleArn === connectionFor(d, record.approval).roleArn;
}
