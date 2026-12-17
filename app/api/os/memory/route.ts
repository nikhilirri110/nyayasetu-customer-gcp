// POST /api/os/memory: add something Nyaya Setu should keep in mind.
//  scope "matter": any member of the matter team; active at once.
//  scope "firm":   curators set firm standards; anyone else's is a suggestion
//                  a curator approves.
import { z } from 'zod';
import { requireUser, requireMatter, adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { isCurator } from '../library/_lib/server';
import { terms } from '@/lib/os/country';

const Body = z.object({
  scope: z.enum(['firm', 'matter']),
  matter: z.string().max(40).optional(),
  text: z.string().trim().min(3).max(1000),
  kind: z.enum(['preference', 'standard', 'fact']).optional(),
});

export const POST = handle(async (req: Request) => {
  const b = Body.parse(await req.json());
  if (b.scope === 'matter') {
    if (!b.matter) throw new HttpError(400, `${terms().matter} is required`);
    const { user, matter } = await requireMatter(req, b.matter);
    const pb = await adminPb();
    const rec = await pb.collection('memories').create({ firm: user.firm, scope: 'matter', matter: matter.id, text: b.text, kind: b.kind || 'preference', origin: 'manual', status: 'active', created_by: user.id });
    await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'memory.added', summary: `Added to ${terms().matter} memory: "${b.text.slice(0, 140)}"`, resourceType: 'memory', resourceId: rec.id });
    return Response.json({ id: rec.id });
  }
  const { user } = await requireUser(req);
  const pb = await adminPb();
  const status = isCurator(user) ? 'active' : 'suggested';
  const rec = await pb.collection('memories').create({ firm: user.firm, scope: 'firm', text: b.text, kind: b.kind || 'standard', origin: 'manual', status, created_by: user.id });
  await audit({ firm: user.firm, actor: user, type: status === 'active' ? 'memory.firm.added' : 'memory.suggested', summary: `${status === 'active' ? 'Set a firm standard' : 'Suggested a firm standard'}: "${b.text.slice(0, 140)}"`, resourceType: 'memory', resourceId: rec.id });
  return Response.json({ id: rec.id, status });
});
