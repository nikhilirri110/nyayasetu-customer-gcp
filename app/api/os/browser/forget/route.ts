// POST /api/os/browser/forget { matter? }: close a browser and erase its saved
// session, signing out of every site it was logged into. A matter's browser
// (anyone on its team) or the lawyer's own.
import { z } from 'zod';
import { audit, handle, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { assertBrowser, browserMatter } from '@/lib/os/browser-server';
import { terms } from '@/lib/os/country';

const Body = z.object({ matter: z.string().trim().max(40).optional().default('') });

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  await assertBrowser(user);
  const b = Body.parse(await req.json().catch(() => ({})));
  if (b.matter) await browserMatter(user, b.matter);
  await quick('browse_forget', user, { matter: b.matter || undefined });
  await audit({ firm: user.firm, matter: b.matter || undefined, actor: user, type: 'browser.forgot', summary: `${user.name} cleared ${b.matter ? `the ${terms().matter}'s` : 'their'} browser and its sign-ins` });
  return Response.json({ ok: true });
});
