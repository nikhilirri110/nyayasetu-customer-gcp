// POST /api/os/voice/session: a 60-second ticket for the voice gateway.
import { z } from 'zod';
import { adminPb, audit, handle, requireUser } from '@/lib/os/server';
import { VOICE_WS_URL, assertVoiceFirm, signVoiceTicket } from '@/lib/os/voice-server';
import { VOICE_LANGUAGES } from '@/lib/os/voice-tools';
import type { FirmRecord } from '@/lib/os/types';
import { assertAiAllowed } from '@/lib/os/license-server';

const Body = z.object({
  language: z.enum(Object.keys(VOICE_LANGUAGES) as [string, ...string[]]).default('auto'),
  page: z.string().max(120).default('Today'),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const firm = await (await adminPb()).collection('firms').getOne<FirmRecord>(user.firm);
  assertVoiceFirm(firm);
  await assertAiAllowed(user.firm);
  const b = Body.parse(await req.json().catch(() => ({})));
  await audit({ firm: user.firm, actor: user, type: 'voice.session', summary: `${user.name} started a Nyaya Setu voice session`, detail: { language: b.language } });
  return Response.json({ url: VOICE_WS_URL, ticket: signVoiceTicket(user, firm.name, b.language, b.page) });
});
