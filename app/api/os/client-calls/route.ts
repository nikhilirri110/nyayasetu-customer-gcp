// POST /api/os/client-calls: the advocate taps "Call client" (the tap is the approval).
//   { matter, gaps: (gap id | {id, field?, question, question_client?, why?})[], conversation?,
//     client?, contact?, phone?, language?: 'te'|'hi'|'en'|'', notify?: 'push'|'call' }
//   -> { id, status: 'queued', scheduled_for, message }
// Nyaya Setu rings only a number saved on the matter's client or its contacts, in this
// site's country, inside calling hours (lib/os/phone/client-calls.ts).
import { z } from 'zod';
import { handle, jsonBody, requireUser } from '@/lib/os/server';
import { requestClientCall } from '@/lib/os/phone/client-calls';

const id = z.string().regex(/^[a-z0-9]{15}$/);
const Gap = z.union([
  z.string().min(1).max(60),
  z.object({ id: z.string().min(1).max(60), field: z.string().max(60).optional(), question: z.string().max(400).optional(), question_client: z.string().max(400).optional(), why: z.string().max(300).optional() }),
]);

const Body = z.object({
  matter: id,
  gaps: z.array(Gap).min(1).max(8),
  conversation: id.optional(),
  client: id.optional(),
  contact: id.optional(),
  phone: z.string().min(7).max(32).optional(),
  language: z.enum(['te', 'hi', 'en', '']).optional(),
  notify: z.enum(['push', 'call']).default('push'),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await jsonBody(req));
  return Response.json(await requestClientCall(user, b));
});
