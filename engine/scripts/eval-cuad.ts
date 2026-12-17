// CUAD benchmark — Nyaya Setu's clause extraction vs. expert labels (The Atticus
// Project, CC BY 4.0) on 40 real commercial contracts.
//
// For each contract and category, Nyaya Setu (Sonnet 5) decides present/absent and
// must support "present" with a verbatim quote. The deterministic citation
// service then checks the quote exists in the contract. We report:
//   - presence precision / recall / F1 per category (vs. CUAD "present")
//   - quote verification rate (quote found in the source text)
//   - span agreement (verified quote overlaps a CUAD expert span)
// Baseline: Jev (typed decisions, no quotes) on presence only.
//
//   npx tsx scripts/eval-cuad.ts [--limit 40] [--no-jev] [--save]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { llm, jevDecide, openRouterSpend } from '../src/llm.js';
import { segment, renderForModel } from '../src/extract.js';
import { resolveQuote } from '../src/evidence.js';
import { db } from '../src/pb.js';

const ROOT = fileURLToPath(new URL('../../demo/real/cuad-eval/', import.meta.url));
const set = JSON.parse(readFileSync(join(ROOT, 'eval-set.json'), 'utf8'));
const args = process.argv.slice(2);
const limit = Number(args[args.indexOf('--limit') + 1]) || set.contracts.length;
const useJev = !args.includes('--no-jev');
const model = process.env.EVAL_MODEL || 'claude-sonnet-5';
const CATS: string[] = set.categories;

const DEF: Record<string, string> = {
  'Change Of Control': 'Does one party have the right to terminate, or is consent or notice required, if the counterparty undergoes a change of control (merger, stock sale, transfer of all/substantially all assets, change in ownership)?',
  'Anti-Assignment': 'Is consent or notice required of a party if the contract is assigned to a third party?',
  'Termination For Convenience': 'Can a party terminate this contract without cause (solely by giving notice and allowing a waiting period to expire)?',
  'Exclusivity': 'Is there an exclusive dealing commitment with the counterparty (e.g. exclusive supplier, distributor, territory, or a prohibition on dealing with others)?',
  'Non-Compete': 'Is there a restriction on the ability of a party to compete with the counterparty or operate in a certain geography or business?',
  'Joint Ip Ownership': 'Is there any clause providing for joint or shared ownership of intellectual property between the parties?',
  'Cap On Liability': 'Does the contract include a cap on liability upon breach of a party’s obligation (e.g. limited to fees paid, a dollar amount, or excluding certain damages)?',
  'Governing Law': 'Which state or country’s law governs the interpretation of the contract?',
};

const Schema = z.object({
  answers: z.array(z.object({
    category: z.string(),
    present: z.boolean(),
    quote: z.string().describe('If present: VERBATIM contiguous text from the contract (8–80 words) that establishes it. "" if absent.'),
  })),
});

type Row = { id: string; title: string; family: string; cat: string; gold: boolean; lisa: boolean; quoteVerified: boolean | null; spanOverlap: boolean | null; jev?: boolean | null; jevP?: number };

function overlap(a: [number, number], b: [number, number]) { return a[0] < b[1] && b[0] < a[1]; }

const rows: Row[] = [];
let cost = 0, ms = 0, jevCost = 0;
const contracts = set.contracts.slice(0, limit);
const queue = [...contracts];
let done = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const c = queue.shift()!;
    const text = readFileSync(join(ROOT, c.file), 'utf8').replace(/\r\n?/g, '\n');
    const segs = segment(text);
    const { rendered } = renderForModel(text, segs, 200000);
    const t0 = Date.now();
    let lisa: z.infer<typeof Schema> | null = null;
    try {
      const r = await llm({
        purpose: `eval.cuad:${c.id}`, model,
        system: 'You are Nyaya Setu, a meticulous contracts lawyer. Answer each question about the contract. For every category you mark present, copy the establishing text VERBATIM (contiguous, same punctuation). Be precise: mark present only if the contract actually contains such a clause.',
        prompt: `Categories:\n${CATS.map((k) => `- ${k}: ${DEF[k]}`).join('\n')}\n\n<contract>\n${rendered}\n</contract>`,
        schema: Schema, effort: 'medium',
      });
      cost += r.costUsd; lisa = r.data;
    } catch (e: any) { console.error(c.id, e.message); }
    ms += Date.now() - t0;

    let jevAns: Record<string, any> | null = null;
    if (useJev) {
      const qs: Record<string, any> = {};
      CATS.forEach((k, i) => { qs[`q${i}`] = { instructions: DEF[k], criteria: { yes: 'The contract contains such a clause.', no: 'The contract does not contain such a clause.' } }; });
      const jr = await jevDecide(`eval.cuad:${c.id}`, { contract: text.slice(0, 90000) }, qs);
      if (jr) { jevAns = jr.answers; jevCost += jr.cost; }
    }

    for (const [i, cat] of CATS.entries()) {
      const gold = !!c.labels[cat]?.present;
      const a = lisa?.answers.find((x) => x.category.toLowerCase() === cat.toLowerCase());
      const present = !!a?.present;
      let qv: boolean | null = null, so: boolean | null = null;
      if (present && a?.quote) {
        const res = resolveQuote(text, segs, a.quote);
        qv = res.match !== 'unverified';
        if (qv && gold) {
          so = (c.labels[cat].spans as string[]).some((span) => {
            const g = resolveQuote(text, segs, span);
            return g.match !== 'unverified' && overlap([res.start, res.end], [g.start, g.end]);
          });
        }
      }
      const jq = jevAns?.[`q${i}`];
      rows.push({ id: c.id, title: c.title, family: c.contract_family, cat, gold, lisa: present, quoteVerified: qv, spanOverlap: so, jev: jq ? jq.choice === 'yes' : null, jevP: jq?.probabilities?.yes });
    }
    done++;
    console.log(`[${done}/${contracts.length}] ${c.id} ${c.title.slice(0, 50)}`);
  }
}));

function prf(pred: (r: Row) => boolean | null | undefined, subset: Row[]) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const r of subset) {
    const p = pred(r);
    if (p === null || p === undefined) continue;
    if (p && r.gold) tp++; else if (p && !r.gold) fp++; else if (!p && r.gold) fn++; else tn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = tp + tn + fp + fn ? (tp + tn) / (tp + tn + fp + fn) : 0;
  return { tp, fp, fn, tn, precision: +precision.toFixed(3), recall: +recall.toFixed(3), f1: +f1.toFixed(3), accuracy: +accuracy.toFixed(3) };
}

const perCat: Record<string, any> = {};
for (const cat of CATS) {
  const sub = rows.filter((r) => r.cat === cat);
  perCat[cat] = { lisa: prf((r) => r.lisa, sub), jev: useJev ? prf((r) => r.jev, sub) : null };
}
const lisaAll = prf((r) => r.lisa, rows);
const jevAll = useJev ? prf((r) => r.jev, rows) : null;
const quotes = rows.filter((r) => r.quoteVerified !== null);
const verifiedQuotes = quotes.filter((r) => r.quoteVerified).length;
const spans = rows.filter((r) => r.spanOverlap !== null);
const spanAgree = spans.filter((r) => r.spanOverlap).length;

const summary = {
  dataset: `CUAD v1 subset — ${contracts.length} real commercial contracts, ${CATS.length} expert-labelled categories (${rows.length} judgments)`,
  model,
  lisa: { ...lisaAll, quote_verification_rate: +(verifiedQuotes / Math.max(1, quotes.length)).toFixed(3), quotes: quotes.length, span_agreement_with_experts: +(spanAgree / Math.max(1, spans.length)).toFixed(3) },
  jev: jevAll,
  per_category: perCat,
  api_equivalent_cost_usd: +cost.toFixed(2),
  jev_cost_usd: +jevCost.toFixed(4),
  avg_seconds_per_contract: +(ms / contracts.length / 1000).toFixed(1),
  openrouter: openRouterSpend(),
  run_at: new Date().toISOString(),
};
console.log(JSON.stringify(summary, null, 1));
mkdirSync(join(ROOT, 'results'), { recursive: true });
writeFileSync(join(ROOT, 'results', `cuad-${model}-${Date.now()}.json`), JSON.stringify({ summary, rows }, null, 1));

if (args.includes('--save')) {
  const pb = await db();
  const firm = await pb.collection('firms').getFirstListItem('slug = "ashford-keane"');
  const metrics: Record<string, number | string> = {
    'Presence F1 (Nyaya Setu)': lisaAll.f1, 'Precision (Nyaya Setu)': lisaAll.precision, 'Recall (Nyaya Setu)': lisaAll.recall,
    'Quotes verified verbatim': summary.lisa.quote_verification_rate, 'Quote overlaps expert span': summary.lisa.span_agreement_with_experts,
    ...(jevAll ? { 'Presence F1 (Jev baseline, no quotes)': jevAll.f1 } : {}),
    'Contracts': contracts.length, 'Judgments': rows.length, 'Avg seconds / contract': summary.avg_seconds_per_contract,
  };
  await pb.collection('evaluations').create({ firm: firm.id, name: 'CUAD clause extraction — 8 categories', dataset: summary.dataset, model: `${model}${useJev ? ' (+ Jev baseline)' : ''}`, metrics, results: { summary, rows }, run_at: new Date().toISOString(), notes: 'Real contracts from SEC filings, expert labels by The Atticus Project (CC BY 4.0). Presence judged per contract × category; Nyaya Setu must support "present" with a verbatim quote that the deterministic citation service verifies.' });
  console.log('saved to evaluations');
}
process.exit(0);
