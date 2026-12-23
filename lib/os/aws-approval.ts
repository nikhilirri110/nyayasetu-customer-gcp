import { createHash } from 'node:crypto';
import { z } from 'zod';

export const Invitation = z.object({
  accountId: z.string().regex(/^\d{12}$/),
  region: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/),
  machineType: z.enum(['m7i-flex.large','m6i.xlarge','m6i.2xlarge','r6i.xlarge']),
  disk: z.number().int().min(50).max(2000),
  email: z.string().email().max(254),
  sub: z.string().regex(/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/),
  name: z.string().trim().min(1).max(200).regex(/^[^\r\n]+$/),
}).strict();

export type InvitationDetails = z.infer<typeof Invitation>;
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
      !/^https:\/\/[a-z0-9-]+\.s3[.-][a-z0-9-]+\.amazonaws\.com\/[^\s#]+$/.test(template))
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
