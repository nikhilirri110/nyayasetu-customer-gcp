// POST /api/os/data/exports { scope: 'matter', matter } | { scope: 'firm' }
// Start an export. A matter: a partner or admin on the team (or the
// responsible partner), not walled. The firm: a firm admin; matters the admin
// is walled from are left out. The engine builds the zip in the background,
// the page follows the record live and the requester gets an email.
import { z } from 'zod';
import { audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { exportRefusal } from '@/lib/os/data-exit';
import { exportView, loadMatter, queueExport } from '@/lib/os/data-exit-server';
import { terms } from '@/lib/os/country';

const Body = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('matter'), matter: z.string().regex(/^[a-z0-9]{1,30}$/) }),
  z.object({ scope: z.literal('firm') }),
]);

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, `Choose a ${terms().matter} or the whole firm`);
  const b = parsed.data;
  if (b.scope === 'matter') {
    const m = await loadMatter(b.matter);
    const refusal = exportRefusal(user, m);
    if (refusal) {
      if (refusal.includes('ethical wall')) await audit({ firm: user.firm, matter: m.id, actor: user, type: 'access.denied', summary: `${user.name} blocked by ethical wall (export)` });
      throw new HttpError(refusal === 'Matter not found' ? 404 : 403, refusal);
    }
    const rec = await queueExport({ firm: user.firm, scope: 'matter', matter: m.id, purpose: 'export', by: user });
    await audit({ firm: user.firm, matter: m.id, actor: user, type: 'data.export_requested', summary: `${user.name} started an export of the ${terms().matter}`, resourceType: 'data_export', resourceId: rec.id });
    return Response.json(exportView(rec), { status: 202 });
  }
  if (user.role !== 'admin') throw new HttpError(403, 'Only a firm admin can export the firm');
  const rec = await queueExport({ firm: user.firm, scope: 'firm', purpose: 'export', by: user });
  await audit({ firm: user.firm, actor: user, type: 'data.export_requested', summary: `${user.name} started an export of the whole firm`, resourceType: 'data_export', resourceId: rec.id });
  return Response.json(exportView(rec), { status: 202 });
});
