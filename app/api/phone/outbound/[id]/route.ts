// POST /api/phone/outbound/:id: a call back the line placed was answered.
import { answerCallback } from '@/lib/os/phone/server';
import { plivoWebhook } from '@/lib/os/phone/webhook';

export const POST = plivoWebhook((params, id) => answerCallback(id, params), 'hangup');
