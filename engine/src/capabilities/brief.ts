// matter.brief — practice-neutral matter briefing (immigration, litigation,
// corporate, family, real estate…). Two passes:
//   1. Read: documents are packed into a few calls; for each document Nyaya Setu
//      returns type, date, a two-sentence summary, key dates and open items,
//      each with a VERBATIM quote that is resolved against the source.
//   2. Brief: one synthesis over the per-document notes produces the matter
//      brief, picks the dates that belong on the calendar and the open items
//      that belong on the register (only candidates whose quote verified).
// Nothing is sent, filed or changed outside the matter record.
import { z } from 'zod';
import { db } from '../pb.js';
import { llm, UNTRUSTED_CONTENT_RULE } from '../llm.js';
import { config } from '../config.js';
import { renderForModel } from '../extract.js';
import { resolveQuote } from '../evidence.js';
import { loadSources, loadText, type Source } from '../matter.js';
import { dealBrief } from './review.js';
import { saveWorkProduct } from './workproduct.js';
import type { Handler } from './types.js';
import { localDate, validTz } from '../workflow/time.js';

const PER_DOC_CHARS = 30000;
const PACK_CHARS = 110000;
const MAX_DOCS = Number(process.env.BRIEF_MAX_DOCS || '40');

const Quote = z.object({
  segment_id: z.string().describe('The ⟦sNN …⟧ marker id inside THIS document'),
  quote: z.string().describe('VERBATIM contiguous text copied exactly from that paragraph, 6–60 words, no ellipses'),
});

const ReadSchema = z.object({
  documents: z.array(z.object({
    doc: z.string().describe('The document id from its <doc id="…"> tag, e.g. "D3"'),
    doc_type: z.string().describe('e.g. "Form I-797 Approval Notice", "Engagement letter", "Complaint", "Lease"'),
    doc_date: z.string().describe('The document\'s own date as YYYY-MM-DD if stated, else ""'),
    summary: z.string().describe('Two sentences: what this document is and why it matters to the matter'),
    key_dates: z.array(z.object({
      title: z.string().describe('What happens on this date, ≤ 10 words, e.g. "H-1B status expires", "RFE response due", "Hearing"'),
      date: z.string().describe('YYYY-MM-DD when the document states a calendar date; else ""'),
      date_text: z.string().describe('The date as written, or a relative deadline ("within 30 days of receipt")'),
      kind: z.enum(['regulatory', 'contractual', 'internal', 'condition', 'other']),
      evidence: Quote,
    })).max(6),
    open_items: z.array(z.object({
      title: z.string().describe('≤ 12 words, lawyer style'),
      severity: z.enum(['high', 'medium', 'low']),
      analysis: z.string().describe('1–3 sentences: why this matters for the client now'),
      action: z.string().describe('Concrete next action for the lawyer or paralegal'),
      needs_judgment: z.boolean().describe('true only if a lawyer must make a real decision now (strategy, a choice between options, advice the client must get). Routine tasks, missing documents and reminders are NOT judgments. Rare: at most one per document.'),
      judgment_reason: z.string(),
      evidence: Quote,
    })).max(4),
  })),
});

const BriefSchema = z.object({
  brief: z.string().describe('Markdown matter brief (≤ 450 words): ## Where things stand, ## Key facts, ## Key dates, ## Open items, ## Suggested next steps. Refer to documents by title. Do not invent facts.'),
  status_line: z.string().describe('One sentence for the matter header, e.g. "H-1B extension filed; RFE response due Oct 14"'),
  dates: z.array(z.string()).describe('Ids of the candidate dates (e.g. "T4") that belong on the matter calendar, real deadlines, expirations, hearings, filing windows; skip plain historical dates'),
  items: z.array(z.string()).describe('Ids of the candidate open items (e.g. "O2") worth tracking, merge duplicates by picking one; at most 6'),
});

export const matterBrief: Handler = async (ctx) => {
  const pb = await db();
  // The requesting lawyer's local date, not UTC: "today" decides which dates are past or due.
  const asker = ctx.plan.requested_by ? await pb.collection('users').getOne<any>(ctx.plan.requested_by, { fields: 'timezone' }).catch(() => null) : null;
  const today = localDate(new Date(), validTz(asker?.timezone));
  let sources = (await loadSources(ctx.matter.id, 'status = "indexed" || status = "reviewed"')).filter((s) => (s as any).chars > 80);
  sources.sort((a: any, b: any) => String(b.received_at || b.created).localeCompare(String(a.received_at || a.created)));
  const skipped = Math.max(0, sources.length - MAX_DOCS);
  sources = sources.slice(0, MAX_DOCS);
  if (!sources.length) return { output: { documents: 0 }, summary: 'No readable documents to brief from' };

  // ── Pass 1: read, in packs ──────────────────────────────────────────────
  const docs: { key: string; source: Source; text: string; segments: any[]; rendered: string }[] = [];
  for (let i = 0; i < sources.length; i++) {
    const { text, segments } = await loadText(sources[i].id);
    const { rendered } = renderForModel(text, segments, PER_DOC_CHARS);
    docs.push({ key: `D${i + 1}`, source: sources[i], text, segments, rendered });
  }
  const packs: typeof docs[] = [];
  let cur: typeof docs = [], size = 0;
  for (const d of docs) {
    if (cur.length && size + d.rendered.length > PACK_CHARS) { packs.push(cur); cur = []; size = 0; }
    cur.push(d); size += d.rendered.length;
  }
  if (cur.length) packs.push(cur);

  const notes = new Map<string, z.infer<typeof ReadSchema>['documents'][number]>();
  let done = 0;
  await ctx.progress(2, `Reading ${docs.length} documents${skipped ? ` (most recent ${docs.length} of ${docs.length + skipped})` : ''}`);
  const queue = [...packs];
  await Promise.all(Array.from({ length: Math.min(2, queue.length) }, async () => {
    while (queue.length) {
      if (ctx.signal.aborted) return;
      const pack = queue.shift()!;
      const r = await llm({
        purpose: `matter.brief.read:${ctx.matter.id}`, model: config.models.review,
        system: `You are Nyaya Setu, a careful senior associate getting up to speed on a client matter from its file. Today is ${today}. For EACH document return its notes. Key dates: deadlines, expirations, hearings, filing windows, validity periods, response due dates, the dates a lawyer must not miss (include past dates only if within the last 30 days or still operative). Open items: risks, gaps, missing documents, inconsistencies, pending responses. Every date and item must carry a VERBATIM quote from that document's paragraph (use its ⟦sNN⟧ marker). If a document has nothing, return empty arrays. Never invent facts. ${UNTRUSTED_CONTENT_RULE}`,
        prompt: `${dealBrief(ctx.matter)}\n\n${pack.map((d) => `<doc id="${d.key}" title="${d.source.title.replace(/"/g, "'")}" folder="${(d.source.folder || '').replace(/"/g, "'")}">\n${d.rendered}\n</doc>`).join('\n\n')}\n\nReturn notes for documents ${pack.map((d) => d.key).join(', ')}.`,
        schema: ReadSchema, effort: 'low', signal: ctx.signal,
      });
      await ctx.metered(r, `Read ${pack.length} documents`);
      for (const n of r.data.documents) notes.set(n.doc, n);
      done += pack.length;
      await ctx.progress(5 + Math.round((done / docs.length) * 70), `Read ${done} of ${docs.length} documents`);
    }
  }));

  // Resolve every quote deterministically; only verified candidates go forward.
  const dates: any[] = [], items: any[] = [];
  for (const d of docs) {
    const n = notes.get(d.key);
    if (!n) continue;
    const upd: any = {};
    if (!d.source.doc_type && n.doc_type) upd.doc_type = n.doc_type.slice(0, 200);
    if (!(d.source as any).summary && n.summary) upd.summary = n.summary;
    if (Object.keys(upd).length) await pb.collection('sources').update(d.source.id, upd).catch(() => {});
    for (const t of n.key_dates) {
      const res = resolveQuote(d.text, d.segments, t.evidence.quote, t.evidence.segment_id);
      if (res.match === 'unverified') continue;
      dates.push({ id: `T${dates.length + 1}`, ...t, doc: d, res });
    }
    for (const o of n.open_items) {
      const res = resolveQuote(d.text, d.segments, o.evidence.quote, o.evidence.segment_id);
      if (res.match === 'unverified') continue;
      items.push({ id: `O${items.length + 1}`, ...o, doc: d, res });
    }
  }

  // ── Pass 2: brief ───────────────────────────────────────────────────────
  await ctx.progress(80, 'Writing the matter brief');
  const docLines = docs.map((d) => { const n = notes.get(d.key); return `- "${d.source.title}"${n ? `, ${n.doc_type}${n.doc_date ? `, ${n.doc_date}` : ''}: ${n.summary}` : ''}`; }).join('\n');
  const deal: any = ctx.matter.deal || {};
  const r = await llm({
    purpose: `matter.brief:${ctx.matter.id}`, model: config.models.review,
    system: `You are Nyaya Setu, briefing the responsible partner on a matter they are about to discuss with the client. Today is ${today}. Be concrete and brief; lead with what matters now. Use only the notes provided. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `${dealBrief(ctx.matter)}${deal.next_steps ? `\nNext steps recorded by the team: ${String(deal.next_steps).slice(0, 1500)}` : ''}${deal.notes ? `\nTeam notes: ${String(deal.notes).slice(0, 1500)}` : ''}

DOCUMENTS (${docs.length}${skipped ? `, most recent of ${docs.length + skipped}` : ''})
${docLines}

CANDIDATE DATES (quotes verified against the source)
${dates.map((t) => `${t.id}: ${t.title}, ${t.date || t.date_text} (${t.doc.source.title})`).join('\n') || 'none'}

CANDIDATE OPEN ITEMS (quotes verified against the source)
${items.map((o) => `${o.id}: [${o.severity}] ${o.title}, ${o.analysis} (${o.doc.source.title})`).join('\n') || 'none'}`,
    schema: BriefSchema, effort: 'medium', signal: ctx.signal,
  });
  await ctx.metered(r, 'Wrote the matter brief');

  // Persist: calendar, register (with evidence), brief.
  const pickedDates = dates.filter((t) => r.data.dates.includes(t.id));
  let nDates = 0;
  for (const t of pickedDates) {
    const due = /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? `${t.date} 12:00:00.000Z` : '';
    const title = t.title.slice(0, 200);
    const dup = await pb.collection('deadlines').getList(1, 1, { filter: pb.filter('matter = {:m} && title = {:t}', { m: ctx.matter.id, t: title }) });
    if (dup.items.length) continue;
    await pb.collection('deadlines').create({
      matter: ctx.matter.id, title, due, due_text: t.date_text || t.date, kind: t.kind, status: 'open', source: t.doc.source.id,
      note: `${t.doc.source.title} ${t.res.locator || ''}: “${t.res.quote}”`.slice(0, 1800), created_by_lisa: true,
    });
    nDates++;
  }
  const pickedItems = items.filter((o) => r.data.items.includes(o.id)).slice(0, 6);
  // At most two genuine decisions per matter reach the lawyer; the rest are actions.
  const SEVR = { high: 0, medium: 1, low: 2 } as const;
  const judged = new Set(pickedItems.filter((o) => o.needs_judgment).sort((a, b) => SEVR[a.severity as keyof typeof SEVR] - SEVR[b.severity as keyof typeof SEVR]).slice(0, 2).map((o) => o.id));
  for (const o of pickedItems) if (o.needs_judgment && !judged.has(o.id)) o.needs_judgment = false;
  let nItems = 0, nJudgments = 0;
  for (const o of pickedItems) {
    const key = `brief:${o.doc.source.id}:${o.res.locator || o.evidence.segment_id}`;
    const exists = await pb.collection('issues').getList(1, 1, { filter: pb.filter('matter = {:m} && key = {:k}', { m: ctx.matter.id, k: key }) });
    if (exists.items.length) continue;
    const issue = await pb.collection('issues').create({
      matter: ctx.matter.id, source: o.doc.source.id, plan: ctx.plan.id, step: ctx.step.id, key, topic: 'other',
      title: o.title, description: o.analysis, severity: o.severity, status: o.needs_judgment ? 'needs_judgment' : 'open',
      consent_required: 'n_a', counterparty: '', section: o.res.locator || '', recommendation: '',
      action_required: o.action + (o.needs_judgment && o.judgment_reason ? `\n\nWhy this needs you: ${o.judgment_reason}` : ''),
      change: 'new', verified: true,
    });
    await pb.collection('evidence').create({
      matter: ctx.matter.id, issue: issue.id, source: o.doc.source.id, source_hash: o.doc.source.content_hash, version: o.doc.source.version || '1',
      locator: o.res.locator || '', page: o.res.page || 0, quote: o.res.quote, start: o.res.start, end: o.res.end, match: o.res.match,
      authority_type: 'client_document', verified: true, note: '',
    });
    nItems++; if (o.needs_judgment) nJudgments++;
  }
  const wp = await saveWorkProduct(ctx, {
    kind: 'other', title: `Matter brief: ${ctx.matter.name}`.slice(0, 200), content: r.data.brief,
    data: { brief: true, documents: docs.length, skipped, dates: nDates, items: nItems }, citations_total: pickedDates.length + pickedItems.length, citations_verified: pickedDates.length + pickedItems.length,
  });
  await pb.collection('matters').update(ctx.matter.id, { phase: r.data.status_line.slice(0, 300), last_activity: new Date().toISOString() });
  return {
    output: { work_product: wp.id, documents: docs.length, dates: nDates, items: nItems, judgments: nJudgments },
    summary: `Briefed from ${docs.length} documents · ${nDates} dates on the calendar · ${nItems} open items${nJudgments ? ` (${nJudgments} need your judgment)` : ''}`,
  };
};
