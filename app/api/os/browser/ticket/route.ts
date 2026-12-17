// POST /api/os/browser/ticket { matter? }: a 60-second ticket for the live view
// of a matter's browser (the lawyer must be on its team) or their own.
import { z } from 'zod';
import { handle, requireUser } from '@/lib/os/server';
import { BROWSER_WS_URL, assertBrowser, browserMatter, signBrowserTicket } from '@/lib/os/browser-server';

const Body = z.object({ matter: z.string().trim().max(40).optional().default('') });

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  await assertBrowser(user);
  const b = Body.parse(await req.json().catch(() => ({})));
  if (b.matter) await browserMatter(user, b.matter);
  return Response.json({ url: BROWSER_WS_URL, ticket: signBrowserTicket(user, b.matter || user.id) });
});
