// The acknowledgement (spec section 9), safe for any page to import: the exact
// text the advocate ticks, the kinds, and the payload shape. The server side
// (giving, checking, single use) is lib/os/acks.ts; the engine keeps a copy of
// the text and the hash in engine/src/acks.ts (__tests__/acks.test.ts holds the
// two to the same answers).

export const ACK_TEXT = 'I have checked this and I want Nyaya Setu to proceed. I understand Nyaya Setu can make mistakes and I am responsible for what is filed.';

export const ACK_KINDS = ['portal_submit', 'portal_upload', 'portal_pay', 'portal_sign', 'portal_agree', 'document_out', 'no_appeal'] as const;
export type AckKind = (typeof ACK_KINDS)[number];

export const ACK_KIND_LABELS: Record<AckKind, string> = {
  portal_submit: 'Submit on a court site', portal_upload: 'Upload a document to a court site', portal_pay: 'Pay a fee on a court site',
  portal_sign: 'Sign on a court site', portal_agree: 'Agree to terms on a court site', document_out: 'Send a document out',
  no_appeal: 'Client instructed not to appeal',
};

export type AckStatus = 'pending' | 'given' | 'used' | 'void';

/** What will happen, as the acknowledgement sheet shows it. */
export interface AckPayload {
  /** The site (host) or "Nyaya Setu" for an action inside the app. */
  site: string;
  url?: string;
  /** In plain words: "Submit the filing", "Stop the appeal deadline reminders". */
  action: string;
  /** The fields and values Nyaya Setu will submit. */
  fields: { label: string; value: string }[];
  documents: { name: string; sha256: string; pages?: number; size?: number; source?: string }[];
  fee: string | null;
}
