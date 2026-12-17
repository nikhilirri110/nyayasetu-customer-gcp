// The acknowledgement text and payload hash, the engine's copy of the app's
// (lib/os/ack-text.ts and lib/os/acks.ts). Pure and dependency free apart from
// node:crypto; __tests__/acks.test.ts (app) holds the two to the same answers.
import { createHash } from 'node:crypto';

export const ACK_TEXT = 'I have checked this and I want Nyaya Setu to proceed. I understand Nyaya Setu can make mistakes and I am responsible for what is filed.';

export interface AckPayload {
  site: string;
  url?: string;
  action: string;
  fields: { label: string; value: string }[];
  documents: { name: string; sha256: string; pages?: number; size?: number; source?: string }[];
  fee: string | null;
}

function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}

/** The hash of what will happen: site, action, every field and value, the documents' sha256, the fee. */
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
