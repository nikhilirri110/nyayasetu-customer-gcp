// POST /api/os/deadlines { matter, title, due, kind?, court?, all_day?, note? }
// A hearing or deadline added by a lawyer (confirmed from the start).
import { z } from 'zod';
import { audit, handle, HttpError, requireUser, teamMatter, adminPb } from '@/lib/os/server';

const Body = z.object({
  matter: z.string().min(1).max(30),
  title: z.string().trim().min(2).max(500),
  due: z.string().min(8).max(40),
  kind: z.enum(['hearing', 'filing', 'signing', 'closing', 'internal', 'regulatory', 'contractual', 'condition', 'other']).default('other'),
  court: z.string().max(500).optional().default(''),
  all_day: z.boolean().optional().default(false),
  note: z.string().max(2000).optional().default(''),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const m = await teamMatter(user, b.matter);
  const due = new Date(/^\d{4}-\d{2}-\d{2}$/.test(b.due) ? `${b.due}T12:00:00Z` : b.due);
  if (!Number.isFinite(due.getTime())) throw new HttpError(400, 'That date is not valid');
  const pb = await adminPb();
  const d = await pb.collection('deadlines').create({ matter: m.id, title: b.title, due: due.toISOString(), kind: b.kind, status: 'open', court: b.court, all_day: b.all_day || /^\d{4}-\d{2}-\d{2}$/.test(b.due), note: b.note, created_by_lisa: false, origin: 'manual', verified_by: user.id, verified_at: new Date().toISOString() });
  await audit({ firm: user.firm, matter: m.id, actor: user, type: 'deadlines.updated', summary: `${user.name} added ${b.kind === 'hearing' ? 'a hearing' : 'a date'}: ${b.title} (${due.toISOString().slice(0, 10)})`, resourceType: 'deadline', resourceId: d.id });
  return Response.json({ id: d.id });
});
