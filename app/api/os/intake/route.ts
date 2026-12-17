// POST /api/os/intake: Nyaya Setu reads the intake material (transcripts, documents,
// notes, the conversation so far) and proposes values for the new-matter form,
// with the words each value came from. Nothing is created: the lawyer
// confirms every field in the form and opens the matter there.
import { z } from 'zod';
import { handle, HttpError } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { intakeContext, requireIntakeUser } from './_shared';

export const maxDuration = 300;

const Body = z.object({
  sources: z.array(z.object({ kind: z.string().max(40), name: z.string().max(300), text: z.string().max(400_000) })).max(40),
  messages: z.array(z.object({ role: z.enum(['lawyer', 'lisa']), text: z.string().max(8000) })).max(40),
  draft: z.record(z.string(), z.unknown()),
  client_id: z.string().max(40).optional(),
});

export const POST = handle(async (req: Request) => {
  const { user, userPb } = await requireIntakeUser(req);
  const body = Body.parse(await req.json());
  if (!body.sources.some((s) => s.text.trim()) && !body.messages.some((m) => m.role === 'lawyer')) throw new HttpError(400, 'Nothing to read yet');

  const { clients, input } = await intakeContext(user, userPb);
  // A client that has said no to generative AI: intake stays manual.
  const chosen = body.client_id ? clients.find((c: any) => c.id === body.client_id) : null;
  if ((chosen as any)?.ai_policy?.ai_permitted === 'no') throw new HttpError(403, `${(chosen as any).name} does not permit generative AI. Fill in the form by hand.`);

  return Response.json(await quick('intake', user, { ...input, sources: body.sources, messages: body.messages, draft: body.draft }));
});
