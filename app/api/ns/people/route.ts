// GET/POST /api/ns/people (console only): the firm's people, and inviting one
// more within the license's seats.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { assertEmailFree, seatsInUse } from '@/lib/os/platform';
import { normaliseLicense } from '@/lib/os/license';
import { emailAccountLink, issueAccountLink, linkOrigin, ROLES } from '../../os/people/_lib';
import { CONSOLE_ACTOR, CONSOLE_USER, requireConsoleKey, seatsLeft } from '../_lib';

const Body = z.object({ name: z.string().trim().min(1).max(300), email: z.string().trim().toLowerCase().email().max(300), role: z.enum(ROLES) });

async function theFirm() {
  const pb = await adminPb();
  const firm = (await pb.collection('firms').getList<any>(1, 1, { sort: 'created' })).items[0];
  if (!firm) throw new HttpError(409, 'Set up the firm first');
  return { pb, firm };
}

export const GET = handle(async (req: Request) => {
  requireConsoleKey(req);
  const { pb, firm } = await theFirm();
  const people = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm.id }), fields: 'id,name,email,role,disabled,created', sort: 'name' });
  const invites = await pb.collection('invites').getFullList<any>({ filter: pb.filter('firm = {:f} && kind = "invite" && used = false && revoked = false && expires > @now', { f: firm.id }), fields: 'id,name,email,role,expires' });
  return Response.json({ people, invites });
});

export const POST = handle(async (req: Request) => {
  requireConsoleKey(req);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the person');
  const p = parsed.data;
  const { firm } = await theFirm();
  const used = await seatsInUse(firm.id);
  const license = normaliseLicense(firm.settings?.license || { seats: firm.seats || 5 });
  if (seatsLeft(license, used.active, used.invited) < 1) throw new HttpError(409, `${firm.name} has used all ${license.seats} seats (${used.active} people, ${used.invited} open invitations). Raise the seats first.`);
  await assertEmailFree(p.email, firm.id);
  const { code, expires } = await issueAccountLink({ firm: firm.id, kind: 'invite', email: p.email, name: p.name, role: p.role, by: CONSOLE_USER, hours: 24 * 7 });
  const link = `${linkOrigin(req)}/invite/${code}`;
  const mail = await emailAccountLink({ kind: 'invite', email: p.email, name: p.name, role: p.role, firmName: firm.name, link, expires, sentBy: 'CouncilGPT' });
  await audit({ firm: firm.id, ...CONSOLE_ACTOR, type: 'people.invited', summary: `Nyaya Setu invited ${p.name} <${p.email}> as ${p.role}`, resourceType: 'firm', resourceId: firm.id });
  return Response.json({ email: p.email, link, expires, emailed: mail.sent });
});
