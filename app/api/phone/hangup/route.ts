// POST /api/phone/hangup: an inbound call ended.
import { hangupHook } from '@/lib/os/phone/server';
import { plivoWebhook } from '@/lib/os/phone/webhook';

export const POST = plivoWebhook(async (params) => { await hangupHook(params); return new Response(null, { status: 204 }); }, 'empty');
