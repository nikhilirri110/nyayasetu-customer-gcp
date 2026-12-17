// deadlines.track · email.draft · email.send_external · workproduct.approve · matter.monitor
import { z } from 'zod';
import { db } from '../pb.js';
import { audit, sha256 } from '../audit.js';
import { llm, UNTRUSTED_CONTENT_RULE } from '../llm.js';
import { config } from '../config.js';
import { COUNTRY } from '../country.js';
import { loadSources, loadText, loadIssues, bySeverity } from '../matter.js';
import { dealBrief } from './review.js';
import { saveWorkProduct } from './workproduct.js';
import { assertApproval } from '../approver.js';
import type { Handler } from './types.js';

const DeadlineSchema = z.object({
  items: z.array(z.object({
    title: z.string(),
    due: z.string().describe('ISO date YYYY-MM-DD if determinable, else ""'),
    due_text: z.string().describe('How the source states it, e.g. "3 business days before Closing"'),
    kind: z.enum(['signing', 'closing', 'internal', 'regulatory', 'contractual', 'condition', 'other']),
    source_title: z.string(),
    note: z.string(),
  })),
});

export const deadlinesTrack: Handler = async (ctx) => {
  const pb = await db();
  const sources = await loadSources(ctx.matter.id, 'kind != "playbook" && status != "queued" && status != "failed"');
  const params = ctx.step.params || {};
  const pick = Array.isArray(params.source_ids) && params.source_ids.length ? sources.filter((s) => params.source_ids.includes(s.id)) : sources;
  const issues = (await loadIssues(ctx.matter.id, 'status != "superseded"')).sort(bySeverity).slice(0, 40);
  const blocks: string[] = [];
  for (const s of pick) {
    const { text } = await loadText(s.id);
    const hits = text.split(/\n\n/).filter((p) => /\b(days?|deadline|no later than|prior to|within|waiting period|closing|signing|expire|\d{4}-\d{2}-\d{2}|(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2})/i.test(p)).slice(0, 14);
    if (hits.length) blocks.push(`### ${s.title}\n${hits.join('\n').slice(0, 5000)}`);
  }
  const existing = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: ctx.matter.id }) });
  const r = await llm({
    purpose: 'deadlines.track', model: config.models.review,
    system: `You maintain the transaction calendar for a deal team. Extract only deadlines, waiting periods and closing conditions that matter for signing/closing. Resolve relative dates against the targeted signing date where possible. Do not duplicate items already on the calendar. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `${dealBrief(ctx.matter)}\nAlready on the calendar: ${existing.map((d) => d.title).join('; ') || 'nothing'}\nKey issues: ${issues.map((i) => `${i.title} (${i.action_required.split('\n')[0]})`).join('; ')}\n\nEXCERPTS\n${blocks.join('\n\n').slice(0, 60000)}`,
    schema: DeadlineSchema, effort: 'medium', signal: ctx.signal,
  });
  await ctx.metered(r, 'Extracted deadlines and closing conditions');
  let added = 0;
  for (const d of r.data.items.slice(0, 20)) {
    if (existing.find((e) => e.title.toLowerCase() === d.title.toLowerCase())) continue;
    const src = sources.find((s) => s.title === d.source_title);
    await pb.collection('deadlines').create({
      matter: ctx.matter.id, title: d.title, due: d.due ? `${d.due} 12:00:00.000Z` : '', due_text: d.due_text, kind: d.kind, status: 'open',
      source: src?.id || '', note: d.note, created_by_lisa: true,
    });
    added++;
  }
  await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'deadlines.updated', summary: `Added ${added} deadlines / conditions to the matter calendar`, policy: ctx.step.output?.policy || undefined });
  return { output: { added, items: r.data.items }, summary: `${added} deadlines & conditions added to the matter calendar` };
};

const EmailSchema = z.object({ to: z.array(z.string()), cc: z.array(z.string()), subject: z.string(), body: z.string() });

export const emailDraft: Handler = async (ctx) => {
  const pb = await db();
  const p = ctx.step.params || {};
  const audience = p.to || 'counterparty_counsel';
  const cc = ctx.matter.deal?.counterparty_counsel;
  const issues = (await loadIssues(ctx.matter.id, 'status != "superseded" && status != "dismissed"')).sort(bySeverity);
  const deadlines = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m} && status = "open"', { m: ctx.matter.id }), sort: 'due' });
  const users = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: ctx.matter.firm }) });
  const partner = users.find((u) => u.id === ctx.matter.responsible_partner);
  const r = await llm({
    purpose: 'email.draft', model: config.models.drafting,
    system: `You draft emails for ${COUNTRY.a} M&A partner. Precise, courteous, firm. Never disclose internal analysis, privileged views, playbook positions, negotiation fallbacks or client strategy to the other side. Only state what is needed. Sign as the partner.`,
    prompt: `${dealBrief(ctx.matter)}\nAudience: ${audience}${cc ? ` (${cc.name}, ${cc.firm}, ${cc.email})` : ''}\n${p.revision_note ? `REVISION REQUESTED BY THE ATTORNEY (follow exactly): ${p.revision_note}
` : ''}Purpose: ${p.purpose || 'Confirm the outstanding closing items and third-party consents the Seller must deliver.'}\nSender: ${partner?.name || 'Partner'} <${partner?.email || ''}>\n\nOpen items (internal, use only what the counterparty needs to act on):\n${issues.filter((i) => ['yes', 'ambiguous'].includes(i.consent_required) || i.severity === 'high').map((i) => `- ${i.title}, ${i.action_required.split('\n')[0]}${i.resolution ? ` (team decision: ${i.resolution})` : ''}`).join('\n')}\nCalendar: ${deadlines.map((d) => `${d.title} ${d.due ? String(d.due).slice(0, 10) : d.due_text}`).join('; ')}`,
    schema: EmailSchema, effort: 'medium', signal: ctx.signal,
  });
  await ctx.metered(r, 'Drafted correspondence');
  const to = r.data.to.length ? r.data.to : cc?.email ? [cc.email] : [];
  const content = `**To:** ${to.join(', ')}\n${r.data.cc.length ? `**Cc:** ${r.data.cc.join(', ')}\n` : ''}**Subject:** ${r.data.subject}\n\n${r.data.body}`;
  const wp = await saveWorkProduct(ctx, { kind: 'email_draft', title: r.data.subject, content, data: { ...r.data, to } });
  return { output: { work_product: wp.id, email: { ...r.data, to } }, summary: `Draft ready: "${r.data.subject}"` };
};

/** Not delivered yet: real sending is not wired in behind the approval. */
export const NOT_DELIVERED = 'Not delivered: Nyaya Setu does not send external email yet. Send the approved text from your own mail.';

/**
 * Only runs after an approval was granted. The approver is re-checked here
 * (team, wall, role) and the text must match the approved hash. Nothing is
 * sent: the approved email is recorded as not delivered, never as sent.
 */
export const emailSendExternal: Handler = async (ctx) => {
  const pb = await db();
  const approval = ctx.step.approval ? await pb.collection('approvals').getOne<any>(ctx.step.approval) : null;
  if (!approval) throw new Error('No granted approval, refusing to send.');
  await assertApproval(approval, ctx.matter.id, { needsHash: true });
  const payload = approval.payload || {};
  // Integrity: what goes out must be exactly what was approved.
  const hash = sha256(JSON.stringify({ to: payload.to, cc: payload.cc, subject: payload.subject, body: payload.body }));
  if (approval.payload_hash !== hash) throw new Error('Payload changed after approval, refusing to send.');
  const idem = `send:${approval.id}`;
  const dup = await pb.collection('outbox').getList(1, 1, { filter: pb.filter('approval = {:a}', { a: approval.id }) });
  if (dup.items.length) return { output: { outbox: dup.items[0].id, idempotent: true, delivered: false }, summary: 'Already recorded (idempotent)' };
  const out = await pb.collection('outbox').create({
    matter: ctx.matter.id, approval: approval.id, channel: 'email', to: payload.to || [], cc: payload.cc || [], subject: payload.subject || '', body: payload.body || '',
    status: 'queued', approved_by: approval.decided_by, note: NOT_DELIVERED,
  });
  if (approval.work_product) await pb.collection('work_products').update(approval.work_product, { status: 'approved', approved_by: approval.decided_by, approved_at: approval.decided_at });
  await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'action.external_email_not_delivered', summary: `Approved "${payload.subject}" to ${(payload.to || []).join(', ')}; not delivered (no mail sending yet)`, resourceType: 'outbox', resourceId: out.id, resultHash: hash, detail: { idempotency_key: idem, approval: approval.id, delivered: false } });
  return { output: { outbox: out.id, to: payload.to, subject: payload.subject, delivered: false }, summary: `Approved, not delivered: send it to ${(payload.to || []).join(', ') || 'the recipient'} from your own mail` };
};

/** Partner sign-off: completes only once the approval was granted by someone allowed to grant it. */
export const workproductApprove: Handler = async (ctx) => {
  const pb = await db();
  const approval = ctx.step.approval ? await pb.collection('approvals').getOne<any>(ctx.step.approval) : null;
  if (!approval || approval.status !== 'approved') throw new Error('Partner sign-off not granted.');
  await assertApproval(approval, ctx.matter.id);
  if (approval.work_product) await pb.collection('work_products').update(approval.work_product, { status: 'approved', approved_by: approval.decided_by, approved_at: approval.decided_at });
  return { output: { work_product: approval.work_product, approved_by: approval.decided_by }, summary: 'Signed off by the responsible partner' };
};

export const matterMonitor: Handler = async (ctx) => {
  await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'monitor.enabled', summary: 'Nyaya Setu is monitoring this matter for new documents and correspondence' });
  return { output: { monitoring: true }, summary: 'Monitoring for new documents and correspondence' };
};
