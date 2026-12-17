// POST /api/os/matters — open a new matter (the new-matter flow, plan §6.6).
// Also takes the India pilot's court_code, case_numbers, client_phone and
// client_language (lib/os/matter-open.ts).
import { handle, HttpError, jsonBody, requireUser } from '@/lib/os/server';
import { openMatter, OpenMatterBody } from '@/lib/os/matter-open';
import { terms } from '@/lib/os/country';

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (!['partner', 'associate', 'admin'].includes(user.role)) throw new HttpError(403, `Only lawyers and admins can open ${terms().matters}`);
  const { id } = await openMatter(user, OpenMatterBody.parse(await jsonBody(req)));
  return Response.json({ id });
});
