// PATCH /api/os/clients/:id { phone?, language?: 'te'|'hi'|'en'|'', email? }
//   -> { id, phone, language, email }
// The client's contact details from the matter overview. Partners and admins, or
// anyone on one of the client's matters. Phone numbers are saved in E.164 for
// this site's country ("98480 12345" on the India site is +919848012345).
import { z } from 'zod';
import { handle, jsonBody, requireUser } from '@/lib/os/server';
import { updateClientDetails } from '@/lib/os/phone/client-calls';

const Body = z.object({
  phone: z.string().max(32).optional(),
  language: z.enum(['te', 'hi', 'en', '']).optional(),
  email: z.union([z.literal(''), z.string().trim().email().max(200)]).optional(),
});

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  return Response.json(await updateClientDetails(user, id, Body.parse(await jsonBody(req))));
});
