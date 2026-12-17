// POST /api/phone/client/:id/hangup: a call Nyaya Setu placed to a client ended (answered or not).
import { clientCallHangup } from '@/lib/os/phone/client-calls';
import { plivoWebhook } from '@/lib/os/phone/webhook';

export const POST = plivoWebhook(async (params, id) => { await clientCallHangup(id, params); return new Response(null, { status: 204 }); }, 'empty');
