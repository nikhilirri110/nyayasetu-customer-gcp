import { awsInvitationIssues } from '@/lib/os/aws-approval';
import { handle, HttpError } from '@/lib/os/server';
import { AwsConnection, AwsTarget, verifyAws } from '@/lib/os/type3-aws';
import { requireConsoleAdmin } from '../../_auth';

export const GET = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  return Response.json({ managed: !!process.env.TYPE3_AWS_AI_POOL, brokerRoleArn: process.env.TYPE3_AWS_BROKER_ROLE_ARN || '',
    invitationIssues: awsInvitationIssues() }, { headers: { 'cache-control': 'no-store' } });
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
  return Response.json(await verifyAws(parsed.data));
});
