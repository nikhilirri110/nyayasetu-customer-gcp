// POST /api/os/acks: the advocate's acknowledgement (spec section 9).
//   { kind, matter?, browser_task?, payload, agree?, text?, device? }
//     -> { id?, text, payload_hash, status }
//   Without agree: true and the exact text, nothing is stored: the reply is the
//   text to show. With them, a `given` acknowledgement is created (kinds
//   no_appeal and document_out; a court site action is acknowledged on the
//   request Nyaya Setu made, below).
//   { id, payload, agree, text, device? }: give a pending request Nyaya Setu made in
//   its browser (the sheet showed its payload; the hash must still match).
//   { id, action: 'cancel' }: the advocate said no; Nyaya Setu stops that action.
// Reads go through PocketBase (the user and the matter's team).
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, jsonBody, requireUser, teamMatter } from '@/lib/os/server';
import { canUseTask } from '@/lib/os/browser-server';
import { ACK_KINDS, ACK_KIND_LABELS, ACK_TEXT, AckPayloadSchema, ackPayloadHash, ackPayloadOk, type AckRecord } from '@/lib/os/acks';
import { terms } from '@/lib/os/country';

const Body = z.object({
  id: z.string().regex(/^[a-z0-9]{1,30}$/).optional(),
  action: z.enum(['give', 'cancel']).default('give'),
  kind: z.enum(ACK_KINDS).optional(),
  matter: z.string().regex(/^[a-z0-9]{1,30}$/).optional(),
  browser_task: z.string().regex(/^[a-z0-9]{1,30}$/).optional(),
  payload: AckPayloadSchema.optional(),
  agree: z.boolean().optional(),
  text: z.string().max(1000).optional(),
  device: z.string().max(300).optional(),
});

/** Kinds an advocate may acknowledge without a request from Nyaya Setu. */
const DIRECT = new Set(['no_appeal', 'document_out']);

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await jsonBody(req));
  const pb = await adminPb();
  const device = (b.device || req.headers.get('user-agent') || '').slice(0, 300);

  if (b.id) {
    const ack = await pb.collection('acknowledgements').getOne<AckRecord>(b.id).catch(() => null);
    if (!ack || ack.firm !== user.firm) throw new HttpError(404, 'Not found');
    if (ack.matter) await teamMatter(user, ack.matter);
    else if (ack.user !== user.id) throw new HttpError(404, 'Not found');
    if (ack.browser_task && !ack.matter) {
      const task = await pb.collection('browser_tasks').getOne<any>(ack.browser_task).catch(() => null);
      if (!task || !(await canUseTask(user, task))) throw new HttpError(404, 'Not found');
    }
    if (b.action === 'cancel') {
      if (ack.status === 'pending' || ack.status === 'given') {
        await pb.collection('acknowledgements').update(ack.id, { status: 'void', void_reason: `Cancelled by ${user.name}`.slice(0, 300) });
        await audit({ firm: user.firm, matter: ack.matter || undefined, actor: user, type: 'ack.cancelled', summary: `${user.name} said no: ${ACK_KIND_LABELS[ack.kind]}`, resourceType: 'acknowledgement', resourceId: ack.id });
      }
      return Response.json({ id: ack.id, status: ack.status === 'pending' || ack.status === 'given' ? 'void' : ack.status });
    }
    if (ack.status !== 'pending') throw new HttpError(409, ack.status === 'given' ? 'Already acknowledged.' : 'This request has ended. Nyaya Setu will ask again if it still needs to.');
    // The sheet must show what Nyaya Setu asked about: the same payload, by hash.
    if (b.payload && ackPayloadHash(b.payload as any) !== ack.payload_hash) throw new HttpError(409, 'What Nyaya Setu asked about has changed. Reload and check it again.');
    if (!ackPayloadOk(b.text, b.agree)) return Response.json({ id: ack.id, text: ACK_TEXT, payload: ack.payload, payload_hash: ack.payload_hash, status: 'pending' });
    const now = new Date().toISOString();
    await pb.collection('acknowledgements').update(ack.id, { status: 'given', user: user.id, text: ACK_TEXT, given_at: now, device });
    await audit({
      firm: user.firm, matter: ack.matter || undefined, actor: user, type: 'ack.given', summary: `${user.name} acknowledged: ${ACK_KIND_LABELS[ack.kind]} on ${String(ack.payload?.site || '').slice(0, 100)}`,
      resourceType: 'acknowledgement', resourceId: ack.id, detail: { kind: ack.kind, payload_hash: ack.payload_hash, browser_task: ack.browser_task || '', device },
    });
    return Response.json({ id: ack.id, text: ACK_TEXT, payload_hash: ack.payload_hash, status: 'given' });
  }

  if (b.action === 'cancel') throw new HttpError(400, 'Which acknowledgement?');
  if (!b.kind || !b.payload) throw new HttpError(400, 'Say what is being acknowledged.');
  if (!DIRECT.has(b.kind)) throw new HttpError(400, 'Nyaya Setu asks for this one itself when it reaches that step. Acknowledge its request.');
  let matter = b.matter || '';
  if (b.browser_task) {
    const task = await pb.collection('browser_tasks').getOne<any>(b.browser_task).catch(() => null);
    if (!task || !(await canUseTask(user, task))) throw new HttpError(404, 'Not found');
    if (matter && task.matter && task.matter !== matter) throw new HttpError(400, `That task is on another ${terms().matter}.`);
    matter ||= task.matter || '';
  }
  if (matter) await teamMatter(user, matter);
  const payload = b.payload as any;
  const hash = ackPayloadHash(payload);
  if (!ackPayloadOk(b.text, b.agree)) return Response.json({ text: ACK_TEXT, payload_hash: hash, status: 'not_given' });
  const rec = await pb.collection('acknowledgements').create<AckRecord>({
    firm: user.firm, matter, user: user.id, kind: b.kind, text: ACK_TEXT, payload, payload_hash: hash,
    browser_task: b.browser_task || '', device, status: 'given', given_at: new Date().toISOString(),
  });
  await audit({
    firm: user.firm, matter: matter || undefined, actor: user, type: 'ack.given', summary: `${user.name} acknowledged: ${ACK_KIND_LABELS[b.kind]}`,
    resourceType: 'acknowledgement', resourceId: rec.id, detail: { kind: b.kind, payload_hash: hash, device },
  });
  return Response.json({ id: rec.id, text: ACK_TEXT, payload_hash: hash, status: 'given' });
});
