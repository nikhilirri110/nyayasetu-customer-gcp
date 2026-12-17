// POST /api/os/library/documents — upload firm templates / precedents.
// multipart: files[], kind, practice, summarize ('1' asks Nyaya Setu for a two-sentence summary).
import { requireUser, adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { extractText, isCurator, titleFromFilename } from '../_lib/server';

const KINDS = ['template', 'precedent', 'form', 'checklist', 'guidance', 'other'];

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const form = await req.formData();
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string');
  if (!files.length) throw new HttpError(400, 'No files');
  if (files.length > 20) throw new HttpError(400, 'Up to 20 files at a time');
  const kind = KINDS.includes(String(form.get('kind'))) ? String(form.get('kind')) : 'template';
  const practice = String(form.get('practice') || '').slice(0, 200);
  const summarize = form.get('summarize') === '1';
  const pb = await adminPb();
  const created: { id: string; title: string; summarized: boolean }[] = [];
  for (const f of files) {
    const { text } = await extractText(f);
    let summary = '';
    if (summarize) {
      try {
        const out = await quick<{ text: string }>('draft', user, {
          instruction: 'Summarise this document in two sentences for a library index (at most 45 words). Plain prose, no heading, no title.',
          context: text.slice(0, 60000),
        });
        summary = String(out.text || '').replace(/^#.*\n/, '').trim().slice(0, 1200);
      } catch { /* summary is optional; keep the upload */ }
    }
    const body = new FormData();
    const title = titleFromFilename(f.name);
    const fields: Record<string, string> = {
      firm: user.firm, title, kind, practice, filename: f.name, text, chars: String(text.length), summary,
      tags: '[]', uploaded_by: user.id, approved: isCurator(user) ? 'true' : 'false',
    };
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    body.append('file', f, f.name);
    const rec = await pb.collection('library_documents').create(body);
    created.push({ id: rec.id, title, summarized: !!summary });
  }
  await audit({ firm: user.firm, actor: user, type: 'library.document.added', summary: `Added ${created.length} library document(s): ${created.map((c) => c.title).join(', ').slice(0, 300)}`, resourceType: 'library_document', resourceId: created[0]?.id });
  return Response.json({ created });
});
