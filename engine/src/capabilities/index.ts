import type { Handler } from './types.js';
import { sourceIngest, documentClassify } from './ingest.js';
import { diligenceReview } from './review.js';
import { evidenceVerify, councilReview, judgmentCollect } from './verify.js';
import { researchAuthority } from './research.js';
import { consentMatrix, issueRegister, reviewPack, saveWorkProduct } from './workproduct.js';
import { memoDraft } from './memo.js';
import { deadlinesTrack, emailDraft, emailSendExternal, workproductApprove, matterMonitor } from './comms.js';
import { tabularReview } from './tabular.js';
import { matterBrief } from './brief.js';
import { db } from '../pb.js';
import { loadIssues, loadSources } from '../matter.js';

/** change.report — the "what changed" artifact after new material arrives. */
const changeReport: Handler = async (ctx) => {
  const pb = await db();
  const ids: string[] = ctx.step.params?.source_ids || [];
  const sources = (await loadSources(ctx.matter.id)).filter((s) => ids.includes(s.id));
  const issues = (await loadIssues(ctx.matter.id)).filter((i) => ids.includes(i.source));
  const changed = issues.filter((i) => i.change === 'changed' || i.change === 'new' || !i.change);
  const deadlines = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m} && created >= {:t}', { m: ctx.matter.id, t: String((ctx.plan as any).created || new Date(Date.now() - 3600e3).toISOString()).replace('T', ' ') }) });
  const ev = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: ctx.matter.id }) });
  const lines = [
    `# What changed: ${new Date().toISOString().slice(0, 10)}`,
    `_${sources.length} new item${sources.length === 1 ? '' : 's'}: ${sources.map((s) => s.title).join('; ')}_`,
    changed.length ? `## Issues\n` + changed.map((i) => {
      const e = ev.find((x) => x.issue === i.id && x.authority_type === 'client_document');
      return `- **${i.change === 'changed' ? 'Changed' : 'New'} · ${i.severity.toUpperCase()} · ${i.title}** (${i.section})${e ? ` [[E:${e.id}]]` : ''}${i.change_note ? `, ${i.change_note}` : ''}`;
    }).join('\n') : '## Issues\n- No new or changed issues.',
    deadlines.length ? `## Calendar\n` + deadlines.map((d) => `- ${d.title}, ${d.due ? String(d.due).slice(0, 10) : d.due_text}`).join('\n') : '',
  ].filter(Boolean).join('\n\n');
  const wp = await saveWorkProduct(ctx, { kind: 'change_report', title: `What changed: ${sources.map((s) => s.title).join(', ').slice(0, 120)}`, content: lines, data: { issues: changed.map((i) => i.id), deadlines: deadlines.map((d) => d.id), sources: ids } });
  return { output: { work_product: wp.id, changed: changed.length, deadlines: deadlines.length }, summary: `${changed.length} new or changed issue${changed.length === 1 ? '' : 's'} · ${deadlines.length} calendar update${deadlines.length === 1 ? '' : 's'}` };
};

export const HANDLERS: Record<string, Handler> = {
  'matter.brief': matterBrief,
  'source.ingest': sourceIngest,
  'document.classify': documentClassify,
  'diligence.review': diligenceReview,
  'evidence.verify': evidenceVerify,
  'council.review': councilReview,
  'research.authority': researchAuthority,
  'judgment.collect': judgmentCollect,
  'consent.matrix': consentMatrix,
  'issue.register': issueRegister,
  'deadlines.track': deadlinesTrack,
  'memo.draft': memoDraft,
  'review_pack.prepare': reviewPack,
  'workproduct.approve': workproductApprove,
  'email.draft': emailDraft,
  'email.send_external': emailSendExternal,
  'change.report': changeReport,
  'matter.monitor': matterMonitor,
  'tabular.review': tabularReview,
};
