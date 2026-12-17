// POST /api/os/matters/:id/drive { files: [{ id }] } -> { created, skipped }
// Copies files the lawyer picked in Google Drive into the matter as sources
// (Google Docs, Sheets and Slides exported to Word, Excel and PowerPoint).
// Nyaya Setu then reads them like any upload. Matter team only.
import { z } from 'zod';
import { handle, requireMatter } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';

const Body = z.object({ files: z.array(z.object({ id: z.string().min(5).max(200) })).min(1).max(25) });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, matter } = await requireMatter(req, id);
  const b = Body.parse(await req.json());
  return Response.json(await quick<{ created: string[]; skipped: string[] }>('drive_import', user, { matter: matter.id, files: b.files }));
});
