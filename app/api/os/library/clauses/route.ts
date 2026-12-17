// POST /api/os/library/clauses — add a firm clause. Curators' clauses are approved on save.
import { z } from 'zod';
import { requireUser, adminPb, audit, handle } from '@/lib/os/server';
import { isCurator } from '../_lib/server';

const Body = z.object({
  title: z.string().trim().min(1).max(500),
  category: z.string().max(200).default(''),
  jurisdiction: z.string().max(200).default('General'),
  position: z.enum(['favorable', 'balanced', 'concessive', 'fallback']).default('balanced'),
  body: z.string().trim().min(1).max(100000),
  guidance: z.string().max(20000).default(''),
  tags: z.array(z.string().max(100)).max(50).default([]),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const rec = await pb.collection('clauses').create({
    ...b, firm: user.firm, variants: [], source: `Added by ${user.name}`, approved: isCurator(user), usage_count: 0, created_by: user.id,
  });
  await audit({ firm: user.firm, actor: user, type: 'library.clause.created', summary: `Added clause "${b.title}"`, resourceType: 'clause', resourceId: rec.id });
  return Response.json({ id: rec.id });
});
