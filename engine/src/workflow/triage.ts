// Email triage (LAWYER-WORKFLOW-PLAN.md Phase 1): rules first, then one
// decision-model call (ZDR) for what the rules leave open, then the queue.
// No Claude tokens are spent here: summaries, deadlines and draft replies only
// happen when the lawyer opens an email and asks (workflow/inbox.ts).
// Email is untrusted: the decision model can only pick from fixed choices, and
// a quarantined message is never sent to any model.
import { db } from '../pb.js';
import { audit } from '../audit.js';
import type { MailMessage } from './mail.js';
import { runRules, queueFor, domainOf, isPublicMail, type Category, type RuleContext, type RuleMatter } from './triage-rules.js';
import { decide, type DecisionResult } from './decide.js';
import { decisionsAllowed, firmRecord, flagOn } from './flags.js';

export const CATEGORY_CRITERIA: Record<Exclude<Category, 'newsletter'>, string> = {
  new_lead: 'Someone who is not yet a client asking the firm or lawyer to take on a new legal matter, give advice or book a consultation.',
  existing_matter: 'A client, colleague at another firm or third party writing about a case or transaction the firm already handles.',
  court_or_registry: 'An official notice from a court, tribunal, registry, government office or e-filing system (cause list, order, hearing date, filing receipt).',
  opposing_counsel: 'A lawyer or representative of the other side in a dispute or negotiation.',
  internal: 'A colleague inside the same firm.',
  spam_or_phishing: 'Marketing, sales pitches, scams, phishing, malware or anything asking for a password or payment by a suspicious link.',
  other: 'Anything else: personal mail, receipts, routine notifications.',
};
const URGENCY: Record<string, string> = {
  '0': 'No action needed or only for information.',
  '1': 'Needs attention in the coming days.',
  '2': 'Needs attention today or names a deadline within about a week.',
  '3': 'Urgent: a hearing, filing or deadline within 48 hours, an arrest, an injunction, or a client in distress.',
};
const REPLY: Record<string, string> = { yes: 'The sender expects a reply from the lawyer.', no: 'No reply is expected.' };

export interface UserScope { user: string; firm: string; matters: RuleMatter[]; contacts: RuleContext['contacts']; firmDomains: Set<string> }

/** What triage may know for one lawyer: their own matters (team, not walled), the firm's contacts and mail domains. */
export async function userScope(user: string, firm: string): Promise<UserScope> {
  const pb = await db();
  const [matters, contacts, people] = await Promise.all([
    pb.collection('matters').getFullList<any>({ filter: pb.filter('firm = {:f} && team.id ?= {:u} && status != "archived" && status != "deleted"', { f: firm, u: user }), fields: 'id,name,number,cnr,status,walled_users,expand.client.name', expand: 'client', batch: 500 }),
    pb.collection('contacts').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm }), fields: 'email,role,matters,muted_by', batch: 1000 }),
    pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm }), fields: 'email', batch: 500 }),
  ]);
  return {
    user, firm,
    matters: matters.filter((m) => !(m.walled_users || []).includes(user)).map((m) => ({ id: m.id, name: m.name || '', number: m.number || '', cnr: m.cnr || '', status: m.status, client: m.expand?.client?.name || '' })),
    contacts: new Map(contacts.map((c) => [String(c.email).toLowerCase(), { role: c.role || '', matters: c.matters || [], muted: (c.muted_by || []).includes(user) }])),
    firmDomains: new Set(people.map((p) => domainOf(String(p.email || ''))).filter((d) => d && !isPublicMail(d))),
  };
}

export async function threadMatter(user: string, threadId: string): Promise<string | undefined> {
  if (!threadId) return undefined;
  const pb = await db();
  const hit = await pb.collection('inbox_items').getList<any>(1, 1, { filter: pb.filter('user = {:u} && thread_id = {:t} && matter != ""', { u: user, t: threadId }), sort: '-received_at', fields: 'matter' }).catch(() => null);
  return hit?.items[0]?.matter || undefined;
}

export interface TriageOutcome {
  category: Category | 'unclassified';
  urgency: number;
  needsReply: boolean;
  queue: 'leads' | 'matters' | 'quarantine' | 'other';
  triagedBy: 'rules' | 'model';
  decision: Record<string, unknown> | null;
  status: 'new' | 'archived';
}

/** Decide one message. Pure apart from the decision call. */
export async function classify(msg: MailMessage, scope: UserScope, firm: any, thread?: string): Promise<{ rules: ReturnType<typeof runRules>; outcome: TriageOutcome }> {
  const rules = runRules(msg, { matters: scope.matters, contacts: scope.contacts, firmDomains: scope.firmDomains, threadMatter: thread });
  let category: Category | 'unclassified' = rules.category || 'unclassified';
  let urgency = 0;
  let needsReply = false;
  let triagedBy: 'rules' | 'model' = 'rules';
  let decision: Record<string, unknown> | null = null;

  const modelOk = !rules.quarantine && !rules.muted && category !== 'newsletter' && decisionsAllowed(firm);
  if (modelOk) {
    const questions: Record<string, { instructions: string; criteria: Record<string, string> }> = {
      urgency: { instructions: 'How urgent is this email for the lawyer who received it?', criteria: URGENCY },
      needs_reply: { instructions: 'Does the sender expect a reply from the lawyer?', criteria: REPLY },
    };
    if (category === 'unclassified') questions.category = { instructions: 'What kind of email is this, received by a lawyer at a law firm?', criteria: CATEGORY_CRITERIA };
    const r: DecisionResult | null = await decide({
      purpose: 'triage.email', firm: scope.firm,
      state: {
        email: `From: ${msg.from.name ? `${msg.from.name} <${msg.from.email}>` : msg.from.email}\nSubject: ${msg.subject}\n\n${msg.text.slice(0, 2000)}`,
        attachments: msg.attachments.map((a) => a.name).slice(0, 10).join(', ') || 'none',
        sender_known_to_firm: scope.contacts.has(msg.from.email) ? 'yes' : 'no',
        rule_signals: rules.signals.map((s) => s.rule).join(', ') || 'none',
      },
      questions,
    });
    if (r) {
      triagedBy = 'model';
      const probs: Record<string, Record<string, number>> = {};
      for (const [k, a] of Object.entries(r.answers)) probs[k] = a.probabilities;
      decision = { model: r.model, cost: r.cost, ms: r.ms, probabilities: probs };
      if (r.answers.category) {
        // A weak answer stays unclassified: the lawyer decides.
        if (r.answers.category.confidence >= 0.55) category = r.answers.category.choice as Category;
      }
      urgency = Number(r.answers.urgency?.choice ?? 0) || 0;
      needsReply = r.answers.needs_reply?.choice === 'yes';
    } else {
      decision = { skipped: 'Decision model unavailable or capped; rules only' };
    }
  } else if (!decisionsAllowed(firm)) {
    decision = { skipped: 'Decision models are off for this firm; rules only' };
  }
  if (category === 'unclassified' && rules.leadHint && !rules.candidates.length) category = 'new_lead';
  if (rules.quarantine) category = 'spam_or_phishing';
  const queue = queueFor(category, rules.candidates.length > 0);
  return {
    rules,
    outcome: { category, urgency, needsReply, queue, triagedBy, decision, status: rules.muted || category === 'newsletter' ? 'archived' : 'new' },
  };
}

/** Triage and store one message for a connection. Returns the inbox item id, or '' when skipped. */
export async function triageAndStore(c: { id: string; firm: string; user: string; vendor: string }, msg: MailMessage, scope: UserScope): Promise<string> {
  const pb = await db();
  const exists = await pb.collection('inbox_items').getList(1, 1, { filter: pb.filter('connector = {:c} && message_id = {:m}', { c: c.id, m: msg.id }), fields: 'id' });
  if (exists.items.length) return '';
  const firm = await firmRecord(c.firm);
  const { rules, outcome } = await classify(msg, scope, firm, await threadMatter(c.user, msg.threadId));
  const quarantined = outcome.queue === 'quarantine';
  const top = rules.candidates[0];
  const rec = await pb.collection('inbox_items').create<any>({
    firm: c.firm, user: c.user, connector: c.id, vendor: c.vendor, message_id: msg.id, internet_id: msg.internetId.slice(0, 990), thread_id: msg.threadId,
    from_email: msg.from.email, from_name: msg.from.name.slice(0, 290), to: msg.to.slice(0, 50), cc: msg.cc.slice(0, 50),
    subject: msg.subject.slice(0, 990),
    // Quarantined mail keeps only a short preview; nothing more is read or sent anywhere.
    snippet: msg.text.slice(0, quarantined ? 300 : 2000),
    received_at: msg.date,
    attachments: msg.attachments.slice(0, 20).map((a) => ({ id: a.id, name: a.name.slice(0, 300), size: a.size, mime: a.mime.slice(0, 120), ...(/\.(exe|bat|cmd|scr|js|vbs|jar|msi|ps1|hta|lnk|iso|img|docm|xlsm|pptm|dotm)$/i.test(a.name) ? { risky: 'executable or macro' } : /\.(zip|rar|7z|gz|tgz|tar)$/i.test(a.name) ? { risky: 'archive' } : {}) })),
    web_link: msg.webLink.slice(0, 1990), signals: rules.signals, category: outcome.category, urgency: outcome.urgency, needs_reply: outcome.needsReply,
    decision: outcome.decision, candidates: rules.candidates,
    // A thread already linked to a matter stays linked; anything else is a suggestion until the lawyer confirms.
    matter: top && top.score >= 1 ? top.matter : '',
    queue: outcome.queue, status: outcome.status, triaged_by: outcome.triagedBy, quarantine_reason: rules.quarantine,
  });
  if (outcome.category === 'new_lead') {
    await pb.collection('leads').create({ firm: c.firm, user: c.user, inbox_item: rec.id, name: msg.from.name.slice(0, 290), email: msg.from.email, summary: msg.subject.slice(0, 500), status: 'new' }).catch(() => {});
  }
  if (outcome.decision && typeof (outcome.decision as any).cost === 'number' && (outcome.decision as any).cost > 0) {
    // The decision call is metered against the firm's AI budget, without any email content in the audit trail.
    await audit({ firm: c.firm, type: 'model.call', actorType: 'lisa', actorLabel: 'Nyaya Setu', summary: 'Triaged an email (decision model, ZDR)', model: String((outcome.decision as any).model || ''), costUsd: Number((outcome.decision as any).cost), resourceType: 'inbox_item', resourceId: rec.id, detail: { surface: 'email_triage', user: c.user } }).catch(() => {});
  }
  return rec.id;
}

/** Whether a firm runs triage at all (Email triage switch). */
export const triageOn = async (firmId: string) => flagOn(await firmRecord(firmId), 'email_triage');
