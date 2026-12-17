// POST /api/os/matters/:id/client-instruction { decision: appeal | no_appeal | undecided, note?, ack? } -> { ok, client_instruction, deadlines }
// The client's instruction after a loss (spec section 8). "Do not appeal"
// stops the appeal deadline reminders, so it needs the advocate's
// acknowledgement first (section 9): without `ack` the reply is 428 with the
// sheet to show (text, payload, hash); POST /api/os/acks gives it; then this
// call again with its id. The acknowledgement is used once and must match the
// remedies as they are now. Changing back to appeal or undecided reopens the
// reminders. Matter team.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { ackPayloadHash, ackRequired, requireAck } from '@/lib/os/acks';
import { addMatterEvent, noAppealPayload, openRemedyDeadlines, outcomeOf, remediesFor, todayIn, type ClientInstruction, type ClosingMatter } from '@/lib/os/closing';

const Body = z.object({
  decision: z.enum(['appeal', 'no_appeal', 'undecided']),
  note: z.string().trim().max(2000).optional(),
  ack: z.string().regex(/^[a-z0-9]{1,30}$/).optional(),
});

const STOPPED = 'Client instructed not to appeal (acknowledged).';
const WORDS = { appeal: 'appeal', no_appeal: 'not to appeal', undecided: 'undecided' } as const;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const b = Body.parse(await jsonBody(req));
  const m = matter as unknown as ClosingMatter;
  if (!outcomeOf(m)) throw new HttpError(409, 'Record the result first.');
  const today = todayIn((user as any).timezone || undefined);
  let ack: string | undefined;
  if (b.decision === 'no_appeal') {
    const payload = noAppealPayload(m, remediesFor(m));
    if (!b.ack) return ackRequired('no_appeal', payload, 'The appeal deadline reminders stop only after you acknowledge this.');
    await requireAck(b.ack, 'no_appeal', ackPayloadHash(payload), { firm: matter.firm, matter: matter.id });
    ack = b.ack;
  }
  const instruction: ClientInstruction = { decision: b.decision, on: today, ...(b.note ? { note: b.note } : {}), ...(ack ? { ack } : {}), by: user.id };
  await pb.collection('matters').update(matter.id, { client_instruction: instruction });
  const changed: any[] = [];
  if (b.decision === 'no_appeal') {
    for (const d of await openRemedyDeadlines(pb, matter.id)) changed.push(await pb.collection('deadlines').update(d.id, { status: 'waived', note: `${STOPPED} ${String(d.note || '')}`.slice(0, 2000) }));
  } else {
    const waived = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m} && origin = "closing" && status = "waived"', { m: matter.id }) });
    for (const d of waived.filter((x) => String(x.note || '').startsWith(STOPPED))) changed.push(await pb.collection('deadlines').update(d.id, { status: 'open', note: String(d.note).slice(STOPPED.length + 1) }));
  }
  await addMatterEvent(pb, {
    firm: matter.firm, matter: matter.id, date: today, kind: 'other', title: `Client instruction: ${WORDS[b.decision]}`, detail: b.note || '',
    source: 'lawyer', status: 'confirmed', actor: user.id, refs: ack ? { ack } : {}, data: { client_instruction: b.decision }, dedupe: `instruction:${today}`,
  });
  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: 'matter.client_instruction', summary: `${user.name} recorded the client's instruction on ${matter.name}: ${WORDS[b.decision]}`.slice(0, 500),
    resourceType: 'matter', resourceId: matter.id, detail: { decision: b.decision, ack: ack || '', deadlines: changed.map((d) => d.id) },
  });
  return Response.json({ ok: true, client_instruction: instruction, deadlines: changed });
});
