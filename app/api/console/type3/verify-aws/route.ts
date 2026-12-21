import { handle, HttpError } from '@/lib/os/server';
import { AwsTarget, verifyAws } from '@/lib/os/type3-aws';
import { requireConsoleAdmin } from '../../_auth';

export const GET = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  return Response.json({ brokerRoleArn: process.env.TYPE3_AWS_BROKER_ROLE_ARN || '' }, { headers: { 'cache-control': 'no-store' } });
});

export const POST = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const parsed = AwsTarget.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Invalid AWS account, role or network settings');
  return Response.json(await verifyAws(parsed.data));
});
