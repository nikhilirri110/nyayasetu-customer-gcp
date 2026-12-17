// POST /api/os/leads/:id { action: reject | info_requested | converted | reopen, matter?, note? }
// A lead never becomes a matter by itself: "converted" is recorded after the
// lawyer submits the new-matter wizard (opened from the lead, prefilled).
// The lead's owner, or a partner or admin of the firm.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser, teamMatter } from '@/lib/os/server';
import type { LeadRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const Body = z.object({ action: z.enum(['reject', 'info_requested', 'converted', 'reopen']), matter: z.string().max(30).optional(), note: z.string().max(4000).optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const lead = await pb.collection('leads').getOne<LeadRecord>(id).catch(() => null);
  if (!lead || lead.firm !== user.firm || (lead.user !== user.id && !['partner', 'admin'].includes(user.role))) throw new HttpError(404, 'Lead not found');
  const patch: Record<string, unknown> = { ...(b.note !== undefined ? { note: b.note } : {}) };
  if (b.action === 'converted') {
    if (!b.matter) throw new HttpError(400, `Which ${terms().matter}?`);
    await teamMatter(user, b.matter);
    patch.status = 'converted'; patch.converted_matter = b.matter;
    if (lead.inbox_item) await pb.collection('inbox_items').update(lead.inbox_item, { matter: b.matter, status: 'reviewed', triaged_by: 'lawyer' }).catch(() => {});
  } else patch.status = b.action === 'reopen' ? 'new' : b.action;
  if (b.action === 'reject' && lead.inbox_item) await pb.collection('inbox_items').update(lead.inbox_item, { status: 'rejected' }).catch(() => {});
  await pb.collection('leads').update(lead.id, patch);
  await audit({ firm: user.firm, matter: b.action === 'converted' ? b.matter : undefined, actor: user, type: `lead.${b.action}`, summary: `${user.name} marked a lead (${lead.email || lead.name}) ${b.action === 'info_requested' ? 'as waiting for information' : b.action === 'reopen' ? 'as open again' : b.action}`, resourceType: 'lead', resourceId: lead.id });
  return Response.json({ ok: true });
});
