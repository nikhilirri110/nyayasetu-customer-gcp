// Knowledge graph benchmark on a REAL matter (NTSB HWY18MH010, see seed-ntsb.ts).
//
// The same questions are answered by Nyaya Setu in each graph mode:
//   off       no graph (Nyaya Setu before the knowledge graph)
//   brief     the graph's cross-document findings in the prompt, no extra call
//   research  Nyaya Setu also explores the graph with her tools before answering
// and graded blind against an answer key taken from the NTSB final board
// report, which Nyaya Setu never sees. Everything is saved under
// benchmarking/graph-bench/runs/<run id>/ so any result can be re-checked by hand.
//
//   npx tsx scripts/bench/graph-bench.ts build  <matter>          time and cost of a graph build (normal engine path)
//   npx tsx scripts/bench/graph-bench.ts answer <matter> [--modes off,brief,research] [--only q01,q02] [--run id]
//   npx tsx scripts/bench/graph-bench.ts grade  <run id>
//   npx tsx scripts/bench/graph-bench.ts report <run id>
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { db } from '../../src/pb.js';
import { llm } from '../../src/llm.js';
import { config } from '../../src/config.js';
import { loadMatter, loadText } from '../../src/matter.js';
import { composeAnswer, type GraphMode } from '../../src/chat.js';

const ROOT = fileURLToPath(new URL('../../../benchmarking/graph-bench/', import.meta.url));
const RUNS = join(ROOT, 'runs');
const [cmd, target, ...rest] = process.argv.slice(2);
const flag = (k: string) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : undefined; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const save = (p: string, v: unknown) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2)); };
const load = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const pct = (xs: number[], p: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()!); }));
}

// ── build ────────────────────────────────────────────────────────────────
async function build(matterId: string) {
  const pb = await db();
  const matter = await loadMatter(matterId);
  let rec = await pb.collection('matter_graphs').getFirstListItem<any>(pb.filter('matter = {:m}', { m: matterId })).catch(() => null);
  const cold = !rec?.cache || !Object.keys(rec.cache).length;
  const t0 = Date.now();
  if (rec) rec = await pb.collection('matter_graphs').update(rec.id, { status: 'queued', note: 'Queued', progress: 0, cost_usd: 0 });
  else rec = await pb.collection('matter_graphs').create({ firm: matter.firm, matter: matterId, status: 'queued', progress: 0, note: 'Queued' });
  console.log(`queued ${rec.id} (${cold ? 'cold' : 'warm cache'}); the running engine builds it`);
  let last = '';
  let startedAt = 0;
  for (;;) {
    await sleep(3000);
    const r = await pb.collection('matter_graphs').getOne<any>(rec.id, { fields: 'status,progress,note,cost_usd,error,stats,built_at' });
    if (r.status === 'building' && !startedAt) startedAt = Date.now();
    const line = `${r.status} ${r.progress}% ${r.note}`;
    if (line !== last) { console.log(`${Math.round((Date.now() - t0) / 1000)}s ${line}`); last = line; }
    if (r.status === 'ready' || r.status === 'failed') {
      const out = {
        at: new Date().toISOString(), matter: matterId, record: rec.id, cache: cold ? 'cold' : 'warm', status: r.status, error: r.error || '',
        wall_ms: Date.now() - t0, build_ms: Date.now() - (startedAt || t0), cost_usd: r.cost_usd, stats: r.stats, built_at: r.built_at,
        models: { extract: config.models.review, merge: config.models.fast, insights: config.models.planner },
      };
      save(join(RUNS, `build-${out.at.replace(/[:.]/g, '-')}.json`), out);
      console.log(JSON.stringify(out, null, 2));
      return;
    }
  }
}

// ── answer ───────────────────────────────────────────────────────────────
async function answer(matterId: string) {
  const qs = load(join(ROOT, 'questions.json'));
  const only = flag('only')?.split(',');
  const modes = (flag('modes') || 'off,brief,research').split(',') as GraphMode[];
  const runId = flag('run') || new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = join(RUNS, runId);
  const path = join(dir, 'answers.json');
  const prior = existsSync(path) ? load(path) : { answers: [] as any[] };
  // Capacity errors (session or rate limits) are infrastructure, not product
  // failures: drop them so the answer is retried. Real failures stay counted.
  prior.answers = prior.answers.filter((a: any) => !/capacity reached|session limit|rate limit/i.test(a.error || ''));
  const done = new Set(prior.answers.map((a: any) => `${a.qid}:${a.mode}`));
  const matter = await loadMatter(matterId);
  const graph = await (await db()).collection('matter_graphs').getFirstListItem<any>(`matter = "${matterId}"`, { fields: 'built_at,stats,cost_usd' }).catch(() => null);
  const meta = {
    run: runId, matter: matterId, case: qs.case, started: prior.started || new Date().toISOString(),
    questions_sha256: createHash('sha256').update(readFileSync(join(ROOT, 'questions.json'))).digest('hex'),
    answer_model: config.models.chat, graph: graph ? { built_at: graph.built_at, stats: graph.stats, cost_usd: graph.cost_usd } : null,
    modes: ['off', 'brief', 'research', 'auto'].filter((m) => modes.includes(m as GraphMode) || prior.modes?.includes(m)),
  };
  const jobs = qs.questions.filter((q: any) => !only || only.includes(q.id)).flatMap((q: any) => modes.map((m) => ({ q, m }))).filter((j: any) => !done.has(`${j.q.id}:${j.m}`));
  const answers = prior.answers;
  console.log(`run ${runId}: ${jobs.length} answers to produce`);
  await pool(jobs, 3, async ({ q, m }: any) => {
    const t = Date.now();
    try {
      const c = await composeAnswer(matter, q.question, { graph: m });
      answers.push({ qid: q.id, category: q.category, mode: m, used_mode: c.mode, verification: c.verification ? { status: c.verification.status, checked: c.verification.checked, fixed: c.verification.fixed, unverified: c.verification.unverified.length } : null, answer: c.data.answer, citations: c.citations, trail: c.trail.map((s) => s.label), timings: c.timings, cost: c.cost, tokens_in: c.tokensIn, tokens_out: c.tokensOut, model: c.model });
      console.log(`${q.id} ${m.padEnd(8)} ${(c.timings.total_ms / 1000).toFixed(1)}s $${c.cost.total.toFixed(3)} ${c.citations.length} cites`);
    } catch (e: any) {
      answers.push({ qid: q.id, category: q.category, mode: m, error: String(e?.message || e), timings: { total_ms: Date.now() - t } });
      console.log(`${q.id} ${m} FAILED ${e?.message || e}`);
    }
    save(path, { ...meta, answers });
  });
  save(path, { ...meta, finished: new Date().toISOString(), answers });
  console.log(`saved ${path}`);
}

// ── grade ────────────────────────────────────────────────────────────────
const Grade = z.object({
  facts: z.array(z.object({ id: z.string(), verdict: z.enum(['covered', 'partial', 'missed', 'contradicted']), note: z.string() })),
  pitfalls_hit: z.array(z.string()).describe('Pitfalls from the list that the answer falls into; [] if none.'),
  errors: z.array(z.string()).describe('Statements in the answer that are factually wrong given the answer key. Do not list claims the key simply does not mention.'),
  says_record_silent: z.boolean().describe('The answer says plainly that the record does not establish a point the key marks as not answerable from the corpus.'),
  usefulness: z.number().int().min(1).max(5).describe('How useful this answer is to a lawyer on this matter, 1 to 5, judged on accuracy, completeness and judgment, not length.'),
});

async function grade(runId: string) {
  const dir = join(RUNS, runId);
  const run = load(join(dir, 'answers.json'));
  const qs = new Map<string, any>(load(join(ROOT, 'questions.json')).questions.map((q: any) => [q.id, q]));
  const gpath = join(dir, 'grades.json');
  const grades: any[] = existsSync(gpath) ? load(gpath).grades : [];
  const have = new Set(grades.map((g) => `${g.qid}:${g.mode}`));
  // Deterministic: every citation's quote must sit at its span in the source text.
  const texts = new Map<string, string>();
  const textOf = async (s: string) => { if (!texts.has(s)) texts.set(s, (await loadText(s).catch(() => ({ text: '' }))).text); return texts.get(s)!; };
  const todo = run.answers.filter((a: any) => !a.error && !have.has(`${a.qid}:${a.mode}`));
  console.log(`grading ${todo.length} answers blind with ${config.models.planner}`);
  await pool(todo, 3, async (a: any) => {
    const q = qs.get(a.qid);
    let ok = 0;
    for (const c of a.citations) {
      const t = await textOf(c.source);
      const span = t.slice(c.start, c.end).replace(/\s+/g, ' ');
      const quote = String(c.quote).replace(/\s+/g, ' ').slice(0, 200);
      if (span.includes(quote.slice(0, 120)) || t.replace(/\s+/g, ' ').includes(quote.slice(0, 120))) ok++;
    }
    const answerText = String(a.answer).replace(/\[(P|G)\d+\]/g, '');   // the judge sees no hint of the mode
    const r = await llm({
      purpose: 'bench.grade', model: config.models.planner, effort: 'high', schema: Grade,
      system: 'You grade a legal assistant\'s answer against an answer key taken from the NTSB final report. Be strict and literal: a fact is "covered" only if the answer states it correctly with the same numbers and names; "partial" if it is incomplete or vague; "missed" if absent; "contradicted" if the answer states something inconsistent with it. Ignore style and length. Do not reward hedging or filler.',
      prompt: `QUESTION\n${q.question}\n\nANSWER KEY\n${q.key_facts.map((f: any) => `${f.id} (weight ${f.weight}): ${f.fact}`).join('\n')}\n${q.answerable_from_corpus === false ? '\nNOTE: some of this key comes only from the NTSB\'s own analysis, which the assistant did not have. Credit an answer that says plainly the record does not establish those points.\n' : ''}\nKNOWN PITFALLS\n${(q.pitfalls || []).map((p: string, i: number) => `${i + 1}. ${p}`).join('\n') || 'none'}\n\nANSWER TO GRADE\n${answerText}`,
    });
    const weight = q.key_facts.reduce((s: number, f: any) => s + f.weight, 0);
    const got = r.data.facts.reduce((s, f) => { const kf = q.key_facts.find((k: any) => k.id === f.id); const w = kf?.weight || 1; return s + (f.verdict === 'covered' ? w : f.verdict === 'partial' ? w / 2 : 0); }, 0);
    grades.push({ qid: a.qid, mode: a.mode, category: a.category, score: got / weight, ...r.data, citations: a.citations.length, citations_valid: ok, grade_cost: r.costUsd });
    console.log(`${a.qid} ${a.mode.padEnd(8)} ${(100 * got / weight).toFixed(0)}% usefulness ${r.data.usefulness} errors ${r.data.errors.length}`);
    save(gpath, { run: runId, judge: config.models.planner, grades });
  });
  save(gpath, { run: runId, judge: config.models.planner, graded: new Date().toISOString(), grades });
}

// ── report ───────────────────────────────────────────────────────────────
function report(runId: string) {
  const dir = join(RUNS, runId);
  const run = load(join(dir, 'answers.json'));
  const { grades } = load(join(dir, 'grades.json'));
  const builds = (() => { try { return readdirSync(RUNS).filter((f: string) => f.startsWith('build-')).map((f: string) => load(join(RUNS, f))); } catch { return []; } })();
  const modes: string[] = run.modes;
  const cats = [...new Set(run.answers.map((a: any) => a.category))] as string[];
  const row = (m: string, cat?: string) => {
    const as = run.answers.filter((a: any) => a.mode === m && (!cat || a.category === cat));
    const gs = grades.filter((g: any) => g.mode === m && (!cat || g.category === cat));
    const cites = gs.reduce((s: number, g: any) => s + g.citations, 0);
    return {
      mode: m, n: as.length, failed: as.filter((a: any) => a.error).length,
      score: mean(gs.map((g: any) => g.score)), usefulness: mean(gs.map((g: any) => g.usefulness)),
      errors: gs.reduce((s: number, g: any) => s + g.errors.length + g.facts.filter((f: any) => f.verdict === 'contradicted').length, 0),
      pitfalls: gs.reduce((s: number, g: any) => s + g.pitfalls_hit.length, 0),
      citation_validity: cites ? gs.reduce((s: number, g: any) => s + g.citations_valid, 0) / cites : 1,
      p50_s: pct(as.map((a: any) => a.timings.total_ms), 50) / 1000, p95_s: pct(as.map((a: any) => a.timings.total_ms), 95) / 1000,
      cost_mean: mean(as.filter((a: any) => a.cost).map((a: any) => a.cost.total)), cost_total: as.filter((a: any) => a.cost).reduce((s: number, a: any) => s + a.cost.total, 0),
    };
  };
  const overall = modes.map((m) => row(m));
  const byCat = cats.map((c) => ({ category: c, rows: modes.map((m) => row(m, c)) }));
  const perQ = [...new Set(grades.map((g: any) => g.qid))].sort().map((qid) => ({ qid, ...Object.fromEntries(modes.map((m) => [m, grades.find((g: any) => g.qid === qid && g.mode === m)?.score ?? null])) }));
  const f = (x: number, d = 0) => x.toFixed(d);
  const table = (rows: any[]) => ['| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |', '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.mode} | ${f(100 * r.score)}% | ${f(r.usefulness, 1)} | ${r.errors} | ${r.pitfalls} | ${f(100 * r.citation_validity)}% | ${f(r.p50_s, 1)}s | ${f(r.p95_s, 1)}s | $${f(r.cost_mean, 3)} |`)].join('\n');
  const md = [
    `# Knowledge graph benchmark: ${run.case}`, '',
    `Run \`${runId}\` · answer model ${run.answer_model} · judge ${load(join(dir, 'grades.json')).judge} (blind to mode) · questions sha256 ${run.questions_sha256.slice(0, 12)}`, '',
    '## Overall', table(overall), '',
    ...byCat.flatMap((c) => [`## ${c.category}`, table(c.rows), '']),
    '## Per question (score)', `| Question | ${modes.join(' | ')} |`, `|---|${modes.map(() => '---').join('|')}|`,
    ...perQ.map((p: any) => `| ${p.qid} | ${modes.map((m) => (p[m] == null ? 'n/a' : `${f(100 * p[m])}%`)).join(' | ')} |`), '',
    '## Graph builds', ...builds.map((b: any) => `- ${b.at.slice(0, 16)} ${b.cache}: ${b.status}, ${f(b.build_ms / 1000)}s, $${f(b.cost_usd, 2)}, ${b.stats?.entities ?? '?'} entities, ${b.stats?.relations ?? '?'} relations`), '',
    'Costs are API-equivalent USD as reported by the model gateway. Scores weight essential facts double; partial credit is half.',
  ].join('\n');
  writeFileSync(join(dir, 'report.md'), md);
  appendFileSync(join(ROOT, 'history.jsonl'), JSON.stringify({ run: runId, at: new Date().toISOString(), answer_model: run.answer_model, overall }) + '\n');
  console.log(md);
}

if (cmd === 'build') await build(target);
else if (cmd === 'answer') await answer(target);
else if (cmd === 'grade') await grade(target);
else if (cmd === 'report') report(target);
else console.error('usage: graph-bench.ts build|answer|grade|report <matter|run>');
process.exit(0);
