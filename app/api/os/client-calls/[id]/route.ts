// POST /api/os/client-calls/:id { action: 'cancel' | 'retry' }
//   cancel: stops a waiting call (hangs up one in progress); kept as failed, "Cancelled by ..."
//   retry:  a call that got no answer or failed is queued again for the questions still open
// Anyone on the matter team may do either; both are audited.
import { z } from 'zod';
import { handle, jsonBody, requireUser } from '@/lib/os/server';
import { cancelClientCall, retryClientCall } from '@/lib/os/phone/client-calls';

const Body = z.object({ action: z.enum(['cancel', 'retry']) });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Body.parse(await jsonBody(req));
  return Response.json(b.action === 'cancel' ? await cancelClientCall(user, id) : await retryClientCall(user, id));
});
