// POST /api/os/phone/gateway: the voice gateway's calls back into the app during
// a phone call. Signed with VOICE_SECRET (x-gateway-ts, x-gateway-sig over the
// body). Every action is tied to a live admitted call; the caller's identity
// comes from that call's row, never from the gateway or the model.
//   { action: 'start', call }                      -> who is calling, call back context, time limit, memory
//   { action: 'tool', call, name, args }            -> run one phone tool as the caller
//   { action: 'ended', call, modelUsd, reason, turns?, asks? } -> stream closed: record the cost and the conversation
//   { action: 'late_answer', call, question, answer, matter? } -> Nyaya Setu answered after the caller hung up:
//                                                     keep it and call them back with it
//   { action: 'hangup', call }                      -> end the call at the carrier
// A call Nyaya Setu placed to a client (phone_calls.callback "client:<id>") gets the
// client-call persona and tools instead (lib/os/phone/client-calls.ts); the
// lawyer's tools, memory and matter data are never reachable from it.
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { serverCountry } from '@/lib/os/country';
import { hangupCall, liveCall, recordEnded, scheduleCallback, verifyGateway } from '@/lib/os/phone/server';
import { memoryBrief, recordLateAnswer, saveConversation } from '@/lib/os/conversations';
import { forgetCall, runPhoneTool } from '@/lib/os/phone/tools';
import { clientCallEnded, clientCallStart, runClientCallTool } from '@/lib/os/phone/client-calls';
import { clientCallIdOf } from '@/lib/os/phone/client-call-logic';
import { phoneStart } from '@/lib/os/phone-tools';
import type { FirmRecord } from '@/lib/os/types';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), call: z.string().min(1).max(80) }),
  z.object({ action: z.literal('tool'), call: z.string().min(1).max(80), name: z.string().max(60), args: z.record(z.string(), z.unknown()).default({}) }),
  z.object({ action: z.literal('ended'), call: z.string().min(1).max(80), modelUsd: z.number().min(0).max(100), reason: z.string().max(80).default(''), turns: z.array(z.unknown()).max(200).optional(), asks: z.array(z.unknown()).max(40).optional() }),
  z.object({ action: z.literal('late_answer'), call: z.string().min(1).max(80), question: z.string().min(1).max(4000), answer: z.string().max(20000), matter: z.string().max(200).optional(), failed: z.boolean().optional() }),
  z.object({ action: z.literal('hangup'), call: z.string().min(1).max(80) }),
]);

export const POST = handle(async (req: Request) => {
  const raw = await req.text();
  if (!verifyGateway(req, raw)) throw new HttpError(401, 'Unsigned');
  const b = Body.parse(JSON.parse(raw));

  if (b.action === 'hangup') {
    await hangupCall(b.call);
    return Response.json({ ok: true });
  }
  if (b.action === 'late_answer') {
    // The call has ended, so it is not live any more: find it by id, never by anything the model said.
    const pb = await adminPb();
    const row = await pb.collection('phone_calls').getFirstListItem<any>(pb.filter('call_uuid = {:c} && decision = "admitted"', { c: b.call })).catch(() => null);
    if (!row?.user || clientCallIdOf(row)) throw new HttpError(404, 'No such call.');
    const user = await pb.collection('users').getOne<any>(row.user).catch(() => null);
    if (!user || user.disabled) throw new HttpError(403, 'Account unavailable.');
    await recordLateAnswer(user, b.call, { question: b.question, matter: b.matter, status: b.failed ? 'failed' : 'answered', answer: b.answer, at: new Date().toISOString() });
    if (b.failed || !b.answer.trim()) return Response.json({ ok: true, callback: false });
    const r = await scheduleCallback(user, 0, `the answer to: ${b.question.slice(0, 200)}`, b.answer);
    return Response.json({ ok: true, callback: r.status !== 'error', message: r.message });
  }
  const { call, user, pb } = await liveCall(b.call, { settledClientCall: b.action === 'ended' });

  if (clientCallIdOf(call)) {
    if (b.action === 'start') return Response.json(await clientCallStart(call, user));
    if (b.action === 'tool') return Response.json(await runClientCallTool(call, user, b.name, b.args));
    await clientCallEnded(call, user, b);
    return Response.json({ ok: true });
  }

  if (b.action === 'start') {
    // A locked inbound call (spoofable caller ID) learns nothing until unlock succeeds.
    return Response.json(await phoneStart(call, user, serverCountry().code, {
      firm: async () => (await pb.collection('firms').getOne<FirmRecord>(user.firm)).name,
      callback: async () => {
        const cb = call.callback ? await (await adminPb()).collection('phone_callbacks').getOne<any>(call.callback).catch(() => null) : null;
        return cb ? { reason: cb.reason || '', answer: cb.payload || '' } : null;
      },
      memory: () => memoryBrief(user),
    }));
  }
  if (b.action === 'tool') {
    const origin = process.env.APP_URL || new URL(req.url).origin;
    return Response.json(await runPhoneTool(call, user, b.name, b.args, origin));
  }
  forgetCall(call.call_uuid);
  await recordEnded(call, b.modelUsd, b.reason);
  await saveConversation(user, { channel: 'phone', ref: call.call_uuid, turns: b.turns, asks: b.asks }).catch((e) => console.error('[phone] conversation not saved', e?.message || e));
  return Response.json({ ok: true });
});
