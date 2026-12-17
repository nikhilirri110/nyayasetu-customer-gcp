// POST /api/os/matters/:id/notes/:nid  multipart (or JSON without files):
//   action: 'update' | 'pin' | 'unpin' | 'delete'
//   update: title?, body?, files[] (added), remove[] (stored names to drop)
//   -> { ok, files?: [{ name, stored }] }
// Anyone on the matter team may edit and pin; deleting is for the note's
// author, a partner or an admin, and is soft (deleted_at: hidden, kept).
// A pinned note is on the case journey.
import { audit, handle, HttpError, requireMatter } from '@/lib/os/server';
import { checkFiles, formFiles, syncNoteEvent, updateNote } from '@/lib/os/notes';
import type { MatterNoteRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

async function readBody(req: Request): Promise<{ get: (k: string) => string | null; getAll: (k: string) => string[]; files: File[] }> {
  const type = req.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    const j: any = await req.json().catch(() => { throw new HttpError(400, 'The request body is not valid JSON'); });
    const val = (k: string) => (j?.[k] === undefined || j?.[k] === null ? null : String(j[k]));
    return { get: val, getAll: (k) => (Array.isArray(j?.[k]) ? j[k].map(String) : j?.[k] != null ? [String(j[k])] : []), files: [] };
  }
  const form = await req.formData().catch(() => { throw new HttpError(400, 'Send the change as a form (multipart) or JSON'); });
  return { get: (k) => (form.has(k) ? String(form.get(k)).replace(/\r\n?/g, '\n') : null), getAll: (k) => form.getAll(k).filter((x): x is string => typeof x === 'string'), files: formFiles(form, 'files') };
}

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string; nid: string }> }) => {
  const { id, nid } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  if (matter.status === 'archived') throw new HttpError(409, `This ${terms().matter} is archived`);
  const note = /^[a-z0-9]{1,30}$/.test(nid) ? await pb.collection('matter_notes').getOne<MatterNoteRecord>(nid).catch(() => null) : null;
  if (!note || note.matter !== matter.id || note.deleted_at) throw new HttpError(404, `That note is not on this ${terms().matter}`);
  const b = await readBody(req);
  const action = b.get('action') || 'update';

  switch (action) {
    case 'update': {
      const title = b.get('title');
      const body = b.get('body');
      const remove = b.getAll('remove');
      if (title === null && body === null && !b.files.length && !remove.length) throw new HttpError(400, 'Nothing to change');
      checkFiles(b.files, { audio: note.kind === 'hearing' });
      const r = await updateNote(pb, note, user.id, { title: title ?? undefined, body: body ?? undefined, add: b.files, remove });
      if (r.note.pinned) await syncNoteEvent(pb, r.note, user.id, true);
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'note.edited', summary: `${user.name} edited a note${b.files.length ? ` (+${b.files.length} file${b.files.length === 1 ? '' : 's'})` : ''}${remove.length ? ` (-${remove.length})` : ''}`, resourceType: 'matter_note', resourceId: note.id });
      return Response.json({ ok: true, files: r.files });
    }
    case 'pin':
    case 'unpin': {
      const on = action === 'pin';
      const next = await pb.collection('matter_notes').update<MatterNoteRecord>(note.id, { pinned: on, updated_by: user.id });
      await syncNoteEvent(pb, next, user.id, on);
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: on ? 'note.pinned' : 'note.unpinned', summary: `${user.name} ${on ? 'pinned a note to' : 'unpinned a note from'} the case journey`, resourceType: 'matter_note', resourceId: note.id });
      return Response.json({ ok: true });
    }
    case 'delete': {
      if (note.author !== user.id && !['partner', 'admin'].includes(user.role)) throw new HttpError(403, 'Only the author, a partner or an admin can delete this note');
      const next = await pb.collection('matter_notes').update<MatterNoteRecord>(note.id, { deleted_at: new Date().toISOString(), deleted_by: user.id });
      if (note.pinned) await syncNoteEvent(pb, next, user.id, false);
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'note.deleted', summary: `${user.name} deleted a note (kept for the record)`, resourceType: 'matter_note', resourceId: note.id });
      return Response.json({ ok: true });
    }
    default:
      throw new HttpError(400, 'Choose update, pin, unpin or delete');
  }
});
