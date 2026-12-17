// POST /api/os/library/playbooks — create a firm playbook {name, practice?, description?, content?, positions[]}.
import { z } from 'zod';
import { requireUser, adminPb, audit, handle } from '@/lib/os/server';
import { CURATORS, requireRole } from '../_lib/server';
import { Position } from '../_lib/schemas';

const Body = z.object({
  name: z.string().trim().min(1).max(300),
  practice: z.string().max(200).default(''),
  description: z.string().max(2000).default(''),
  content: z.string().max(400000).default(''),
  positions: z.array(Position).max(300),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  requireRole(user, CURATORS, 'Adding a firm playbook');
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const rec = await pb.collection('playbooks').create({ ...b, firm: user.firm, owner: user.name, effective_date: new Date().toISOString() });
  await audit({ firm: user.firm, actor: user, type: 'library.playbook.created', summary: `Added playbook "${b.name}" (${b.positions.length} positions)`, resourceType: 'playbook', resourceId: rec.id });
  return Response.json({ id: rec.id });
});
