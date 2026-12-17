// POST /api/os/profile/causelist { names[], enrolment_no } -> { names, enrolment_no }
// The lawyer's own "Name on cause lists" (one or more spellings, as the High
// Court prints them) and bar enrolment number. The engine matches these names
// against the advocates on each day's list (engine/src/causelist/normalise.ts).
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { validCauselistName } from '@/lib/os/causelist';

const Body = z.object({
  names: z.array(z.string().trim().max(120)).max(10, 'At most 10 names'),
  enrolment_no: z.string().trim().max(40).optional().default(''),
}).strict();

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const names: string[] = [];
  for (const raw of b.names) {
    const n = raw.replace(/\s+/g, ' ');
    if (!n) continue;
    if (!validCauselistName(n)) throw new HttpError(400, `"${n.slice(0, 60)}" does not look like a name. Write it as the cause list prints it, for example K. Rama Rao.`);
    if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
  }
  const enrolment = b.enrolment_no.toUpperCase();
  if (enrolment && !/^[A-Z0-9][A-Z0-9 ./-]{1,39}$/.test(enrolment)) throw new HttpError(400, 'Enter the enrolment number as on your bar council card, for example TS/1234/2015');
  const pb = await adminPb();
  await pb.collection('users').update(user.id, { causelist_names: names, enrolment_no: enrolment });
  await audit({ firm: user.firm, actor: user, type: 'user.causelist_names', summary: `${user.name} set their name on cause lists (${names.length} spelling${names.length === 1 ? '' : 's'})`, resourceType: 'user', resourceId: user.id });
  return Response.json({ names, enrolment_no: enrolment });
});
