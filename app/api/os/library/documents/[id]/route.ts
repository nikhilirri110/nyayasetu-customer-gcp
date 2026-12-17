// PATCH  /api/os/library/documents/:id {title?, kind?, practice?, summary?, approved?}
// DELETE /api/os/library/documents/:id — curators only.
import { z } from 'zod';
import { requireUser, adminPb, audit, handle } from '@/lib/os/server';
import { CURATORS, firmRecord, requireRole } from '../../_lib/server';

const Patch = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  kind: z.enum(['template', 'precedent', 'form', 'checklist', 'guidance', 'other']).optional(),
  practice: z.string().max(200).optional(),
  summary: z.string().max(4000).optional(),
  approved: z.boolean().optional(),
});

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Patch.parse(await req.json());
  const pb = await adminPb();
  const d = await firmRecord<any>(pb, 'library_documents', id, user);
  if (b.approved !== undefined) requireRole(user, CURATORS, 'Approving a library document');
  else if (d.uploaded_by !== user.id) requireRole(user, CURATORS, 'Editing another lawyer’s document');
  await pb.collection('library_documents').update(id, b);
  const type = b.approved === true ? 'library.document.approved' : b.approved === false ? 'library.document.unapproved' : 'library.document.updated';
  await audit({ firm: user.firm, actor: user, type, summary: `${type.split('.').pop()!.replace(/^\w/, (c) => c.toUpperCase())} "${b.title || d.title}"`, resourceType: 'library_document', resourceId: id });
  return Response.json({ ok: true });
});

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  requireRole(user, CURATORS, 'Deleting a library document');
  const pb = await adminPb();
  const d = await firmRecord<any>(pb, 'library_documents', id, user);
  await pb.collection('library_documents').delete(id);
  await audit({ firm: user.firm, actor: user, type: 'library.document.deleted', summary: `Deleted "${d.title}"`, resourceType: 'library_document', resourceId: id });
  return Response.json({ ok: true });
});
