// POST /api/os/library/docx {title, text} → .docx download of a draft.
import { z } from 'zod';
import { requireUser, handle } from '@/lib/os/server';
import { textToDocx } from '../_lib/docx';

const Body = z.object({ title: z.string().trim().min(1).max(300), text: z.string().min(1).max(1000000) });

export const POST = handle(async (req: Request) => {
  await requireUser(req);
  const b = Body.parse(await req.json());
  const buf = await textToDocx(b.title, b.text);
  const name = b.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'Draft';
  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${name}.docx"`,
    },
  });
});
