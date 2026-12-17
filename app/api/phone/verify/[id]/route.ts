// POST /api/phone/verify/:id: the number verification call was answered; read the code.
import { verificationAnswer } from '@/lib/os/phone/server';
import { plivoWebhook } from '@/lib/os/phone/webhook';

export const POST = plivoWebhook((_params, id) => verificationAnswer(id), 'hangup');
