// What Nyaya Setu may do on its own in a browser, and what waits for the lawyer.
// Enforced in the tool code, whatever the model decides:
//  - Clicks that submit, pay, file, send, sign, agree, book or delete wait for
//    the lawyer's approval on screen.
//  - It never types passwords, one-time codes or card details: the lawyer
//    takes over and types them.
//  - It never solves CAPTCHAs or works around bot checks: the lawyer takes over.

export interface El {
  ref: string;
  role: string;
  name: string;
  type?: string;
  autocomplete?: string;
  inForm?: boolean;
  href?: string;
}

const CONSEQUENTIAL = /\b(submit|send|pay|payment|purchase|buy|checkout|check out|place (the |my )?order|confirm|e-?file|file (now|this|the)|sign( and| &)? (submit|file)|e-?sign|signature|agree|accept|authori[sz]e|delete|remove|cancel (my |the |this )?(order|account|subscription|appointment|booking)|register|enrol+|book|reserve|schedule|transfer|apply|finish|complete|post|publish|upload|request)\b/i;
const SECRET_NAME = /pass(word|code|phrase)?\b|\bpin\b|\botp\b|one[- ]time|verification code|security code|2fa|mfa|\bssn\b|social security|card number|credit card|debit card|\bcvv\b|\bcvc\b|expir(y|ation)|routing number|account number|\biban\b/i;

/** Why this click needs the lawyer's yes, or null when Nyaya Setu may click on its own. */
export function clickNeedsApproval(e: El): string | null {
  const name = e.name || '';
  if (e.type === 'submit' && e.inForm && !/search|find|look ?up|filter|go$/i.test(name)) return `"${name || 'Submit'}" submits a form`;
  if ((e.role === 'button' || e.role === 'clickable' || e.type === 'submit' || e.type === 'button') && CONSEQUENTIAL.test(name) && !/^(search|find|look ?up|filter|apply filters?|show results)\b/i.test(name)) return `"${name}" looks like it submits, pays, files, sends or agrees to something`;
  if (e.role === 'link' && /\b(pay|delete|sign|checkout|purchase|unsubscribe)\b/i.test(name)) return `"${name}" looks like it pays, signs or deletes something`;
  return null;
}

/** Why Nyaya Setu may not type into this field (the lawyer takes over), or null. */
export function typingBlocked(e: El): string | null {
  if (e.type === 'password') return 'This is a password field. Passwords are typed by the lawyer, never by Nyaya Setu.';
  if (e.autocomplete && /password|one-time-code|cc-|card/.test(e.autocomplete)) return 'This field takes a password, code or card detail, which only the lawyer types.';
  if (SECRET_NAME.test(e.name || '')) return `"${e.name}" takes a password, code or financial detail, which only the lawyer types.`;
  return null;
}

/** Pressing Enter in a field submits its form: a search box may, anything else needs the lawyer. */
export function enterNeedsApproval(e: El): string | null {
  if (!e.inForm) return null;
  if (e.role === 'searchbox' || e.type === 'search' || /search|find|look ?up|query|keyword/i.test(e.name || '')) return null;
  return `pressing Enter in "${e.name || 'this field'}" submits the form`;
}

// ── Acknowledgement classes (spec section 9) ───────────────────────────────
// Every action the rules above stop for is one the advocate must acknowledge
// (a ticked box with the exact text, over a hash of exactly what will be
// submitted), not just approve: submit, upload, pay, sign or agree. The class
// picks the acknowledgement kind (portal_submit and so on).

export type AckClass = 'submit' | 'upload' | 'pay' | 'sign' | 'agree';

const PAY = /\b(pay|payment|purchase|buy|checkout|check out|fee|e-?stamp|court fee)\b/i;
const SIGN = /\b(e-?sign|sign|signature|aadhaar)\b/i;
const AGREE = /\b(agree|accept|consent|terms|certify|attest|declare|acknowledge|undertake)\b/i;
const UPLOAD = /\b(upload|attach)\b/i;

/** The class of an action by its words: pay, sign, agree, upload, else submit. */
export function classOf(words: string): AckClass {
  if (PAY.test(words)) return 'pay';
  if (SIGN.test(words)) return 'sign';
  if (AGREE.test(words)) return 'agree';
  if (UPLOAD.test(words)) return 'upload';
  return 'submit';
}

/** The acknowledgement a click needs, or null when Nyaya Setu may click on its own. */
export function clickAckClass(e: El): AckClass | null {
  return clickNeedsApproval(e) ? classOf(e.name || '') : null;
}

/** Pressing Enter in a form field submits it: a submit acknowledgement, except in a search box. */
export function enterAckClass(e: El): AckClass | null {
  return enterNeedsApproval(e) ? 'submit' : null;
}

/** Ticking a box that agrees, certifies or declares something on the advocate's behalf. */
export function checkAckClass(e: El, checked: boolean): AckClass | null {
  return checked && AGREE.test(e.name || '') ? 'agree' : null;
}

export const ACK_KIND: Record<AckClass, 'portal_submit' | 'portal_upload' | 'portal_pay' | 'portal_sign' | 'portal_agree'> = {
  submit: 'portal_submit', upload: 'portal_upload', pay: 'portal_pay', sign: 'portal_sign', agree: 'portal_agree',
};
