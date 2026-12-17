// POST /api/os/matters/:id/hearing-notes { text, held_on?, hearing?, origin? } -> { note, job }
// Saves what happened in court (typed, or dictated and transcribed first) and
// asks Nyaya Setu to extract the outcome, next date, directions and tasks. Each
// becomes a proposed update the team approves; nothing changes on its own.
// Needs the firm's Hearing notes switch. Integration tokens may add notes
// (voice and phone), never approve them.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireMatter } from '@/lib/os/server';
import { queueJob } from '@/lib/os/jobs';
import { workflowOn } from '@/lib/os/workflow';
import { terms } from '@/lib/os/country';

const Body = z.object({
  text: z.string().trim().min(10).max(60000),
  held_on: z.string().max(40).optional().default(''),
  hearing: z.string().max(30).optional().default(''),
  origin: z.enum(['typed', 'dictated', 'voice', 'phone']).default('typed'),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const firm = await (await adminPb()).collection('firms').getOne(user.firm).catch(() => null);
  if (!workflowOn(firm, 'hearing_capture')) throw new HttpError(403, 'Hearing notes are turned off for this firm. An admin can turn them on in Admin, Model governance.');
  if (matter.status === 'archived') throw new HttpError(409, `This ${terms().matter} is archived`);
  const b = Body.parse(await req.json());
  if (b.hearing) {
    const h = await pb.collection('deadlines').getOne<any>(b.hearing).catch(() => null);
    if (!h || h.matter !== matter.id) throw new HttpError(400, `That hearing is not on this ${terms().matter}`);
  }
  const held = b.held_on ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(b.held_on) ? `${b.held_on}T12:00:00Z` : b.held_on) : new Date();
  if (!Number.isFinite(held.getTime())) throw new HttpError(400, 'That date is not valid');
  const note = await pb.collection('hearing_notes').create({ firm: user.firm, matter: matter.id, user: user.id, hearing: b.hearing, held_on: held.toISOString(), text: b.text, origin: b.origin, status: 'saved' });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'hearing.note_added', summary: `${user.name} added hearing notes for ${held.toISOString().slice(0, 10)}`, resourceType: 'hearing_note', resourceId: note.id });
  const job = await queueJob(user, 'hearing_extract', { matter: matter.id, ref: note.id });
  await pb.collection('hearing_notes').update(note.id, { status: 'extracting' });
  return Response.json({ note: note.id, job: job.id });
});
