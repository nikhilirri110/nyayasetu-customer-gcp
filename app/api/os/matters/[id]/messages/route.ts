// POST /api/os/matters/:id/messages: ask Nyaya Setu something inside the matter,
// optionally with files already added to the matter record (origin "chat").
import { z } from 'zod';
import { requireMatter, handle, HttpError } from '@/lib/os/server';
import { terms } from '@/lib/os/country';

const Body = z.object({
  content: z.string().min(1).max(8000),
  attachments: z.array(z.object({ source: z.string().min(1).max(40), name: z.string().max(500), size: z.number().nonnegative(), mime: z.string().max(200).optional() })).max(10).default([]),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const { content, attachments } = Body.parse(await req.json());
  for (const a of attachments) {
    const src = await pb.collection('sources').getOne(a.source, { fields: 'id,matter' }).catch(() => null);
    if (!src || src.matter !== matter.id) throw new HttpError(400, `${a.name}: not in this ${terms().matter}`);
  }
  const msg = await pb.collection('messages').create({ matter: matter.id, role: 'user', content, status: 'pending', user: user.id, attachments });
  return Response.json({ id: msg.id });
});
