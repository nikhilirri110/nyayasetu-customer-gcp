// POST /api/os/tokens/pair — one-time pairing code for the Word / Outlook add-ins (10 minutes).
import { audit, handle } from '@/lib/os/server';
import { issueCode } from '@/lib/os/tokens';
import { requireSession } from '../_session';

const MINUTES = 10;

export const POST = handle(async (req: Request) => {
  const { user } = await requireSession(req);
  const code = await issueCode(user.id, 'addin', {}, MINUTES);
  await audit({ firm: user.firm, actor: user, type: 'addin.pairing', summary: `${user.name} generated an add-in pairing code` });
  return Response.json({ code, expires: new Date(Date.now() + MINUTES * 60000).toISOString() });
});
