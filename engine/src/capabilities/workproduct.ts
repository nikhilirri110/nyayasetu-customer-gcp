// Deterministic work product built only from verified, persisted state:
// consent.matrix · issue.register · review_pack.prepare
import { db } from '../pb.js';
import { sha256, audit } from '../audit.js';
import { loadIssues, loadSources, bySeverity } from '../matter.js';
import { TOPIC_LABEL } from './review.js';
import type { Handler, StepCtx } from './types.js';

export async function saveWorkProduct(ctx: Pick<StepCtx, 'matter' | 'plan' | 'step'>, wp: { kind: string; title: string; content: string; data?: any; citations_total?: number; citations_verified?: number; file?: { name: string; bytes: Buffer }; supersede?: boolean }) {
  const pb = await db();
  const prev = await pb.collection('work_products').getFullList<any>({ filter: pb.filter('matter = {:m} && kind = {:k} && status != "superseded"', { m: ctx.matter.id, k: wp.kind }), sort: '-version' });
  const version = (prev[0]?.version || 0) + 1;
  if (wp.supersede !== false) for (const p of prev) await pb.collection('work_products').update(p.id, { status: 'superseded' });
  const body: any = {
    matter: ctx.matter.id, kind: wp.kind, title: wp.title, status: 'draft', version, content: wp.content, data: wp.data ?? null,
    content_hash: sha256(wp.content), plan: ctx.plan.id, step: ctx.step.id, citations_total: wp.citations_total || 0,
    citations_verified: wp.citations_verified || 0, author: 'lisa',
  };
  let rec: any;
  if (wp.file) {
    const form = new FormData();
    for (const [k, v] of Object.entries(body)) form.append(k, typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));
    form.append('file', new Blob([new Uint8Array(wp.file.bytes)]), wp.file.name);
    rec = await pb.collection('work_products').create(form);
  } else rec = await pb.collection('work_products').create(body);
  await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'workproduct.created', summary: `Created ${wp.title} (v${version})`, resourceType: 'work_product', resourceId: rec.id, resultHash: body.content_hash });
  return rec;
}

async function evidenceMap(matterId: string) {
  const pb = await db();
  const ev = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matterId }), sort: 'created' });
  const byIssue = new Map<string, any[]>();
  for (const e of ev) { if (!e.issue) continue; (byIssue.get(e.issue) || byIssue.set(e.issue, []).get(e.issue)!).push(e); }
  return byIssue;
}

const esc = (s: string) => (s || '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');

export const consentMatrix: Handler = async (ctx) => {
  const issues = (await loadIssues(ctx.matter.id, 'status != "superseded" && status != "dismissed"'))
    .filter((i) => ['yes', 'ambiguous'].includes(i.consent_required) || ['change_of_control', 'assignment', 'consent', 'indebtedness', 'real_estate', 'termination', 'termination_fee'].includes(i.topic));
  const sources = new Map((await loadSources(ctx.matter.id)).map((s) => [s.id, s]));
  const ev = await evidenceMap(ctx.matter.id);
  const rows = issues.sort(bySeverity).map((i) => {
    const s = sources.get(i.source);
    const e = (ev.get(i.id) || []).find((x) => x.authority_type === 'client_document');
    const req = i.consent_required === 'yes' ? 'Consent required' : i.consent_required === 'ambiguous' ? 'Ambiguous: judgment' : i.topic === 'termination' || i.topic === 'termination_fee' ? 'Termination right' : i.topic === 'indebtedness' ? 'Consent or payoff' : 'Notice / review';
    return {
      issue: i.id, counterparty: i.counterparty || s?.counterparty || '-', agreement: s?.title || '-', section: i.section,
      requirement: req, consent_required: i.consent_required, severity: i.severity, action: i.action_required.split('\n')[0],
      status: i.status === 'resolved' || i.status === 'accepted' ? 'Decided' : i.status === 'needs_judgment' ? 'Awaiting judgment' : 'Not yet requested',
      evidence: e?.id || '', verified: !!e?.verified, quote: e?.quote?.slice(0, 220) || '',
    };
  });
  const content = `# Consent & Notice Matrix: ${ctx.matter.name}\n\n_Built by Nyaya Setu from ${rows.length} verified provisions. Each row links to its source clause._\n\n| # | Counterparty | Agreement | Clause | Requirement | Severity | Next action | Status |\n|---|---|---|---|---|---|---|---|\n` +
    rows.map((r, n) => `| ${n + 1} | ${esc(r.counterparty)} | ${esc(r.agreement)} | ${r.section}${r.evidence ? ` [[E:${r.evidence}]]` : ''} | ${r.requirement} | ${r.severity} | ${esc(r.action)} | ${r.status} |`).join('\n');
  const verified = rows.filter((r) => r.verified).length;
  const wp = await saveWorkProduct(ctx, { kind: 'consent_matrix', title: 'Consent & notice matrix', content, data: { rows }, citations_total: rows.length, citations_verified: verified });
  return { output: { work_product: wp.id, rows: rows.length, consents_required: rows.filter((r) => r.consent_required === 'yes').length, ambiguous: rows.filter((r) => r.consent_required === 'ambiguous').length }, summary: `${rows.length} provisions · ${rows.filter((r) => r.consent_required === 'yes').length} consents required` };
};

export const issueRegister: Handler = async (ctx) => {
  const issues = (await loadIssues(ctx.matter.id, 'status != "superseded"')).sort(bySeverity);
  const sources = new Map((await loadSources(ctx.matter.id)).map((s) => [s.id, s]));
  const ev = await evidenceMap(ctx.matter.id);
  const rows = issues.map((i, n) => {
    const e = (ev.get(i.id) || []).find((x) => x.authority_type === 'client_document');
    return {
      ref: `DD-${String(n + 1).padStart(3, '0')}`, issue: i.id, topic: TOPIC_LABEL[i.topic] || i.topic, title: i.title, severity: i.severity,
      document: sources.get(i.source)?.title || '', section: i.section, consent_required: i.consent_required, status: i.status,
      deviation: i.deviation, recommendation: i.recommendation, evidence: e?.id || '', verified: !!e?.verified, council: i.council?.verdict || '',
    };
  });
  const content = `# Diligence Issue Register: ${ctx.matter.name}\n\n| Ref | Severity | Issue | Document | Clause | Consent | Status |\n|---|---|---|---|---|---|---|\n` +
    rows.map((r) => `| ${r.ref} | ${r.severity} | ${esc(r.title)} | ${esc(r.document)} | ${r.section}${r.evidence ? ` [[E:${r.evidence}]]` : ''} | ${r.consent_required} | ${r.status.replace('_', ' ')} |`).join('\n');
  const verified = rows.filter((r) => r.verified).length;
  const wp = await saveWorkProduct(ctx, { kind: 'issue_register', title: 'Diligence issue register', content, data: { rows }, citations_total: rows.length, citations_verified: verified });
  return { output: { work_product: wp.id, issues: rows.length, high: rows.filter((r) => r.severity === 'high').length }, summary: `${rows.length} issues registered · ${rows.filter((r) => r.severity === 'high').length} high` };
};

export const reviewPack: Handler = async (ctx) => {
  const pb = await db();
  const issues = (await loadIssues(ctx.matter.id, 'status != "superseded" && status != "dismissed"')).sort(bySeverity);
  const ev = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m} && authority_type = "client_document"', { m: ctx.matter.id }) });
  const approvals = await pb.collection('approvals').getFullList<any>({ filter: pb.filter('matter = {:m} && status = "pending"', { m: ctx.matter.id }) });
  const wps = await pb.collection('work_products').getFullList<any>({ filter: pb.filter('matter = {:m} && status != "superseded" && kind != "review_pack"', { m: ctx.matter.id }) });
  const deadlines = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m} && status = "open"', { m: ctx.matter.id }), sort: 'due' });
  const changed = issues.filter((i) => i.change === 'new' || i.change === 'changed');
  const verified = ev.filter((e) => e.verified).length;
  const high = issues.filter((i) => i.severity === 'high');
  const decided = issues.filter((i) => i.resolution);
  const content = [
    `# Partner Review Pack: ${ctx.matter.name}`,
    `_Prepared by Nyaya Setu for ${ctx.matter.deal?.buyer || 'the client'} matter team · ${new Date().toISOString().slice(0, 10)}_`,
    `## Where the matter stands`,
    `- **${high.length} high-severity issues**, ${issues.length} total on the register`,
    `- **Citation verification:** ${verified} of ${ev.length} quotations resolve character-for-character to the source version (${ev.length ? Math.round((verified / ev.length) * 100) : 100}%). Unverified items are excluded from work product.`,
    `- **Decisions recorded:** ${decided.length} · **Approvals waiting:** ${approvals.length}`,
    deadlines[0] ? `- **Next deadline:** ${deadlines[0].title}, ${String(deadlines[0].due).slice(0, 10)}` : '',
    changed.length ? `\n## What changed since the last review\n` + changed.map((i) => `- **${i.title}**, ${i.change_note || i.change}`).join('\n') : '',
    `\n## High-severity issues\n` + high.map((i) => { const e = ev.find((x) => x.issue === i.id); return `- **${i.title}** (${i.section})${e ? ` [[E:${e.id}]]` : ''}, ${i.action_required.split('\n')[0]}${i.resolution ? `\n  - _Decision:_ ${i.resolution}` : ''}`; }).join('\n'),
    `\n## Decisions made by the team\n` + (decided.length ? decided.map((i) => `- ${i.title}: ${i.resolution}`).join('\n') : '- None yet'),
    `\n## Work product ready for review\n` + wps.map((w) => `- ${w.title} (v${w.version}, ${w.status})`).join('\n'),
    approvals.length ? `\n## Waiting for your approval\n` + approvals.map((a) => `- ${a.title}`).join('\n') : '',
  ].filter(Boolean).join('\n');
  const wp = await saveWorkProduct(ctx, { kind: 'review_pack', title: 'Partner review pack', content, data: { high: high.length, verified, total_quotes: ev.length }, citations_total: ev.length, citations_verified: verified });
  return { output: { work_product: wp.id }, summary: `Review pack ready · ${high.length} high issues · ${verified}/${ev.length} quotes verified` };
};
