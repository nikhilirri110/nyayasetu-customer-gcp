// POST /api/os/library/extract — multipart `file` → its plain text (import previews).
import { requireUser, handle, HttpError } from '@/lib/os/server';
import { extractText } from '../_lib/server';

export const POST = handle(async (req: Request) => {
  await requireUser(req);
  const form = await req.formData();
  const file = form.get('file');
  if (!file || typeof file === 'string') throw new HttpError(400, 'No file');
  const { text, pages } = await extractText(file);
  return Response.json({ text, pages, chars: text.length, filename: file.name });
});
