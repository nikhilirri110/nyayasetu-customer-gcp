// POST /api/os/briefs { kind?: morning | evening | on_demand } -> the brief, written now.
// GET  /api/os/briefs/settings and PUT live in ./settings.
// Needs the firm's Daily brief switch. Built from the lawyer's own data; one
// short model call (engine/src/workflow/brief.ts).
import { z } from 'zod';
import { adminPb, handle, HttpError, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { workflowOn } from '@/lib/os/workflow';

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = z.object({ kind: z.enum(['morning', 'evening', 'on_demand']).default('on_demand') }).parse(await req.json().catch(() => ({})));
  const firm = await (await adminPb()).collection('firms').getOne(user.firm).catch(() => null);
  if (!workflowOn(firm, 'daily_brief')) throw new HttpError(403, 'The daily brief is turned off for this firm. An admin can turn it on in Admin, Model governance.');
  return Response.json(await quick('brief_now', user, { kind: b.kind }));
});
