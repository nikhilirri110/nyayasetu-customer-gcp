// POST /api/os/conversations {mode: 'listening'|'interactive', matter?} -> {id}
// Start listening mode (or an interactive intake conversation), optionally
// inside a matter. Pieces of audio follow at /:id/audio; Stop is /:id/process.
// Read the record through PocketBase (collection `conversations`).
import { z } from 'zod';
import { handle, jsonBody, requireUser } from '@/lib/os/server';
import { createConversation } from '@/lib/os/conversation-server';

const Body = z.object({
  mode: z.enum(['listening', 'interactive']).default('listening'),
  matter: z.string().max(40).optional(),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await jsonBody(req));
  const rec = await createConversation(user, { mode: b.mode, matter: b.matter || undefined });
  return Response.json({ id: rec.id });
});
