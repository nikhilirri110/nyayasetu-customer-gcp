// POST /api/os/firm/causelist { names[] } -> { names }
// Names the firm appears under on High Court cause lists beyond its own people's
// profiles (senior counsel and the like). The engine matches them against the
// advocates on each list: the matter's team hears of a hit on a known matter,
// the firm's partners otherwise. Administrators only; audited.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { validCauselistName } from '@/lib/os/causelist';

const Body = z.object({ names: z.array(z.string().trim().max(120)).max(30, 'At most 30 names') }).strict();

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (user.role !== 'admin') throw new HttpError(403, 'Only an administrator can change the firm\'s cause-list names');
  const b = Body.parse(await req.json());
  const names: string[] = [];
  for (const raw of b.names) {
    const n = raw.replace(/\s+/g, ' ');
    if (!n) continue;
    if (!validCauselistName(n)) throw new HttpError(400, `"${n.slice(0, 60)}" does not look like a name. Write it as the cause list prints it, for example S. Ganesh Rao.`);
    if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
  }
  const pb = await adminPb();
  await pb.collection('firms').update(user.firm, { causelist_names: names });
  await audit({ firm: user.firm, actor: user, type: 'firm.causelist_names', summary: `${user.name} set the firm's names on cause lists (${names.length} name${names.length === 1 ? '' : 's'})`, resourceType: 'firm', resourceId: user.firm });
  return Response.json({ names });
});
