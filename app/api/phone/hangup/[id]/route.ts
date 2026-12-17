// POST /api/phone/hangup/:id: a call the line placed (call back or verification code) ended.
import { hangupHook } from '@/lib/os/phone/server';
import { plivoWebhook } from '@/lib/os/phone/webhook';

export const POST = plivoWebhook(async (params, id) => { await hangupHook(params, /^[a-z0-9]{15}$/.test(id) ? id : undefined); return new Response(null, { status: 204 }); }, 'empty');
