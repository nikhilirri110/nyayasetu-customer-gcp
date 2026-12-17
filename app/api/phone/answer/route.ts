// POST /api/phone/answer: Plivo asks, before answering, what to do with an inbound call.
import { answerInbound } from '@/lib/os/phone/server';
import { plivoWebhook } from '@/lib/os/phone/webhook';

export const POST = plivoWebhook((params) => answerInbound(params));
