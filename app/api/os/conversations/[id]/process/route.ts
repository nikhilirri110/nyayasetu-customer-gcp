// POST /api/os/conversations/:id/process -> 202 {status: 'processing'}
// Stop and process: one transcription pass over the whole recording, then the
// engine works out who is who, the matter details, the matching matter and
// what is missing. The record moves to ready (or failed) and the phone gets a
// conversation_ready notice. Follow it through PocketBase.
import { handle, requireUser } from '@/lib/os/server';
import { processConversation } from '@/lib/os/conversation-server';

export const maxDuration = 60;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const r = await processConversation(user, id);
  return Response.json(r, { status: 202 });
});
