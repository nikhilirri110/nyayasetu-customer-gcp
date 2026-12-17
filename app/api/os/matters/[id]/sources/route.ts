// POST /api/os/matters/:id/sources — add documents / emails to the matter record.
// multipart: files[] (+ optional folder, origin: upload | chat | intake). Nyaya Setu picks them up automatically:
// before the first plan they wait for "Index", after it they trigger "what changed".
import { requireMatter, audit, handle, HttpError } from '@/lib/os/server';
import { isSourceFile, MAX_SOURCE_BYTES, SOURCE_TYPES_LABEL } from '@/lib/os/file-types';

const ORIGINS = new Set(['upload', 'chat', 'intake']);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const form = await req.formData();
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string');
  if (!files.length) throw new HttpError(400, 'No files');
  const folder = String(form.get('folder') || 'uploads');
  const created: string[] = [];
  // Check every file before creating any, so a bad file never leaves half an upload.
  for (const f of files) {
    if (!isSourceFile(f.name)) throw new HttpError(400, `${f.name}: unsupported type. Use ${SOURCE_TYPES_LABEL}`);
    if (f.size > MAX_SOURCE_BYTES) throw new HttpError(400, `${f.name}: over 50 MB`);
  }
  const origin = ORIGINS.has(String(form.get('origin'))) ? String(form.get('origin')) : 'upload';
  for (const f of files) {
    const isEmail = /\.(eml|msg)$/i.test(f.name);
    const body = new FormData();
    const fields: Record<string, string> = {
      matter: matter.id, title: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      filename: f.name, folder: isEmail ? 'correspondence' : folder, kind: isEmail ? 'correspondence' : 'other', status: 'queued',
      origin: isEmail && origin !== 'chat' ? 'email' : origin, trust: 'untrusted', version: '1', version_no: '1',
      received_at: new Date().toISOString(), uploaded_by: user.id,
    };
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    body.append('file', f, f.name);
    const rec = await pb.collection('sources').create(body);
    created.push(rec.id);
  }
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'source.added', summary: `Added ${files.length} item(s): ${files.map((f) => f.name).join(', ').slice(0, 300)}`, resourceType: 'source', resourceId: created[0] });
  return Response.json({ created });
});
