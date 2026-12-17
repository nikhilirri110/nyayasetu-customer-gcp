// POST /api/os/voice/gateway: the voice gateway's calls back into the app for a
// voice panel session. Signed with VOICE_SECRET like /api/os/phone/gateway. The
// user comes from the session ticket the app itself signed (ticket.u).
//   { action: 'memory', user }                       -> what Nyaya Setu remembers going into the session
//   { action: 'journal', user, ref, turns, asks }    -> the session ended: keep the conversation
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { verifyGateway } from '@/lib/os/phone/server';
import { memoryBrief, saveConversation } from '@/lib/os/conversations';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('memory'), user: z.string().min(1).max(40) }),
  z.object({ action: z.literal('journal'), user: z.string().min(1).max(40), ref: z.string().min(1).max(120), turns: z.array(z.unknown()).max(200).default([]), asks: z.array(z.unknown()).max(40).default([]) }),
]);

export const POST = handle(async (req: Request) => {
  const raw = await req.text();
  if (!verifyGateway(req, raw)) throw new HttpError(401, 'Unsigned');
  const b = Body.parse(JSON.parse(raw));
  const pb = await adminPb();
  const user = await pb.collection('users').getOne<any>(b.user).catch(() => null);
  if (!user || user.disabled || !user.firm) throw new HttpError(403, 'Account unavailable.');
  if (b.action === 'memory') return Response.json({ memory: await memoryBrief(user).catch(() => '') });
  await saveConversation(user, { channel: 'voice', ref: b.ref, turns: b.turns, asks: b.asks });
  return Response.json({ ok: true });
});
