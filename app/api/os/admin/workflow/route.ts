// GET /api/os/admin/workflow: the engine's live zero-data-retention check, the
// decision model in use and where OpenRouter money went (Admin, Model
// governance). Admins, partners and knowledge lawyers. Never fails the page:
// when the engine cannot answer, { error }.
import { handle, HttpError, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (!['admin', 'partner', 'knowledge'].includes(user.role)) throw new HttpError(403, 'Admins, partners and knowledge lawyers only');
  try {
    return Response.json(await quick('workflow_status', user, {}));
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Nyaya Setu is unavailable').slice(0, 200) });
  }
});
