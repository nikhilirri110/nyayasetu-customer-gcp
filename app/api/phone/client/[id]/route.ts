// POST /api/phone/client/:id: a client Nyaya Setu called picked up; stream to the gateway.
import { answerClientCall } from '@/lib/os/phone/client-calls';
import { plivoWebhook } from '@/lib/os/phone/webhook';

export const POST = plivoWebhook((params, id) => answerClientCall(id, params), 'hangup');
