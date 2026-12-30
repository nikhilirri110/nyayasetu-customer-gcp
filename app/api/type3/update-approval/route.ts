import { z } from 'zod';
import { handle, HttpError } from '@/lib/os/server';
import { lookupUpdateApproval, respondToUpdateApproval } from '@/lib/os/type3-updates';

export const runtime = 'nodejs';

const Token = z.string().regex(/^[a-f0-9]{64}$/);

export const GET = handle(async (req: Request) => {
  const token = Token.safeParse(new URL(req.url).searchParams.get('token') || '');
  if (!token.success) throw new HttpError(410, 'This approval link is invalid or expired. Ask your Nyaya Setu contact to send a new request.');
  const approval = await lookupUpdateApproval(token.data);
  if (!approval) throw new HttpError(410, 'This approval link is invalid or expired. Ask your Nyaya Setu contact to send a new request.');
  return Response.json(approval, { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
});

export const POST = handle(async (req: Request) => {
  const body = z.object({ token: Token, decision: z.enum(['approve', 'decline']) }).strict()
    .safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, 'This approval request is invalid.');
  try {
    const result = await respondToUpdateApproval(body.data.token, body.data.decision);
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch {
    throw new HttpError(410, 'This approval request was already used or has expired.');
  }
});
