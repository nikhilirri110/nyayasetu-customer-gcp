// The acknowledgement (spec section 9): the exact text the advocate ticks, and
// what the sheet shows of the payload (site, action, fields, documents, fee).
import type { AckDocument, AckKind, AckPayload } from '@/components/os/round2-types';

/** Exact text, as the spec gives it. The server checks it word for word. */
export const ACK_TEXT = 'I have checked this and I want Nyaya Setu to proceed. I understand Nyaya Setu can make mistakes and I am responsible for what is filed.';

export const ACK_KIND_LABEL: Record<AckKind, string> = {
  portal_submit: 'Submit a form',
  portal_upload: 'Upload documents',
  portal_pay: 'Pay a fee',
  portal_sign: 'Sign',
  portal_agree: 'Agree to terms',
  document_out: 'Send a document',
  no_appeal: 'Do not appeal',
};

const ACK_KINDS = Object.keys(ACK_KIND_LABEL) as AckKind[];
export const isAckKind = (k: unknown): k is AckKind => typeof k === 'string' && (ACK_KINDS as string[]).includes(k);

/** The kind for an action the browser policy stopped on ("submit", "upload", "pay"...). */
export function ackKindFor(action?: string | null): AckKind {
  const a = String(action || '').toLowerCase();
  if (isAckKind(a)) return a;
  if (/upload|attach/.test(a)) return 'portal_upload';
  if (/pay|fee/.test(a)) return 'portal_pay';
  if (/sign/.test(a)) return 'portal_sign';
  if (/agree|terms|accept|consent/.test(a)) return 'portal_agree';
  if (/send|letter|document/.test(a)) return 'document_out';
  return 'portal_submit';
}

const show = (v: unknown): string => {
  if (v == null || v === '') return '(empty)';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(show).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
const humanKey = (k: string) => {
  const s = k.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : k;
};

/** Fields Nyaya Setu will submit, as label/value rows, in the order given. */
export function ackFieldRows(fields: AckPayload['fields']): { label: string; value: string }[] {
  if (!fields) return [];
  if (Array.isArray(fields)) return fields.map((f) => ({ label: f.label != null ? String(f.label) : humanKey(String(f.name ?? '')), value: show(f.value) }));
  return Object.entries(fields).map(([k, v]) => ({ label: humanKey(k), value: show(v) }));
}

export function fileSizeLabel(n?: number): string {
  if (!n || n < 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** "Vakalat.pdf · 3 pages · 240 KB". */
export function ackDocumentLine(d: AckDocument): string {
  return [d.name, d.pages ? `${d.pages} ${d.pages === 1 ? 'page' : 'pages'}` : '', fileSizeLabel(d.size)].filter(Boolean).join(' · ');
}

/** Where "Preview" opens: the document's URL, else the matter's document viewer. */
export function ackPreviewHref(d: AckDocument, matter?: string): string | null {
  if (d.url && /^(https?:|\/)/.test(d.url)) return d.url;
  if (d.source && matter) return `/matters/${encodeURIComponent(matter)}?tab=documents&doc=${encodeURIComponent(d.source)}`;
  return null;
}

/** "₹ 250" (the fee as the site shows it, in rupees unless said otherwise). */
export function ackFee(fee: AckPayload['fee']): string | null {
  if (fee == null || fee === '' || fee === 0) return null;
  if (typeof fee === 'object') {
    const cur = (fee.currency || 'INR').toUpperCase();
    return `${cur === 'INR' ? '₹' : `${cur} `}${String(fee.amount)}`;
  }
  return typeof fee === 'number' ? `₹${fee.toLocaleString('en-IN')}` : String(fee);
}

/** An image the sheet can show: a URL or a data URI, or raw base64 from the browser service. */
export function screenshotSrc(s?: string | null): string | null {
  const v = String(s || '').trim();
  if (!v) return null;
  if (/^(https?:|data:image\/|\/)/.test(v)) return v;
  if (/^[A-Za-z0-9+/=\s]{200,}$/.test(v)) return `data:image/jpeg;base64,${v.replace(/\s/g, '')}`;
  return null;
}

/**
 * Body for POST /api/os/acks that gives the acknowledgement. With `pending`
 * (the id of the request Nyaya Setu made in its browser: engine/src/browse-ack.ts),
 * it gives that request; the payload is the one the sheet showed, checked by
 * hash on the server. Without it, a direct acknowledgement (no_appeal,
 * document_out) is created over `payload`.
 */
export function ackBody(v: { kind: AckKind; payload: AckPayload; matter?: string; browserTask?: string; pending?: string }) {
  if (v.pending) return { id: v.pending, payload: v.payload, agree: true, text: ACK_TEXT, device: 'web' };
  return {
    kind: v.kind,
    payload: v.payload,
    ...(v.matter ? { matter: v.matter } : {}),
    ...(v.browserTask ? { browser_task: v.browserTask } : {}),
    agree: true,
    text: ACK_TEXT,
    device: 'web',
  };
}

/** Body for POST /api/os/acks that says no to Nyaya Setu's request: it does not do it. */
export const ackCancelBody = (id: string) => ({ id, action: 'cancel' as const });
