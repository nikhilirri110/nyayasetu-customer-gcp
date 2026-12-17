// Pure display helpers for approvals: action labels, recipient checks and
// readiness classification. No React, no network: safe to unit test and to
// share between the Approvals screen, the approval detail and Today.
//
// These helpers only decide how an approval is DESCRIBED. They never grant or
// widen permission to act: the server route (app/api/os/approvals/[id]) and
// the engine remain the authority on who may approve and what is executed.
import type { ApprovalRecord } from './types';
import { CAPABILITY_LABEL } from './format';

export const ACTION_LABEL: Record<string, string> = {
  'email.send_external': 'Send an email outside the firm',
  'workproduct.approve': 'Sign off final work product',
};
export const actionLabel = (a: string) => ACTION_LABEL[a] || CAPABILITY_LABEL[a] || a;

export const STATUS_META: Record<ApprovalRecord['status'], { label: string; tone: 'ok' | 'judgment' | 'blocked' | 'muted' | 'run' }> = {
  pending: { label: 'Pending', tone: 'judgment' },
  approved: { label: 'Approved', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'blocked' },
  returned: { label: 'Returned to Nyaya Setu', tone: 'run' },
  expired: { label: 'Expired', tone: 'muted' },
};

/** What kind of consequence approving has. */
export type ApprovalKind = 'external_send' | 'signoff' | 'other';
export function approvalKind(action: string): ApprovalKind {
  if (action === 'email.send_external') return 'external_send';
  if (action === 'workproduct.approve') return 'signoff';
  return 'other';
}

/**
 * Button text and a one-line consequence for the approve decision. Sending and
 * signing off are different acts and must read differently.
 */
export function approveCopy(action: string): { button: string; consequence: string } {
  switch (approvalKind(action)) {
    case 'external_send':
      return { button: 'Approve and send', consequence: 'Approving sends this email outside the firm.' };
    case 'signoff':
      return { button: 'Approve sign-off', consequence: 'Approving signs off the work product as final. Nothing is sent outside the firm.' };
    default:
      return { button: 'Approve', consequence: 'Approving lets Nyaya Setu run this step as described.' };
  }
}

// ---------------------------------------------------------------- recipients

const PLACEHOLDER_LOCALS = new Set(['recipient', 'email', 'your.email', 'youremail', 'name', 'placeholder', 'tbd', 'xxx', 'someone', 'firstname.lastname', 'first.last']);
const PLACEHOLDER_DOMAINS = new Set(['example.com', 'example.org', 'example.net', 'domain.com', 'xxx.com']);
const RESERVED_TLDS = ['.example', '.test', '.invalid', '.localhost', '.local'];

// Deliberately basic: one @, no spaces or brackets, a dot in the domain, 2+ letter TLD.
const EMAIL_RE = /^[^\s@<>()[\]{},;:"]+@[^\s@<>()[\]{},;:"]+\.[a-z]{2,}$/i;

/** Pull the address out of `Name <addr>` if present. */
function addressOf(raw: string): string {
  const s = raw.trim();
  const m = s.match(/<([^<>]*)>\s*$/);
  return (m ? m[1] : s).trim();
}

/** True for a basic, plausible email address (not a placeholder). */
export function isPlausibleEmail(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const addr = addressOf(raw).toLowerCase();
  if (!EMAIL_RE.test(addr)) return false;
  const [local, domain] = addr.split('@');
  if (PLACEHOLDER_LOCALS.has(local)) return false;
  if (PLACEHOLDER_DOMAINS.has(domain)) return false;
  if (domain === 'localhost' || RESERVED_TLDS.some((t) => domain.endsWith(t))) return false;
  return true;
}

/**
 * True when a recipient value is empty, a dash, a template token such as
 * [recipient] or <email>, a reserved example domain, or otherwise fails the
 * basic email check.
 */
export function isPlaceholderRecipient(raw: string | null | undefined): boolean {
  return !isPlausibleEmail(raw);
}

export type RecipientStatus = 'ok' | 'missing' | 'invalid';
export interface RecipientState {
  status: RecipientStatus;
  /** Recipients that look like real addresses. */
  valid: string[];
  /** Non-empty values that are placeholders or not addresses. */
  invalid: string[];
}

/**
 * Classify a `to` list. `missing` = nothing usable at all (empty, dashes,
 * placeholders only). `invalid` = at least one real address but also junk that
 * must be fixed before sending. `ok` = every entry is a plausible address.
 */
export function recipientState(list: ReadonlyArray<string | null | undefined> | null | undefined): RecipientState {
  const entries = (list || []).map((x) => (typeof x === 'string' ? x.trim() : '')).filter((x) => x.length > 0);
  const valid = entries.filter((x) => !isPlaceholderRecipient(x));
  const invalid = entries.filter((x) => isPlaceholderRecipient(x));
  if (!valid.length) return { status: 'missing', valid, invalid };
  if (invalid.length) return { status: 'invalid', valid, invalid };
  return { status: 'ok', valid, invalid };
}

/** Split an editable "a, b; c" recipients field into entries. */
export const splitRecipients = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

// ----------------------------------------------------------------- readiness

export type Tone = 'ok' | 'run' | 'judgment' | 'blocked' | 'muted';
export type ApprovalReadiness =
  | { state: 'needs_recipient'; label: string; tone: Tone; detail: string }
  | { state: 'awaiting_decision'; label: string; tone: Tone; detail: string }
  | { state: 'decided'; label: string; tone: Tone; detail: string };

type ApprovalLike = Pick<ApprovalRecord, 'action' | 'status' | 'payload' | 'unresolved_count'>;

/**
 * How complete a pending approval is. An external email with no usable
 * recipient is incomplete ("Needs a recipient"), never "ready to send".
 */
export function approvalReadiness(a: ApprovalLike): ApprovalReadiness {
  if (a.status !== 'pending') return { state: 'decided', label: 'Decided', tone: 'muted', detail: '' };
  if (approvalKind(a.action) === 'external_send') {
    const r = recipientState(a.payload?.to);
    if (r.status === 'missing') return { state: 'needs_recipient', label: 'Needs a recipient', tone: 'blocked', detail: 'No valid recipient. Add one before this email can be approved and sent.' };
    if (r.status === 'invalid') return { state: 'needs_recipient', label: 'Fix recipients', tone: 'blocked', detail: `Fix or remove: ${r.invalid.join(', ')}` };
  }
  const n = a.unresolved_count || 0;
  return {
    state: 'awaiting_decision',
    label: 'Awaiting review',
    tone: 'judgment',
    detail: n > 0 ? `${n} unresolved issue${n === 1 ? '' : 's'} still need a lawyer's judgment` : '',
  };
}

// ------------------------------------------------------------------ approver

/** Mirrors the server rule: only `partner` approvals are role-restricted. */
export function canRoleApprove(requiredRole: ApprovalRecord['required_role'] | string | undefined, userRole: string | undefined | null): boolean {
  return requiredRole !== 'partner' || userRole === 'partner';
}

export function requiredRoleLabel(requiredRole: ApprovalRecord['required_role'] | string | undefined, lawyer = 'attorney'): string {
  if (requiredRole === 'partner') return 'Partner';
  if (requiredRole === 'associate') return lawyer[0].toUpperCase() + lawyer.slice(1);
  return `Any ${lawyer}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
