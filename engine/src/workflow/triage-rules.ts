// Email triage, step 1: deterministic rules, no model (LAWYER-WORKFLOW-PLAN.md
// Phase 1). Pure functions over one message and what the firm already knows,
// so they are cheap, explainable and tested (engine/__tests__/triage-rules.test.ts).
//
// The rules settle the clear cases (newsletters, risky attachments, failed
// sender checks, internal mail, a thread already linked to a matter, a case
// number or CNR that names a matter) and give every matter candidate with the
// reasons a lawyer sees. Only what is still unclear goes to a decision model.

import { terms } from '../country.js';

export interface RuleMessage {
  from: { email: string; name: string };
  replyTo: string;
  subject: string;
  text: string;
  headers: Record<string, string>;
  attachments: { name: string; size: number; mime: string }[];
  labels: string[];
}

export interface RuleMatter { id: string; name: string; number: string; cnr?: string; client?: string; status?: string }
export interface RuleContext {
  matters: RuleMatter[];
  /** email -> contact (role and matters) */
  contacts: Map<string, { role: string; matters: string[]; muted: boolean }>;
  /** matter linked to an earlier message in the same thread */
  threadMatter?: string;
  /** the firm's own mail domains (from its people), public webmail excluded */
  firmDomains: Set<string>;
}

export type Category = 'new_lead' | 'existing_matter' | 'court_or_registry' | 'opposing_counsel' | 'internal' | 'spam_or_phishing' | 'newsletter' | 'other';
export interface Signal { rule: string; detail?: string }
export interface Candidate { matter: string; name: string; score: number; reasons: string[] }
export interface RuleResult {
  signals: Signal[];
  candidates: Candidate[];
  /** Settled by the rules; '' means a decision model (or the lawyer) decides. */
  category: Category | '';
  quarantine: string;
  muted: boolean;
  leadHint: boolean;
  caseRefs: string[];
}

const PUBLIC_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'rediffmail.com', 'zoho.com', 'gmx.com', 'msn.com']);
export const isPublicMail = (domain: string) => PUBLIC_MAIL.has(domain.toLowerCase());
export const domainOf = (email: string) => (email.split('@')[1] || '').toLowerCase();

const RISKY_EXT = /\.(exe|bat|cmd|com|scr|pif|js|jse|vbs|vbe|wsf|wsh|jar|msi|msp|ps1|psm1|hta|lnk|iso|img|vhd|vhdx|docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|sldm|one|reg|cpl|dll)$/i;
const ARCHIVE_EXT = /\.(zip|rar|7z|tar|gz|tgz|bz2|cab|ace)$/i;
const BULK_SENDER = /^(no-?reply|do-?not-?reply|donotreply|notifications?|newsletter|news|marketing|mailer-daemon|postmaster|bounce[s]?|updates?|digest|alerts?)([+.-].*)?@/i;
const COURT_DOMAIN = /(^|\.)(ecourts\.gov\.in|sci\.gov\.in|nic\.in|gov\.in|uscourts\.gov|courts\.[a-z.]+|judiciary\.[a-z.]+|[a-z]+court[a-z]*\.(gov|org|in|us))$/i;
const COURT_WORDS = /\b(cause list|causelist|registry|registrar|e-?filing|efiling|listing|order dated|next date of hearing|hearing notice|summons|notice of hearing|docket|ecf|pacer|court of|high court|district court|tribunal|nclt|nclat|drt)\b/i;
const LEAD_WORDS = /\b(need (a |an )?(lawyer|advocate|attorney|legal (help|advice))|legal (advice|help|opinion|consultation)|consult(ation)?|represent (me|us)|my case|our case|i (want|would like) to (file|sue)|send(ing)? (a )?legal notice|received (a )?(legal )?notice|bail|divorce|custody|maintenance|property dispute|land dispute|cheque bounce|section 138|consumer complaint|visa|green card|h-?1b|immigration|wrongful termination|contract review|draft (an? )?(agreement|contract)|fees? for|how much (do|would) you charge|retain(er)?|engage your (firm|services))\b/i;
const OPPOSING_WORDS = /\b(without prejudice|on behalf of (our|my) client|our client|we act for|we represent|legal notice|cease and desist|counsel for|advocates? for)\b/i;

// Case references: CNR (India eCourts, 16 characters), Indian case numbers, US dockets.
const CNR = /\b[A-Z]{4}\d{12}\b/g;
const IN_CASE = /\b(W\.?\s?P\.?\s?\((?:C|CRL|Crl)\)|C\.?\s?S\.?\s?\((?:OS|COMM|Comm)\)|CRL\.?\s?M\.?\s?C\.?|CRL\.?\s?A\.?|C\.?\s?R\.?\s?P\.?|SLP\s?\((?:C|Crl)\)|O\.?\s?S\.?|O\.?\s?A\.?|C\.?\s?A\.?|M\.?\s?A\.?|R\.?\s?F\.?\s?A\.?|F\.?\s?A\.?\s?O\.?|C\.?\s?M\.?\s?(?:APPL|A)\.?|I\.?\s?A\.?|ARB\.?\s?P\.?|O\.?\s?M\.?\s?P\.?|COMM\.?\s?SUIT|CC|ST|SC|BA|CRL\.?\s?REV\.?\s?P\.?|MAT\.?\s?APP\.?|RSA|LPA|CP|IB)\s*(?:\(\w+\)\s*)?(?:No\.?\s*)?(\d{1,7})\s*(?:\/|of|OF)\s*((?:19|20)\d{2})\b/gi;
const US_DOCKET = /\b(\d{1,2}:\d{2}-(?:cv|cr|bk|mc|md|mj|ap)-\d{3,6})(?:-[A-Z]{2,4})?\b/gi;
const GENERIC_CASE = /\b(?:case|docket|index|matter|file|ref(?:erence)?|cause)\s*(?:no\.?|number|#)\s*:?\s*([A-Z0-9][A-Z0-9\-/.]{3,30})/gi;

/** Comparable form of a case reference: upper case, punctuation and spaces removed. */
export const normRef = (s: string) => s.toUpperCase().replace(/\bOF\b/g, '/').replace(/[^A-Z0-9/]/g, '');

export function caseRefs(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(CNR)) out.add(m[0]);
  for (const m of text.matchAll(IN_CASE)) out.add(normRef(`${m[1]}${m[2]}/${m[3]}`));
  for (const m of text.matchAll(US_DOCKET)) out.add(normRef(m[1]));
  for (const m of text.matchAll(GENERIC_CASE)) if (/\d/.test(m[1]) && m[1].length >= 4) out.add(normRef(m[1]));
  return [...out].slice(0, 20);
}

const wordIn = (hay: string, needle: string) => {
  const n = needle.trim();
  if (n.length < 4) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu').test(hay);
};

/** A matter number as a whole token, any separators: "23-0412" matches "23/0412" and "23 0412", not "123-04125". */
export function numberPattern(number: string): RegExp {
  const parts = String(number || '').split(/[^A-Za-z0-9]+/).filter(Boolean).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(^|[^A-Za-z0-9])${parts.join('[\\s./-]*')}($|[^A-Za-z0-9])`, 'i');
}

/** "Sharma v. Kapoor" -> ["Sharma", "Kapoor"]; drops generic words. */
export function partyNames(name: string): string[] {
  const parts = String(name || '').split(/\s+(?:v\.?|vs\.?|versus)\s+/i);
  if (parts.length < 2) return [];
  return parts
    .map((p) => p.replace(/\b(and others|ors|anr|inc|llc|ltd|pvt|private limited|limited|the|state of|union of india)\b\.?/gi, ' ').replace(/[&,().]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 4);
}

export function runRules(msg: RuleMessage, ctx: RuleContext): RuleResult {
  const signals: Signal[] = [];
  const h = msg.headers || {};
  const from = msg.from.email.toLowerCase();
  const fromDomain = domainOf(from);
  const hay = `${msg.subject}\n${msg.text.slice(0, 8000)}`;
  let category: Category | '' = '';
  let quarantine = '';

  const contact = ctx.contacts.get(from);
  const muted = !!contact?.muted;
  if (muted) signals.push({ rule: 'muted_sender', detail: 'You asked not to see mail from this sender' });

  // Risky attachments and failed sender checks: quarantine, nothing is read further.
  const risky = msg.attachments.filter((a) => RISKY_EXT.test(a.name));
  if (risky.length) { quarantine = `Risky attachment: ${risky.map((a) => a.name).join(', ').slice(0, 200)}`; signals.push({ rule: 'risky_attachment', detail: quarantine }); }
  const archives = msg.attachments.filter((a) => ARCHIVE_EXT.test(a.name));
  if (archives.length) signals.push({ rule: 'archive_attachment', detail: 'Archives are not opened automatically' });
  const authRes = String(h['authentication-results'] || '').toLowerCase();
  if (/dmarc=fail/.test(authRes) || (/spf=fail/.test(authRes) && !/dkim=pass/.test(authRes))) {
    quarantine ||= 'The sender failed the mail authentication checks (SPF/DKIM/DMARC)';
    signals.push({ rule: 'auth_failed', detail: 'Sender authentication failed' });
  }
  const shownEmail = msg.from.name.match(/[^\s<>]+@[^\s<>]+/)?.[0]?.toLowerCase();
  if (shownEmail && shownEmail !== from) {
    signals.push({ rule: 'display_name_spoof', detail: `Name shows ${shownEmail} but mail is from ${from}` });
    if (!contact) quarantine ||= 'The sender name shows a different address than the real sender';
  }
  if (msg.replyTo && domainOf(msg.replyTo) !== fromDomain && !contact) signals.push({ rule: 'reply_to_mismatch', detail: `Replies go to ${msg.replyTo}` });
  if (quarantine) category = 'spam_or_phishing';

  // Bulk mail and newsletters.
  const bulk = !!h['list-unsubscribe'] || !!h['list-id'] || /^(bulk|list|junk)$/i.test(String(h.precedence || '').trim())
    || (!!h['auto-submitted'] && !/^no$/i.test(String(h['auto-submitted']).trim())) || BULK_SENDER.test(from)
    || msg.labels.some((l) => /^CATEGORY_(PROMOTIONS|SOCIAL|FORUMS)$/.test(l));
  if (bulk) signals.push({ rule: 'bulk', detail: 'Mailing list or automated sender' });

  // Internal mail.
  const internal = !!fromDomain && !isPublicMail(fromDomain) && ctx.firmDomains.has(fromDomain);
  if (internal) signals.push({ rule: 'internal', detail: 'From your firm' });

  // Court and registry senders.
  const courtSender = COURT_DOMAIN.test(fromDomain);
  if (courtSender) signals.push({ rule: 'court_sender', detail: fromDomain });
  else if (COURT_WORDS.test(msg.subject)) signals.push({ rule: 'court_words', detail: 'Mentions a court listing, order or hearing' });

  // Matter candidates, with the reasons a lawyer sees.
  const refs = caseRefs(hay);
  const cands = new Map<string, Candidate>();
  const add = (m: RuleMatter, score: number, reason: string) => {
    if (m.status === 'archived' || m.status === 'deleted') return;
    const c = cands.get(m.id) || { matter: m.id, name: m.name, score: 0, reasons: [] };
    // Independent signals add up, capped below certainty unless one is decisive.
    c.score = Math.min(1, c.score + score * (1 - c.score));
    if (!c.reasons.includes(reason)) c.reasons.push(reason);
    cands.set(m.id, c);
  };
  const byId = new Map(ctx.matters.map((m) => [m.id, m]));
  if (ctx.threadMatter && byId.has(ctx.threadMatter)) add(byId.get(ctx.threadMatter)!, 1, `This thread is already linked to the ${terms().matter}`);
  const refSet = new Set(refs.map(normRef));
  for (const m of ctx.matters) {
    if (m.cnr && refSet.has(normRef(m.cnr))) add(m, 0.97, `CNR ${m.cnr} matches`);
    if (normRef(m.number || '').length >= 4 && (refSet.has(normRef(m.number)) || numberPattern(m.number).test(hay))) add(m, 0.9, `${terms().MatterNumber} ${m.number} appears`);
    for (const r of refSet) if (r.length >= 6 && normRef(m.name).includes(r)) add(m, 0.9, `Case number ${r} is in the ${terms().matter} name`);
    if (m.client && wordIn(hay, m.client)) add(m, 0.45, `Mentions the client, ${m.client}`);
    for (const p of partyNames(m.name)) if (wordIn(hay, p)) add(m, 0.35, `Mentions ${p}`);
  }
  if (contact && !internal) {
    const live = contact.matters.filter((id) => byId.has(id));
    for (const id of live) add(byId.get(id)!, live.length === 1 ? 0.75 : 0.5, `Sender is a ${contact.role.replace(/_/g, ' ') || 'contact'} on this ${terms().matter}`);
  }
  const candidates = [...cands.values()].sort((a, b) => b.score - a.score).slice(0, 5).map((c) => ({ ...c, score: Math.round(c.score * 100) / 100 }));

  if (!category) {
    if (bulk && !candidates.length && !courtSender) category = 'newsletter';
    else if (internal && !candidates.length) category = 'internal';
    else if (candidates[0]?.score >= 0.9) category = courtSender ? 'court_or_registry' : 'existing_matter';
    else if (courtSender) category = 'court_or_registry';
  }
  const leadHint = !contact && !internal && !bulk && !courtSender && !quarantine && (LEAD_WORDS.test(hay) || isPublicMail(fromDomain));
  if (leadHint && LEAD_WORDS.test(hay)) signals.push({ rule: 'lead_words', detail: 'Reads like someone looking for a lawyer' });
  if (!contact && OPPOSING_WORDS.test(hay)) signals.push({ rule: 'counsel_words', detail: 'Written on behalf of another party' });
  if (refs.length) signals.push({ rule: 'case_refs', detail: refs.slice(0, 5).join(', ') });

  return { signals, candidates, category, quarantine, muted, leadHint, caseRefs: refs };
}

/** Which queue a category goes to. */
export function queueFor(category: Category | 'unclassified', hasCandidates: boolean): 'leads' | 'matters' | 'quarantine' | 'other' {
  if (category === 'spam_or_phishing') return 'quarantine';
  if (category === 'new_lead') return 'leads';
  if (category === 'existing_matter' || category === 'court_or_registry' || category === 'opposing_counsel') return 'matters';
  if (category === 'unclassified') return hasCandidates ? 'matters' : 'other';
  return 'other';
}
