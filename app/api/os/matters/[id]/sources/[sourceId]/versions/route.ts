// POST /api/os/matters/:id/sources/:sourceId/versions: save an edited copy of a
// document as its next version. The earlier version is never overwritten.
// multipart: file (.docx). Nyaya Setu indexes it without starting a review run.
import { requireMatter, audit, handle, HttpError } from '@/lib/os/server';
import { MAX_SOURCE_BYTES } from '@/lib/os/file-types';
import { terms } from '@/lib/os/country';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string; sourceId: string }> }) => {
  const { id, sourceId } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const prev = await pb.collection('sources').getOne<any>(sourceId).catch(() => null);
  if (!prev || prev.matter !== matter.id) throw new HttpError(404, `Document not found in this ${terms().matter}`);
  const newer = await pb.collection('sources').getList(1, 1, { filter: pb.filter('supersedes = {:s}', { s: prev.id }) });
  if (newer.items.length) throw new HttpError(409, 'A newer version of this document already exists. Open the latest version to edit it.');
  const form = await req.formData();
  const file = form.get('file');
  if (!file || typeof file === 'string') throw new HttpError(400, 'No file');
  if (!/\.docx$/i.test(file.name)) throw new HttpError(400, 'Edited versions are saved as Word (.docx)');
  if (file.size > MAX_SOURCE_BYTES) throw new HttpError(400, `${file.name}: over 50 MB`);
  const next = Math.max(1, Number(prev.version_no) || Number.parseInt(prev.version, 10) || 1) + 1;
  const body = new FormData();
  const fields: Record<string, string> = {
    matter: matter.id, title: prev.title, filename: file.name, folder: prev.folder || 'uploads', kind: prev.kind || 'other',
    doc_type: prev.doc_type || '', counterparty: prev.counterparty || '', status: 'queued', origin: 'edited',
    trust: prev.trust || 'untrusted', version: String(next), version_no: String(next), supersedes: prev.id,
    received_at: new Date().toISOString(), uploaded_by: user.id,
  };
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  body.append('file', file, file.name);
  const rec = await pb.collection('sources').create(body);
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'source.edited', summary: `Edited ${prev.title} in the browser and saved it as version ${next}`, resourceType: 'source', resourceId: rec.id, detail: { supersedes: prev.id } });
  return Response.json({ id: rec.id, version: next });
});
