// POST /api/os/library/playbooks/import — multipart `file` (or JSON {text}) →
// Nyaya Setu reads the positions for the lawyer to review. Nothing is saved here.
import { requireUser, audit, handle, HttpError } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { extractText, titleFromFilename } from '../../_lib/server';

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  let text = '';
  let filename = '';
  if ((req.headers.get('content-type') || '').includes('multipart/form-data')) {
    const form = await req.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') throw new HttpError(400, 'No file');
    filename = file.name;
    text = (await extractText(file)).text;
  } else {
    text = String((await req.json())?.text || '').trim();
  }
  if (text.length < 200) throw new HttpError(400, 'Too little text to read positions from');
  const out = await quick<{ name: string; practice: string; positions: any[] }>('playbook', user, { text: text.slice(0, 200000) });
  await audit({
    firm: user.firm, actor: user, type: 'library.playbook.extracted',
    summary: `Nyaya Setu read ${out.positions?.length || 0} positions from ${filename || 'pasted text'}`, detail: { chars: text.length },
  });
  return Response.json({
    name: out.name || titleFromFilename(filename) || 'Imported playbook', practice: out.practice || '',
    positions: out.positions || [], content: text, chars: text.length,
  });
});
