// POST /api/os/library/documents/:id/draft {instruction, matter?} — Nyaya Setu drafts from a firm template.
import { z } from 'zod';
import { requireUser, requireMatter, adminPb, audit, handle } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { firmRecord } from '../../../_lib/server';

const Body = z.object({ instruction: z.string().trim().min(3).max(8000), matter: z.string().optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const b = Body.parse(await req.json());
  const { user } = b.matter ? await requireMatter(req, b.matter) : await requireUser(req);
  const pb = await adminPb();
  const d = await firmRecord<any>(pb, 'library_documents', id, user);
  const out = await quick<{ title: string; text: string; notes: string[] }>('draft', user, {
    instruction: b.instruction, template: String(d.text || '').slice(0, 150000), ...(b.matter ? { matter: b.matter } : {}), surface: 'library',
  });
  await audit({ firm: user.firm, matter: b.matter, actor: user, type: 'library.document.drafted', summary: `Drafted from "${d.title}"`, resourceType: 'library_document', resourceId: id, detail: { instruction: b.instruction.slice(0, 300) } });
  return Response.json({ title: out.title || d.title, text: out.text || '', notes: out.notes || [] });
});
