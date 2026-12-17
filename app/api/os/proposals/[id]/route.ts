// POST /api/os/proposals/:id { action: approve | reject, edits?, note? }
// Approve applies the change Nyaya Setu proposed (with the lawyer's corrections);
// reject records the decision. Both go to the audit trail (lib/os/proposals.ts).
import { z } from 'zod';
import { handle, requireUser } from '@/lib/os/server';
import { decideProposal, Edits } from '@/lib/os/proposals';

const Body = z.object({ action: z.enum(['approve', 'reject']), edits: Edits.optional(), note: z.string().max(500).optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  return Response.json(await decideProposal(user, id, b.action, b.edits || {}, b.note || ''));
});
