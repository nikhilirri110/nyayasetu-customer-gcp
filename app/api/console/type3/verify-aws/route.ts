import { awsAuthorizationSettings, approvalMode } from '@/lib/os/aws-approval';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { AwsConnection, AwsTarget, verifyAws } from '@/lib/os/type3-aws';
import { requireConsoleAdmin } from '../../_auth';

export const GET = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const settings = await awsAuthorizationSettings();
  return Response.json({ managed: settings.mode === 'managed', aiMode: settings.mode, brokerRoleArn: process.env.TYPE3_AWS_BROKER_ROLE_ARN || '',
    invitationIssues: settings.issues }, { headers: { 'cache-control': 'no-store' } });
});

export const POST = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const body = await req.json().catch(() => null);
  if (body?.discover === true) {
    const connection = AwsConnection.safeParse(body.connection);
    if (!connection.success) throw new HttpError(400, 'Check AWS account, role, external ID and region');
    return Response.json(await verifyAws(connection.data, true));
  }
  const parsed = AwsTarget.safeParse(body);
  if (!parsed.success) throw new HttpError(400, 'Invalid AWS account, role or network settings');
  const t = parsed.data;
  if (t.roleArn.includes(':role/NyayaSetuDirect-')) {
    if (!/^[a-f0-9]{24}$/.test(t.externalId)) throw new HttpError(400, 'Invalid AWS approval');
    const record = await (await adminPb()).collection('ns_aws_approvals').getFirstListItem('approval = "' + t.externalId + '"');
    if (!record.connected || record.details.accountId !== t.accountId || record.details.region !== t.region ||
      record.details.machineType !== t.machineType || t.roleArn !== 'arn:aws:iam::' + t.accountId + ':role/NyayaSetuDirect-' + t.externalId)
      throw new HttpError(409, 'AWS target differs from the verified approval');
    return Response.json(await verifyAws(t, false, approvalMode(record.ai_mode)));
  }
  return Response.json(await verifyAws(t));
});
