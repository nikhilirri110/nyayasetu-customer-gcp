// GET /api/os/firm/license: is the signed-in person's firm on license hold?
// Drives the banner; reading and export keep working on hold.
import { handle, requireUser } from '@/lib/os/server';
import { firmHold } from '@/lib/os/license-server';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const s = await firmHold(user.firm);
  return Response.json({ hold: s.hold, message: s.message });
});
