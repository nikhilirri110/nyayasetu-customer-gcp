// /api/os/phone: the signed-in lawyer's phone line settings.
//   GET                                    -> { enabled, line, phone, pin, voiceOn, consent }
//   POST { action: 'call', phone }          -> the line calls the number and reads a 6-digit code
//   POST { action: 'confirm', id, code }    -> binds the number once the code matches
//   POST { action: 'pin', pin }             -> sets the phone PIN
//   DELETE                                  -> removes the number (and pending call backs)
import { z } from 'zod';
import { handle, requireUser } from '@/lib/os/server';
import { confirmVerification, phoneStatus, removePhone, setPin, startVerification } from '@/lib/os/phone/server';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('call'), phone: z.string().min(7).max(32), consent: z.literal(true) }),
  z.object({ action: z.literal('confirm'), id: z.string().regex(/^[a-z0-9]{15}$/), code: z.string().min(4).max(12) }),
  z.object({ action: z.literal('pin'), pin: z.string().min(1).max(12) }),
]);

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  return Response.json(await phoneStatus(user));
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  if (b.action === 'call') return Response.json(await startVerification(user, b.phone));
  if (b.action === 'confirm') return Response.json(await confirmVerification(user, b.id, b.code));
  await setPin(user, b.pin);
  return Response.json({ pin: true });
});

export const DELETE = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  await removePhone(user);
  return Response.json({ phone: null });
});
