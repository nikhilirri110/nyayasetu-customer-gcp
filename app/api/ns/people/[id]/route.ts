// PATCH /api/ns/people/:id (console only): deactivate or reactivate a person.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { CONSOLE_ACTOR, requireConsoleKey } from '../../_lib';

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  requireConsoleKey(req);
  const { id } = await ctx.params;
  const b = z.object({ disabled: z.boolean() }).parse(await req.json().catch(() => ({})));
  const pb = await adminPb();
  const user = await pb.collection('users').getOne<any>(id).catch(() => null);
  if (!user || !user.firm) throw new HttpError(404, 'No such person');
  await pb.collection('users').update(id, { disabled: b.disabled });
  await audit({ firm: user.firm, ...CONSOLE_ACTOR, type: b.disabled ? 'people.deactivated' : 'people.reactivated', summary: `Nyaya Setu ${b.disabled ? 'deactivated' : 'reactivated'} ${user.name}`, resourceType: 'user', resourceId: id });
  return Response.json({ ok: true });
});
