// POST /api/os/matters/:id/notes  multipart: kind (note|hearing|idea), title?, body (Markdown), pinned?, files[]
//   -> { id, files: [{ name, stored }] }
// A case note (round 2 spec 7). The body refers to its files as
// `attachment:<filename>`; the reply says what each upload is stored as and
// the saved body already points at those names. Files: what the matter
// accepts, 50 MB each. List and read notes through PocketBase (matter_notes:
// the matter team; deleted notes are hidden). Anyone on the matter team.
import { audit, handle, HttpError, requireMatter } from '@/lib/os/server';
import { checkFiles, createNote, formFiles, NOTE_KINDS, syncNoteEvent, type NoteKind } from '@/lib/os/notes';
import { terms } from '@/lib/os/country';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  if (matter.status === 'archived') throw new HttpError(409, `This ${terms().matter} is archived`);
  const form = await req.formData().catch(() => { throw new HttpError(400, 'Send the note as a form (multipart)'); });
  const kind = String(form.get('kind') || 'note') as NoteKind;
  if (!NOTE_KINDS.includes(kind)) throw new HttpError(400, 'Choose note, hearing or idea');
  // Multipart turns line breaks into CRLF: Markdown is stored with plain \n.
  const body = String(form.get('body') ?? '').replace(/\r\n?/g, '\n');
  const title = String(form.get('title') ?? '').trim().slice(0, 300);
  const files = formFiles(form, 'files');
  if (!body.trim() && !files.length) throw new HttpError(400, 'Write the note or attach a file');
  checkFiles(files);
  const pinned = ['true', '1', 'on'].includes(String(form.get('pinned') || '').toLowerCase());
  const { note, files: stored } = await createNote(pb, { firm: matter.firm, matter: matter.id, author: user.id, kind, title, body, files, pinned });
  if (pinned) await syncNoteEvent(pb, note, user.id, true);
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'note.added', summary: `${user.name} added a ${kind === 'idea' ? 'research idea' : kind === 'hearing' ? 'hearing note' : 'note'}${files.length ? ` with ${files.length} file${files.length === 1 ? '' : 's'}` : ''}`, resourceType: 'matter_note', resourceId: note.id });
  return Response.json({ id: note.id, files: stored });
});
