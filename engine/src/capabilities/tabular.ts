// tabular.review — documents × lawyer questions. Every non-empty cell must be
// supported by a verbatim quote that the citation service resolves; otherwise
// the cell is shown as "not verified" and excluded from exports.
// Optional fast screen: yes/no columns pre-screened by Jev (calibrated, ZDR).
import { z } from 'zod';
import { db } from '../pb.js';
import { llm, jevDecide, UNTRUSTED_CONTENT_RULE } from '../llm.js';
import { config } from '../config.js';
import { renderForModel } from '../extract.js';
import { resolveQuote } from '../evidence.js';
import { loadSources, loadText } from '../matter.js';
import { saveWorkProduct } from './workproduct.js';
import type { Handler } from './types.js';

export interface Column { key: string; question: string; type: 'yes_no' | 'text' | 'date' | 'amount' }

const CellSchema = z.object({
  cells: z.array(z.object({
    key: z.string(),
    answer: z.string().describe('Short answer: "Yes"/"No" for yes_no columns; a few words or a date/amount otherwise; "Not addressed" if the document is silent'),
    quote: z.string().describe('VERBATIM contiguous text from the document supporting the answer; "" if not addressed'),
    locator: z.string(),
    note: z.string().describe('Optional ≤ 20 words of nuance a lawyer should know'),
  })),
});

export const tabularReview: Handler = async (ctx) => {
  const pb = await db();
  const columns: Column[] = (ctx.step.params?.columns || []).slice(0, 12);
  if (!columns.length) throw new Error('No columns defined');
  const title: string = ctx.step.params?.title || 'Review grid';
  let sources = await loadSources(ctx.matter.id, 'kind != "playbook" && status != "queued" && status != "failed"');
  if (Array.isArray(ctx.step.params?.source_ids) && ctx.step.params.source_ids.length) sources = sources.filter((s) => ctx.step.params.source_ids.includes(s.id));
  const fast = !!ctx.step.params?.fast_screen && ctx.firm?.settings?.model_policy?.decision_checks !== false;
  const rows: any[] = [];
  let done = 0, verified = 0, total = 0;
  // Resume: reuse this step's grid and keep rows that already succeeded.
  const prior = await pb.collection('work_products').getList<any>(1, 1, { filter: pb.filter('step = {:s} && kind = "tabular_review"', { s: ctx.step.id }), sort: '-created' });
  let wp: any = prior.items[0];
  if (wp) {
    for (const r of wp.data?.rows || []) if (!r.error) rows.push(r);
    for (const r of rows) for (const c of Object.values<any>(r.cells || {})) { if (c?.evidence) { total++; if (c.verified) verified++; } }
    sources = sources.filter((s) => !rows.some((r) => r.source === s.id));
    done = rows.length;
  } else {
    wp = await saveWorkProduct(ctx, { kind: 'tabular_review', title, content: `# ${title}\n\n_Filling ${sources.length} × ${columns.length} cells…_`, data: { columns, rows: [], fast_screen: fast }, supersede: false });
  }
  const grandTotal = done + sources.length;
  const queue = [...sources];
  await ctx.progress(1, `Reviewing ${sources.length} documents × ${columns.length} questions`);
  await Promise.all(Array.from({ length: Math.min(config.concurrency, queue.length) }, async () => {
    while (queue.length) {
      const s = queue.shift()!;
      const { text, segments } = await loadText(s.id);
      const row: any = { source: s.id, document: s.title, counterparty: s.counterparty, cells: {} };
      try {
        if (fast) {
          const yn = columns.filter((c) => c.type === 'yes_no');
          const qs: Record<string, any> = {};
          yn.forEach((c) => { qs[c.key] = { instructions: c.question, criteria: { yes: 'Yes', no: 'No' } }; });
          const r = await jevDecide(`tabular:${s.id}`, { document: text.slice(0, 90000) }, qs);
          for (const c of yn) {
            const a = r?.answers?.[c.key];
            row.cells[c.key] = a ? { answer: a.choice === 'yes' ? 'Yes' : 'No', p: a.probabilities?.yes, screen: true } : { answer: '-' };
          }
        } else {
          const { rendered } = renderForModel(text, segments, config.maxDocChars);
          const r = await llm({
            purpose: `tabular.review:${s.id}`, model: config.models.review,
            system: `You fill a legal review grid for one document. Answer each column strictly from the document. Every answer other than "Not addressed" must be supported by a VERBATIM quote copied from a single paragraph. ${UNTRUSTED_CONTENT_RULE}`,
            prompt: `COLUMNS\n${columns.map((c) => `- key=${c.key} (${c.type}): ${c.question}`).join('\n')}\n\nDOCUMENT "${s.title}"\n<document>\n${rendered}\n</document>`,
            schema: CellSchema, effort: 'low', signal: ctx.signal,
          });
          await ctx.metered(r, `Filled grid row: ${s.title}`, { type: 'source', id: s.id });
          for (const c of columns) {
            const cell = r.data.cells.find((x) => x.key === c.key);
            if (!cell) { row.cells[c.key] = { answer: '-' }; continue; }
            const out: any = { answer: cell.answer, note: cell.note };
            if (cell.quote && !/^not addressed/i.test(cell.answer)) {
              total++;
              const res = resolveQuote(text, segments, cell.quote, cell.locator);
              const ok = res.match !== 'unverified';
              if (ok) verified++;
              const e = await pb.collection('evidence').create({
                matter: ctx.matter.id, work_product: wp.id, source: s.id, source_hash: s.content_hash, version: s.version || '1',
                locator: res.locator || cell.locator, page: res.page || 0, quote: ok ? res.quote : cell.quote, start: res.start, end: res.end,
                match: res.match, authority_type: 'client_document', verified: ok, cell: `${s.id}:${c.key}`, note: `${title} · ${c.question}`,
              });
              out.evidence = e.id; out.verified = ok; out.locator = res.locator || cell.locator;
            }
            row.cells[c.key] = out;
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || err);
        // Capacity limits pause the whole step (runner retries later, keeping finished rows).
        if (/capacity|session limit|rate.?limit|usage limit|overloaded|429/i.test(msg)) throw err;
        row.error = msg.slice(0, 200);
      }
      rows.push(row);
      done++;
      await pb.collection('work_products').update(wp.id, { data: { columns, rows: [...rows].sort((a, b) => a.document.localeCompare(b.document)), fast_screen: fast }, citations_total: total, citations_verified: verified });
      await ctx.progress((done / Math.max(1, grandTotal)) * 100, `${done} of ${grandTotal} documents · ${verified}/${total} cells verified`);
    }
  }));
  rows.sort((a, b) => a.document.localeCompare(b.document));
  const md = `# ${title}\n\n| Document | ${columns.map((c) => c.question.replace(/\|/g, '/')).join(' | ')} |\n|---|${columns.map(() => '---').join('|')}|\n` +
    rows.map((r) => `| ${r.document} | ${columns.map((c) => { const x = r.cells[c.key] || {}; return `${(x.answer || '-').replace(/\|/g, '/')}${x.evidence ? ` [[E:${x.evidence}]]` : ''}`; }).join(' | ')} |`).join('\n');
  await pb.collection('work_products').update(wp.id, { content: md, data: { columns, rows, fast_screen: fast }, citations_total: total, citations_verified: verified });
  return { output: { work_product: wp.id, rows: rows.length, cells: rows.length * columns.length, verified, total }, summary: `${rows.length} documents × ${columns.length} questions · ${verified}/${total} answers verified against source` };
};
