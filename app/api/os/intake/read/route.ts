// POST /api/os/intake/read: the text of a document dropped into intake
// (engagement letter, complaint, email, notes). Read by the engine;
// scans and photos are read natively by the model. The file itself is uploaded to the matter only when it opens.
import { handle, HttpError } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { isSourceFile, MAX_SOURCE_BYTES, SOURCE_TYPES_LABEL } from '@/lib/os/file-types';
import { requireIntakeUser } from '../_shared';

export const maxDuration = 300;

export const POST = handle(async (req: Request) => {
  const { user } = await requireIntakeUser(req);
  const form = await req.formData();
  const file = form.get('file');
  if (!file || typeof file === 'string') throw new HttpError(400, 'No file');
  if (!isSourceFile(file.name)) throw new HttpError(400, `${file.name}: unsupported type. Use ${SOURCE_TYPES_LABEL}`);
  if (file.size > MAX_SOURCE_BYTES) throw new HttpError(413, `${file.name}: over 50 MB`);
  const data = Buffer.from(await file.arrayBuffer()).toString('base64');
  return Response.json(await quick('read', user, { name: file.name, data }));
});
