// (server-only) Acknowledgements (spec section 9): the advocate's hard-stop OK
// before Nyaya Setu acts on a real site or a real document goes out. No "remember my
// choice": one acknowledgement covers one action, once.
//
//  - The payload hash covers what will happen: the site, the action, every
//    field and value, the documents' sha256 and the fee. If anything changes
//    after the acknowledgement (a field, a document), the hash no longer
//    matches: the acknowledgement is void and a new one is needed.
//  - requireAck(id, kind, hash) is the gate: a given acknowledgement of that
//    kind with that hash, then marked used (single use).
//  - Nyaya Setu's browser asks with a pending record (engine/src/browse-ack.ts) that
//    carries the screenshot; the advocate gives it here.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { adminPb, HttpError } from '@/lib/os/server';
import { ACK_KINDS, ACK_TEXT, type AckKind, type AckPayload } from '@/lib/os/ack-text';
import { terms } from '@/lib/os/country';

export { ACK_KINDS, ACK_TEXT, ACK_KIND_LABELS, type AckKind, type AckPayload, type AckStatus } from '@/lib/os/ack-text';

export const AckPayloadSchema = z.object({
  site: z.string().trim().min(1).max(300),
  url: z.string().trim().max(2000).optional(),
  action: z.string().trim().min(1).max(600),
  fields: z.array(z.object({ label: z.string().max(300), value: z.string().max(4000) })).max(200).default([]),
  documents: z.array(z.object({
    name: z.string().max(300), sha256: z.string().regex(/^[a-f0-9]{64}$/), pages: z.number().int().min(0).optional(), size: z.number().int().min(0).optional(), source: z.string().max(40).optional(),
  })).max(50).default([]),
  fee: z.string().max(200).nullable().default(null),
});

function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}

/** The hash of what will happen. Same algorithm as engine/src/acks.ts. */
export function ackPayloadHash(p: AckPayload): string {
  const body = {
    site: String(p.site || '').trim().toLowerCase(),
    action: String(p.action || '').trim(),
    fields: (p.fields || []).map((f) => [String(f.label ?? '').trim(), String(f.value ?? '')]),
    documents: (p.documents || []).map((d) => String(d.sha256 || '').toLowerCase()),
    fee: p.fee ? String(p.fee).trim() : null,
  };
  return createHash('sha256').update(canonical(body)).digest('hex');
}

export interface AckRecord {
  id: string; firm: string; matter?: string; user: string; kind: AckKind; text: string; payload: AckPayload; payload_hash: string;
  browser_task?: string; device?: string; status: 'pending' | 'given' | 'used' | 'void'; given_at?: string; used_at?: string; void_reason?: string;
}

/** What a caller must show before an acknowledgement exists: 428 with the sheet's content. */
export function ackRequired(kind: AckKind, payload: AckPayload, message = 'Acknowledge this first.') {
  return Response.json({ error: message, ack: { kind, text: ACK_TEXT, payload, payload_hash: ackPayloadHash(payload) } }, { status: 428 });
}

/**
 * The gate. The acknowledgement must be given (not pending, used or void), of
 * this kind, in this firm (and this matter when one is named), and over this
 * exact payload. A different payload voids it. On success it is marked used.
 */
export async function requireAck(id: string, kind: AckKind, payloadHash: string, scope: { firm: string; matter?: string }): Promise<AckRecord> {
  if (!/^[a-z0-9]{1,30}$/.test(String(id || ''))) throw new HttpError(428, 'Acknowledge this first.');
  const pb = await adminPb();
  const ack = await pb.collection('acknowledgements').getOne<AckRecord>(id).catch(() => null);
  if (!ack || ack.firm !== scope.firm) throw new HttpError(428, 'Acknowledge this first.');
  // An acknowledgement made for one matter (or for none) never stands for another.
  if (scope.matter && ack.matter !== scope.matter) throw new HttpError(409, `That acknowledgement is for another ${terms().matter}.`);
  if (ack.kind !== kind) throw new HttpError(409, 'That acknowledgement is for something else.');
  if (ack.status === 'used') throw new HttpError(409, 'That acknowledgement was already used. Each one covers a single action: acknowledge again.');
  if (ack.status === 'void') throw new HttpError(409, 'That acknowledgement was cancelled or no longer matches. Acknowledge again.');
  if (ack.status !== 'given') throw new HttpError(428, 'Acknowledge this first.');
  if (ack.payload_hash !== payloadHash) {
    await pb.collection('acknowledgements').update(ack.id, { status: 'void', void_reason: 'Something changed after it was acknowledged.' });
    throw new HttpError(409, 'Something changed after you acknowledged it. Check it again and acknowledge again.');
  }
  const used = await pb.collection('acknowledgements').update<AckRecord>(ack.id, { status: 'used', used_at: new Date().toISOString() });
  return used;
}

export const ackPayloadOk = (text: unknown, agree: unknown) => agree === true && text === ACK_TEXT;
