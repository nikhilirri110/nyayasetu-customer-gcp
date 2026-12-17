// Nyaya Setu in the matter: grounded answers over the matter record + matter state.
// Citations are passages Nyaya Setu was GIVEN from the store, so each resolves to an
// exact source span by construction. Nyaya Setu may also propose an objective the
// lawyer can launch as a plan with one click — it never executes from chat.
import { z } from 'zod';
import { db } from './pb.js';
import { llm, UNTRUSTED_CONTENT_RULE } from './llm.js';
import { config } from './config.js';
import { audit } from './audit.js';
import { loadMatter, loadSources, loadText, loadIssues, bySeverity, type Matter, type Source } from './matter.js';
import { ingestSource, downloadSource } from './capabilities/ingest.js';
import { mimeFor, normaliseImage } from './extract.js';
import { imageAsJpeg } from './reader.js';
import { remember } from './memory.js';
import { dealBrief } from './capabilities/review.js';
import { assertBudget, BudgetError } from './budget.js';
import { loadGraph, graphSession, GRAPH_SERVER } from './graph/tools.js';
import { sentenceStart } from './evidence.js';
import { graphEnabled } from './graph/policy.js';
import { verifyAnswer, verificationNote, type Evidence, type Verification } from './verify.js';

const STOP = new Set('the a an of to in and or for on by with is are be that this it as at from what which who whom does do did any all our we you they their there has have had not no will shall would should may can could'.split(' '));
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9§.\s-]/g, ' ').split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));

interface Passage { key: string; source: string; title: string; locator: string; text: string; start: number; end: number; score: number }

export async function retrieve(matterId: string, question: string, k = 10): Promise<Passage[]> {
  const q = tokens(question);
  if (!q.length) return [];
  const sources = await loadSources(matterId, 'status = "indexed" || status = "reviewed" || status = "reviewing"');
  const all: Passage[] = [];
  const df = new Map<string, number>();
  const docs: { p: Passage; tf: Map<string, number>; len: number }[] = [];
  for (const s of sources) {
    const { text, segments } = await loadText(s.id).catch(() => ({ text: '', segments: [] as any[] }));
    for (const seg of segments) {
      const body = text.slice(seg.start, seg.end);
      if (body.length < 40) continue;
      const toks = tokens(body + ' ' + s.title + ' ' + (seg.heading || ''));
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
      // A page can start mid-sentence; give the model the whole sentence.
      const from = sentenceStart(text, seg.start);
      const p = { key: '', source: s.id, title: s.title, locator: seg.locator, text: text.slice(from, seg.end), start: from, end: seg.end, score: 0 };
      docs.push({ p, tf, len: toks.length });
    }
  }
  const N = docs.length || 1;
  const avg = docs.reduce((a, d) => a + d.len, 0) / N;
  for (const d of docs) {
    let sc = 0;
    for (const t of q) {
      const f = d.tf.get(t) || 0;
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
      sc += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.len / avg))));
    }
    d.p.score = sc;
    if (sc > 0) all.push(d.p);
  }
  all.sort((a, b) => b.score - a.score);
  const out: Passage[] = [];
  for (const p of all) {
    if (out.filter((o) => o.source === p.source).length >= 3) continue;
    out.push({ ...p, key: `P${out.length + 1}` });
    if (out.length >= k) break;
  }
  return out;
}

// Retrieval is lexical, so a question in the lawyer's words ("when did it
// first pick her up") misses the document's words ("first detected"). A fast
// call adds the record's likely vocabulary; failure falls back to the question.
const TermsSchema = z.object({ terms: z.array(z.string()).max(24) });
async function searchTerms(matter: Matter, question: string): Promise<{ terms: string; cost: number }> {
  try {
    const r = await llm({
      purpose: 'chat.search', model: config.models.fast, effort: 'low', schema: TermsSchema,
      system: `You turn a lawyer's question into search keywords for a lexical search over the matter's documents. Give 8 to 20 single words or short phrases the documents themselves would likely use: technical and defined terms, synonyms, the names of the people, organisations, systems and document types involved, and units for any measurement asked about. Do not answer the question. ${UNTRUSTED_CONTENT_RULE}`,
      prompt: `MATTER: ${matter.name}. ${String((matter as any).objective || '').slice(0, 600)}

QUESTION: ${question}`,
    });
    return { terms: r.data.terms.join(' '), cost: r.costUsd };
  } catch (e: any) {
    console.error('[chat] search terms skipped:', e?.message || e);
    return { terms: '', cost: 0 };
  }
}

const AnswerSchema = z.object({
  answer: z.string().describe('Markdown answer. Cite passages inline as [P1], [P2], knowledge graph quotes as [G1], [G2]; cite register issues as [I:<issue id>]. Be direct; lead with the answer.'),
  used_passages: z.array(z.string()),
  proposed_objective: z.string().describe('If the lawyer is asking Nyaya Setu to DO multi-step work, restate it as an objective Nyaya Setu can plan; else ""'),
  follow_ups: z.array(z.string()).max(3),
  remember: z.array(z.object({
    scope: z.enum(['matter', 'firm']).describe('"firm" only when the lawyer says it applies to all matters or is firm policy'),
    kind: z.enum(['preference', 'standard', 'fact']),
    text: z.string().describe('One short standing instruction or fact, written as a note to yourself, e.g. "Client prefers updates in Spanish"'),
  })).max(3).describe('Durable preferences, instructions or facts the lawyer just stated that should shape future work. Empty unless the lawyer said something new worth keeping.'),
});

// Attachments: read in full (within budget) rather than retrieved, and photos
// go to the model as images.
const ATTACH_BUDGET = 80_000;
const MAX_IMAGES = 5;

async function readAttachments(matter: Matter, attachments: { source: string; name?: string }[]) {
  const pb = await db();
  const passages: Passage[] = [];
  const images: NonNullable<Parameters<typeof llm>[0]['images']> = [];
  const notes: string[] = [];
  const list = attachments.slice(0, 10);
  const perFile = Math.floor(ATTACH_BUDGET / Math.max(1, list.length));
  for (const a of list) {
    let src: Source;
    try { src = await pb.collection('sources').getOne<Source>(a.source); } catch { notes.push(`${a.name || 'A file'} could not be found.`); continue; }
    if (src.matter !== matter.id) continue;
    if (!['indexed', 'reviewing', 'reviewed'].includes(src.status)) {
      try { await ingestSource(src, matter.firm); src = await pb.collection('sources').getOne<Source>(src.id); } catch (e: any) {
        notes.push(`${src.filename || src.title} could not be read: ${String(e?.message || e).slice(0, 160)}`);
        continue;
      }
    }
    const mime = String((src as any).mime || mimeFor(src.filename || ''));
    if (mime.startsWith('image/') && images.length < MAX_IMAGES) {
      try {
        const img = await normaliseImage(src.filename || 'image', await downloadSource(src));
        const jpeg = await imageAsJpeg(img.buf, img.magic);
        if (jpeg) images.push({ mediaType: 'image/jpeg', data: jpeg.toString('base64') });
      } catch { /* the text read at ingest (if any) still stands */ }
    }
    const { text, segments } = await loadText(src.id).catch(() => ({ text: '', segments: [] as any[] }));
    // Spreadsheets and images have no sections: address them by sheet or as the image.
    const sheets: string[] = Array.isArray(src.meta?.sheets) ? src.meta.sheets : [];
    const where = (seg: any) => mime.startsWith('image/') ? (seg.page && src.meta?.frames ? `page ${seg.page}` : 'image')
      : sheets.length && seg.page ? `sheet "${sheets[seg.page - 1] || seg.page}"`
      : `${seg.locator}${seg.page ? ` p.${seg.page}` : ''}`;
    let used = 0;
    let cur: Passage | null = null;
    const flush = () => { if (cur) { passages.push(cur); used += cur.text.length; cur = null; } };
    for (const seg of segments) {
      if (used + (cur?.text.length || 0) >= perFile) break;
      const body = text.slice(seg.start, seg.end);
      if (cur && cur.text.length + body.length > 1400) flush();
      if (!cur) cur = { key: '', source: src.id, title: src.title, locator: where(seg), text: body, start: seg.start, end: seg.end, score: 0 };
      else { cur.text = text.slice(cur.start, seg.end); cur.end = seg.end; }
    }
    flush();
    if (used < text.length * 0.95 && text.length > perFile) notes.push(`Only the first part of ${src.title} fits in one answer (about ${Math.round((used / text.length) * 100)}%). Ask about a specific section for the rest.`);
  }
  return { passages, images, notes };
}

/**
 * How the knowledge graph takes part in an answer.
 * off: no graph. brief: the graph's cross-document findings go into the prompt
 * (no extra model call). research: Nyaya Setu also explores the graph with tools first.
 * auto: research when the question is about connections, otherwise brief.
 */
export type GraphMode = 'off' | 'brief' | 'research' | 'auto';
export interface ComposeOpts { history?: { id?: string; role: string; content: string }[]; attachments?: { source: string; name?: string }[]; graph?: GraphMode; /** Accuracy check before the lawyer sees the answer (default on). */ verify?: boolean }

/** Nyaya Setu's answer to one question, without touching the conversation. Used by answerMessage and the benchmark. */
export async function composeAnswer(matter: Matter, question: string, opts: ComposeOpts = {}) {
  const pb = await db();
  const t0 = Date.now();
  const timings: Record<string, number> = {};
  const history = opts.history || [];
  // The firm switch wins over any requested mode.
  const mode: GraphMode = (await graphEnabled(matter.firm)) ? (opts.graph || 'auto') : 'off';
  {
    const attached = opts.attachments?.length ? await readAttachments(matter, opts.attachments) : { passages: [], images: [], notes: [] };
    const attachedIds = new Set(attached.passages.map((p) => p.source));
    const ask = question + ' ' + history.slice(-2).map((h) => h.content).join(' ');
    const [search, issues, deadlines, approvals, plans, graph] = await Promise.all([
      searchTerms(matter, ask.slice(0, 3000)),
      loadIssues(matter.id, 'status != "superseded"'),
      pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matter.id }), sort: 'due' }),
      pb.collection('approvals').getFullList<any>({ filter: pb.filter('matter = {:m} && status = "pending"', { m: matter.id }) }),
      pb.collection('plans').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matter.id }), sort: '-created' }),
      mode === 'off' ? null : loadGraph(matter.id).catch(() => null),
    ]);
    // The question's own words count double; the expansion only adds recall.
    const retrieved = await retrieve(matter.id, `${ask} ${question} ${search.terms}`);
    const gs = graph ? graphSession(graph) : null;
    const passages = [...attached.passages, ...retrieved.filter((p) => !attachedIds.has(p.source)).slice(0, attached.passages.length ? 6 : 10)]
      .map((p, i) => ({ ...p, key: `P${i + 1}` }));
    const fromAttachments = passages.slice(0, attached.passages.length);
    const fromRecord = passages.slice(attached.passages.length);
    const steps = plans[0] ? await pb.collection('plan_steps').getFullList<any>({ filter: pb.filter('plan = {:p}', { p: plans[0].id }), sort: 'seq' }) : [];
    const state = [
      `MATTER STATE`,
      `Health: ${JSON.stringify(matter.health || {})}`,
      `Latest plan (${plans[0]?.status || 'none'}): ${plans[0]?.objective || ''}`,
      ...steps.map((s) => `  - [${s.status}] ${s.title}${s.progress_note ? `, ${s.progress_note}` : ''}`),
      `Issues (${issues.length}):`,
      ...issues.sort(bySeverity).slice(0, 40).map((i) => `  - [I:${i.id}] ${i.severity.toUpperCase()} ${i.status} · ${i.title} · ${i.counterparty} ${i.section} · consent ${i.consent_required}${i.resolution ? ` · DECIDED: ${i.resolution}` : ''} · next: ${i.action_required.split('\n')[0]}`),
      `Calendar: ${deadlines.map((d) => `${d.title} (${d.due ? String(d.due).slice(0, 10) : d.due_text}; ${d.status})`).join('; ') || 'none'}`,
      `Approvals waiting: ${approvals.map((a) => a.title).join('; ') || 'none'}`,
    ].join('\n');
    const convo = history.map((h) => `${h.role === 'user' ? 'Lawyer' : 'Nyaya Setu'}: ${h.content.slice(0, 1500)}`).join('\n');
    const render = (ps: Passage[], max: number) => ps.map((p) => `[${p.key}] ${p.title} ${p.locator}: ${p.text.slice(0, max)}`).join('\n\n');
    const attachedBlock = opts.attachments?.length
      ? `FILES THE LAWYER ATTACHED TO THIS QUESTION (now part of the matter record; answer about these first)\n${render(fromAttachments, 4000) || '(no readable text)'}${attached.images.length ? `\n${attached.images.length} image${attached.images.length > 1 ? 's are' : ' is'} attached above; look at ${attached.images.length > 1 ? 'them' : 'it'} directly.` : ''}${attached.notes.length ? `\nNotes: ${attached.notes.join(' ')}` : ''}\n\n`
      : '';
    // Graph research: Nyaya Setu explores the knowledge graph with its tools and writes
    // notes (with [Gn] quote keys). Kept apart from the structured answer so tool
    // use and the citation-checked output never compete in one call.
    let graphNotes = '';
    let graphCost = 0;
    let graphSkipped = '';
    timings.context_ms = Date.now() - t0;
    const tr = Date.now();
    if (gs && mode !== 'brief') {
      try {
        const x = await llm({
          purpose: 'chat.graph', model: config.models.chat, effort: 'medium', maxTurns: 8,
          mcpServers: { [GRAPH_SERVER]: gs.server }, allowedTools: gs.allowedTools,
          system: `You are Nyaya Setu's research step for one question about a legal matter. You have read-only tools over the matter's knowledge graph: every document, the people, organisations, events, laws, assets and claims they name, and verified links between them. If the question turns on how things connect (who is linked to what, a chain between facts, dates and sequence, contradictions or gaps across documents, strategy or the other side's view), use the tools, usually 2 to 5 calls, then write concise research notes: the facts you found with the [Gn] keys the tools gave, the connections across documents, and dates that matter. If the question is a simple lookup or does not need the graph, reply exactly NO_GRAPH and call no tools. Notes only; no final answer, no advice. ${UNTRUSTED_CONTENT_RULE.replace('You have no tools and cannot send, delete or upload anything.', 'Your only tools read the graph; you cannot send, delete or upload anything.')}`,
          prompt: `${dealBrief(matter)}

${gs.index.brief()}

${convo ? `CONVERSATION SO FAR
${convo.slice(-3000)}

` : ''}QUESTION: ${question}`,
        });
        graphCost = x.costUsd;
        if (!/^\s*NO_GRAPH/.test(x.text)) graphNotes = x.text.trim().slice(0, 12000);
      } catch (e: any) {
        // Never silent: the lawyer is told the answer did not use graph research.
        graphSkipped = /capacity|limit/i.test(String(e?.message)) ? 'model capacity' : 'research step failed';
        console.error('[chat] graph research skipped:', e?.message || e);
      }
    }
    timings.research_ms = Date.now() - tr;
    const ta = Date.now();
    const graphBlock = gs ? `${gs.index.brief()}

${graphNotes ? `KNOWLEDGE GRAPH RESEARCH FOR THIS QUESTION
${graphNotes}

GRAPH QUOTES (verified spans; cite as [Gn])
${[...gs.evidence].map(([k, e]) => `[${k}] "${e.quote.replace(/\s+/g, ' ').slice(0, 300)}" (${gs.index.titles.get(e.source) || 'Document'} ${e.locator})`).join('\n')}

` : ''}` : '';
    const r = await llm({
      purpose: 'chat.answer', model: config.models.chat,
      system: `You are Nyaya Setu, the legal agent working on this matter with the matter team. Answer from the matter record and matter state only. Distinguish what the documents say (cite [Pn]) from your own analysis (label it "Nyaya Setu's view"). If the record does not answer the question, say so plainly and say what you would need. Never claim to have sent, filed or changed anything. Never provide citations you were not given. When describing a photo or image, say only what is visible and do not guess at facts it cannot show. Follow the FIRM STANDARDS and MATTER MEMORY in the brief as standing instructions. ${gs ? `The brief includes the matter's knowledge graph (cross-document findings) and, when relevant, graph research for this question. Cite graph quotes as [Gn] exactly as given, and say when a point comes from connecting documents rather than from one document. Do not describe your research process, the graph research notes or their caveats; if a detail is not confirmed by a quote you were given, simply do not rely on it. ` : ''}Use "remember" only for something the lawyer stated that should shape future work on this matter (a preference, instruction or key fact not already in memory); leave it empty for ordinary questions. ${UNTRUSTED_CONTENT_RULE}`,
      prompt: `${dealBrief(matter)}\n\n${state}\n\n${graphBlock}${attachedBlock}PASSAGES FROM THE MATTER RECORD\n${render(fromRecord, 1400) || '(no matching passages)'}\n\n${convo ? `CONVERSATION SO FAR\n${convo}\n\n` : ''}LAWYER: ${question}`,
      schema: AnswerSchema, effort: 'medium',
      ...(attached.images.length ? { images: attached.images } : {}),
    });
    timings.answer_ms = Date.now() - ta;
    // Accuracy check: every claim against the exact text it cites.
    const tv = Date.now();
    let verification: Verification | null = null;
    if (opts.verify !== false) {
      const evidence: Evidence[] = [
        ...passages.map((p) => ({ key: p.key, label: `${p.title} ${p.locator}`, text: p.text })),
        ...(gs && graphNotes ? [...gs.evidence].map(([k, e]) => ({ key: k, label: `${gs.index.titles.get(e.source) || 'Document'} ${e.locator}`, text: e.quote })) : []),
      ];
      const { v } = await verifyAnswer({
        question, answer: r.data.answer, used: r.data.used_passages, evidence, state,
        search: async (q) => {
          const more = (await retrieve(matter.id, q, 6)).filter((m) => !passages.some((p) => p.source === m.source && p.start === m.start));
          const out: Evidence[] = [];
          for (const m of more.slice(0, 4)) {
            const key = `P${passages.length + 1}`;
            passages.push({ ...m, key });
            out.push({ key, label: `${m.title} ${m.locator}`, text: m.text });
          }
          return out;
        },
      });
      verification = v;
      r.data.answer = v.answer + verificationNote(v);
      r.data.used_passages = v.used;
    }
    timings.verify_ms = Date.now() - tv;
    const used = new Set(r.data.used_passages);
    const cited = passages.filter((p) => used.has(p.key) || r.data.answer.includes(`[${p.key}]`));
    const citations = cited.map((p) => ({ key: p.key, source: p.source, label: `${p.title} ${p.locator}`, locator: p.locator, quote: p.text.slice(0, 600), start: p.start, end: p.end, verified: true }));
    if (gs) for (const [key, e] of gs.evidence) {
      if (!used.has(key) && !r.data.answer.includes(`[${key}]`)) continue;
      citations.push({ key, source: e.source, label: `${gs.index.titles.get(e.source) || 'Document'} ${e.locator}`, locator: e.locator, quote: e.quote.slice(0, 600), start: e.start, end: e.end, verified: e.verified });
    }
    timings.total_ms = Date.now() - t0;
    const trail = gs?.trail || [];
    return {
      data: r.data, citations, trail, timings, model: r.model, mode: gs ? (graphNotes ? 'research' : 'brief') : 'off', graphSkipped,
      verification, cost: { answer: r.costUsd, research: graphCost, search: search.cost, verify: verification?.cost || 0, total: r.costUsd + graphCost + search.cost + (verification?.cost || 0) },
      tokensIn: r.tokensIn, tokensOut: r.tokensOut, requestHash: r.requestHash, resultHash: r.resultHash,
      passages: cited.map((c) => `${c.title} ${c.locator}`), images: attached.images.length,
    };
  }
}

export interface ChatResult { reply: string; status: 'complete' | 'failed'; answer: string; citations: any[]; verification?: string; graph_steps: number }

export async function answerMessage(msg: any): Promise<ChatResult> {
  const pb = await db();
  const matter = await loadMatter(msg.matter);
  await pb.collection('messages').update(msg.id, { status: 'running' });
  // The reply names the person who asked: the phone notice "Nyaya Setu has answered" goes to them.
  // Threads lay messages out by role, so a Nyaya Setu reply with a user still reads as Nyaya Setu's.
  const reply = await pb.collection('messages').create({ matter: matter.id, role: 'lisa', content: '', status: 'running', user: msg.user || '' });
  try {
    await assertBudget(matter.firm);
    const history = (await pb.collection('messages').getList<any>(1, 12, { filter: pb.filter('matter = {:m} && status = "complete"', { m: matter.id }), sort: '-created' })).items.reverse();
    const c = await composeAnswer(matter, msg.content, { history: history.filter((h) => h.id !== msg.id), attachments: Array.isArray(msg.attachments) ? msg.attachments : [] });
    const r = { data: c.data, costUsd: c.cost.answer, model: c.model, tokensIn: c.tokensIn, tokensOut: c.tokensOut, requestHash: c.requestHash, resultHash: c.resultHash };
    const { citations } = c;
    const graphCost = c.cost.research + (c.cost.search || 0) + (c.cost.verify || 0);
    const actions: any[] = [];
    if (c.verification) {
      const v = c.verification;
      const label = v.status === 'verified' ? `Accuracy check: ${v.checked} statement${v.checked === 1 ? '' : 's'} confirmed against the cited sources`
        : v.status === 'corrected' ? `Accuracy check: corrected ${v.fixed} statement${v.fixed === 1 ? '' : 's'}; all ${v.checked} now confirmed against the cited sources`
        : v.status === 'partly_verified' ? `Accuracy check: ${v.unverified.length} statement${v.unverified.length === 1 ? '' : 's'} could not be confirmed (listed in the answer)`
        : 'Accuracy check could not run on this answer';
      actions.push({ kind: 'verification', status: v.status, label, checked: v.checked, fixed: v.fixed, unverified: v.unverified.length });
    }
    if (c.graphSkipped) actions.push({ kind: 'graph_skipped', label: `Knowledge graph research was unavailable (${c.graphSkipped}), so this answer uses document passages only.` });
    if (c.trail.length) {
      const nodes = [...new Set(c.trail.flatMap((t) => t.nodes))].slice(0, 60);
      actions.push({ kind: 'graph', label: `Explored the knowledge graph in ${c.trail.length} step${c.trail.length > 1 ? 's' : ''}`, steps: c.trail.map((t) => t.label), nodes });
    }
    if (r.data.proposed_objective) actions.push({ kind: 'objective', label: 'Run this as a plan', objective: r.data.proposed_objective });
    for (const f of r.data.follow_ups) actions.push({ kind: 'ask', label: f });
    if (r.data.remember?.length) {
      try {
        const saved = await remember({ firm: matter.firm, matter: matter.id, user: msg.user, message: msg.id, items: r.data.remember });
        for (const s of saved) {
          actions.push({ kind: 'remembered', label: s.text, memory: s.id, scope: s.scope });
          await audit({ firm: matter.firm, matter: matter.id, type: s.scope === 'firm' ? 'memory.suggested' : 'memory.learned', summary: s.scope === 'firm' ? `Nyaya Setu suggested a firm standard: "${s.text.slice(0, 140)}"` : `Nyaya Setu will remember for this matter: "${s.text.slice(0, 140)}"`, resourceType: 'memory', resourceId: s.id });
        }
      } catch (e: any) { console.error('[chat] remember failed:', e?.message || e); }
    }
    await pb.collection('messages').update(reply.id, { content: r.data.answer, citations, actions, status: 'complete', cost_usd: r.costUsd + graphCost });
    await pb.collection('messages').update(msg.id, { status: 'complete' });
    const done: ChatResult = { reply: reply.id, status: 'complete', answer: r.data.answer, citations, verification: c.verification?.status, graph_steps: c.trail.length };
    await audit({ firm: matter.firm, matter: matter.id, type: 'model.call', summary: `Answered a question from the matter record${msg.attachments?.length ? ` with ${msg.attachments.length} attached file${msg.attachments.length > 1 ? 's' : ''}` : ''} · ${r.model}`, model: r.model, costUsd: r.costUsd + graphCost, tokensIn: r.tokensIn, tokensOut: r.tokensOut, requestHash: r.requestHash, resultHash: r.resultHash, resourceType: 'message', resourceId: reply.id, detail: { passages: c.passages, images: c.images, graph_steps: c.trail.map((t) => t.label), graph_mode: c.mode, graph_skipped: c.graphSkipped || undefined, verification: c.verification ? { status: c.verification.status, checked: c.verification.checked, fixed: c.verification.fixed, unverified: c.verification.unverified } : undefined, timings: c.timings } });
    return done;
  } catch (err: any) {
    await pb.collection('messages').update(reply.id, { content: err instanceof BudgetError ? err.message : 'I could not complete that answer. The error has been logged; please try again.', status: 'failed', error: String(err?.message || err).slice(0, 1500) });
    await pb.collection('messages').update(msg.id, { status: 'failed' });
    return { reply: reply.id, status: 'failed', answer: err instanceof BudgetError ? err.message : 'Nyaya Setu could not complete that answer.', citations: [], graph_steps: 0 };
  }
}
