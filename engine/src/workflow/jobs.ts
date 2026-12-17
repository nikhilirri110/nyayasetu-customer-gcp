// Background work a lawyer asked for (lisa_jobs): read an email, extract a
// hearing note, draft a closure, build a hearing bundle. The app queues a job;
// the scheduler claims it with a lease (a crash re-queues it, at most 3 tries)
// and the page follows the job live. Every model call obeys the matter's client
// AI policy and the firm's budget, and is metered in the audit trail. Whatever
// Nyaya Setu extracts becomes a proposal: nothing changes until a lawyer approves.
import { z } from 'zod';
import { db } from '../pb.js';
import { llm, UNTRUSTED_CONTENT_RULE } from '../llm.js';
import { config } from '../config.js';
import { COUNTRY, terms } from '../country.js';
import { audit, canonicalJson, sha256 } from '../audit.js';
import { assertBudget } from '../budget.js';
import { decide as policyDecide } from '../policy.js';
import { loadMatter, loadIssues, bySeverity, type Matter } from '../matter.js';
import { dealBrief } from '../capabilities/review.js';
import { saveWorkProduct } from '../capabilities/workproduct.js';
import { loadGraph } from '../graph/tools.js';
import { email as readEmail } from '../quick.js';
import { loadConnector } from './connector.js';
import { getMessage } from './mail.js';
import { firmRecord, flagOn } from './flags.js';
import { localDate, validTz, zonedInstant } from './time.js';
import { partyNames } from './triage-rules.js';
import { parseDueText, quoteFound, redactCard, shortTitle } from './text.js';
import { conversationFailed, processConversation } from '../conversation.js';
import { backfillJourneys, syncJourney } from './journey.js';

export interface Job { id: string; firm: string; user: string; matter: string; kind: string; ref: string; input: any; attempts: number }

async function meter(firm: string, matter: string | undefined, r: { model: string; costUsd: number; tokensIn: number; tokensOut: number; requestHash: string; resultHash: string }, summary: string, user: string, surface: string) {
  await audit({ firm, matter, type: 'model.call', actorType: 'lisa', actorLabel: 'Nyaya Setu', summary, model: r.model, costUsd: r.costUsd, tokensIn: r.tokensIn, tokensOut: r.tokensOut, requestHash: r.requestHash, resultHash: r.resultHash, detail: { surface, user } });
}

async function guardMatter(m: Matter, capability = 'matter.brief') {
  const firm = await firmRecord(m.firm);
  const d = policyDecide(capability, m, firm);
  if (d.rule === 'blocked') throw Object.assign(new Error(d.reason), { status: 403 });
  await assertBudget(m.firm);
}

async function propose(p: { firm: string; matter?: string; user: string; source_kind: string; source_id: string; change: string; title: string; payload: any; rationale?: string; evidence?: any[]; confidence?: number; required_role?: string }) {
  const pb = await db();
  return pb.collection('proposals').create({ ...p, matter: p.matter || '', payload_hash: sha256(canonicalJson(p.payload)), required_role: p.required_role || 'any', status: 'pending', title: p.title.slice(0, 490), rationale: (p.rationale || '').slice(0, 3900) });
}

// ── email_read: summary, requests, deadlines and a draft reply ────────────

/** The email text plus what is attached (names and sizes; the files are read only once imported into a matter). */
export function withAttachments(msg: { text: string; attachments: { name: string; size: number }[] }): string {
  if (!msg.attachments.length) return msg.text;
  const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return `${msg.text}

[Attached to this email, not read yet; the lawyer can import them into the matter: ${msg.attachments.map((a) => `${a.name} (${kb(a.size)})`).join(', ')}]`;
}

async function emailRead(job: Job) {
  const pb = await db();
  const item = await pb.collection('inbox_items').getOne<any>(job.ref);
  if (item.user !== job.user) throw new Error('Not your email');
  if (item.queue === 'quarantine') throw new Error('Quarantined email is not read by Nyaya Setu. Release it first if you trust it.');
  const c = await loadConnector(item.connector);
  const msg = await getMessage(c, item.message_id);
  const matter = job.matter || item.matter || undefined;
  const user = await pb.collection('users').getOne<any>(job.user, { fields: 'id,name' });
  const r: any = await readEmail({ firm: job.firm, user: { id: user.id, name: user.name }, matter, from: msg.from.name ? `${msg.from.name} <${msg.from.email}>` : msg.from.email, subject: msg.subject, body: withAttachments(msg), instruction: job.input?.instruction || (item.queue === 'leads' || item.category === 'new_lead' ? 'This may be a prospective client. Draft a short, courteous reply that asks only for what the firm needs to run a conflict check and assess the matter (full names of all parties, a short description, key dates, documents). Do not give legal advice and do not mention any other client or matter.' : ''), surface: 'inbox' });
  const read = { summary: r.summary, requests: r.requests, deadlines: r.deadlines, reply: r.reply, injection_warning: r.injection_warning, at: new Date().toISOString() };
  await pb.collection('inbox_items').update(item.id, { read, ...(item.status === 'new' ? { status: 'reviewed' } : {}) });
  let proposals = 0;
  if (matter) {
    for (const d of r.deadlines || []) {
      const due = parseDueText(String(d.due_text || ''), new Date(item.received_at || Date.now()));
      const st = shortTitle(d.title);
      await propose({ firm: job.firm, matter, user: job.user, source_kind: 'email', source_id: item.id, change: 'add_deadline', title: `Add ${/hearing/i.test(d.title) ? 'hearing' : 'deadline'}: ${st.title}`, payload: { title: st.title, due: due || '', due_text: d.due_text, kind: /hearing|listed|next date/i.test(d.title) ? 'hearing' : /fil(e|ing)|submit|reply|rejoinder|written statement/i.test(d.title) ? 'filing' : 'other', origin: 'email' }, rationale: `From the email "${String(item.subject).slice(0, 200)}" (${item.from_email})${st.detail ? `. Note: ${st.detail}` : ''}`, evidence: [{ quote: String(d.due_text || '').slice(0, 300), source: 'email' }], confidence: due ? 0.7 : 0.4 });
      proposals++;
    }
  }
  return { read, proposals };
}

// ── hearing_extract: outcome, next date, directions, tasks ────────────────

const HearingSchema = z.object({
  outcome: z.string().describe('What happened at the hearing, 1 to 3 plain sentences, only from the note'),
  next_date: z.object({ date: z.string().describe('YYYY-MM-DD or empty'), time: z.string().describe('HH:MM 24h or empty'), purpose: z.string(), quote: z.string().describe('The exact words in the note that give the next date, or empty') }),
  directions: z.array(z.object({ text: z.string(), quote: z.string() })).describe('Directions or orders of the court, and commitments made'),
  tasks: z.array(z.object({ title: z.string(), owner: z.string().describe('Name of the team member who should do it, or empty'), due: z.string().describe('YYYY-MM-DD or empty'), quote: z.string() })),
  deadlines: z.array(z.object({ title: z.string(), due: z.string().describe('YYYY-MM-DD'), kind: z.enum(['filing', 'other']), quote: z.string() })).describe('Filing or compliance deadlines set at the hearing (not the next hearing itself)'),
});

async function hearingExtract(job: Job) {
  const pb = await db();
  const note = await pb.collection('hearing_notes').getOne<any>(job.ref);
  const m = await loadMatter(note.matter);
  await guardMatter(m);
  await pb.collection('hearing_notes').update(note.id, { status: 'extracting', error: '' });
  // By firm, kept to the team here: one "id = x" clause per member can outgrow PocketBase's filter limit.
  const teamIds = new Set<string>(m.team || []);
  const team = teamIds.size ? (await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: m.firm }), fields: 'id,name,timezone' })).filter((u) => teamIds.has(u.id)) : [];
  const author = team.find((u) => u.id === note.user);
  const tz = validTz(author?.timezone);
  // The author's local date: held_on is a date at 12:00 UTC or the instant the note was taken.
  const held = localDate(new Date(String(note.held_on || note.created).replace(' ', 'T')), tz);
  const r = await llm({
    purpose: 'hearing.extract', model: config.models.review,
    system: `You are Nyaya Setu, reading a ${COUNTRY.lawyer}'s own notes from a court hearing. Extract only what the note says: the outcome, the next date of hearing, the court's directions and commitments, tasks for the team and any filing deadlines. Resolve relative dates ("in two weeks", "next Tuesday") from the hearing date. For every item copy the exact words from the note into "quote". If something is not in the note, leave it empty: never guess a date. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `${dealBrief(m)}\n\nTEAM: ${team.map((u) => u.name).join(', ')}\nHEARING DATE: ${held}\n\n<note>\n${String(note.text).slice(0, 50000)}\n</note>`,
    schema: HearingSchema, effort: 'medium',
  });
  await meter(m.firm, m.id, r, 'Read hearing notes', job.user, 'hearing_capture');
  const d = r.data;
  const ev = (q: string) => [{ quote: q.slice(0, 500), source: 'hearing_note', locator: note.id, verified: quoteFound(note.text, q) }];
  const conf = (q: string) => (quoteFound(note.text, q) ? 0.85 : 0.5);
  let n = 0;
  // A next date the advocate already put on the matter (the hearing update screen) is not proposed again.
  const nextOnFile = /^\d{4}-\d{2}-\d{2}$/.test(d.next_date.date)
    ? (await pb.collection('deadlines').getList(1, 1, { filter: pb.filter('matter = {:m} && kind = "hearing" && status = "open" && due >= {:s} && due <= {:e}', { m: m.id, s: `${d.next_date.date} 00:00:00.000Z`, e: `${d.next_date.date} 23:59:59.999Z` }), fields: 'id' })).items.length > 0
    : false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d.next_date.date) && !nextOnFile) {
    const [y, mo, dd] = d.next_date.date.split('-').map(Number);
    const [hh, mi] = /^\d{1,2}:\d{2}$/.test(d.next_date.time) ? d.next_date.time.split(':').map(Number) : [10, 30];
    const due = zonedInstant(y, mo, dd, hh, mi, tz).toISOString();
    await propose({ firm: m.firm, matter: m.id, user: job.user, source_kind: 'hearing_note', source_id: note.id, change: 'add_deadline', title: `Next hearing ${d.next_date.date}${d.next_date.purpose ? `: ${d.next_date.purpose}` : ''}`, payload: { title: `Hearing${d.next_date.purpose ? `: ${d.next_date.purpose}` : ''}`, due, kind: 'hearing', origin: 'hearing_note', all_day: !d.next_date.time, note: `From hearing notes of ${held}` }, rationale: 'Next date of hearing from your notes', evidence: ev(d.next_date.quote), confidence: conf(d.next_date.quote) });
    n++;
  }
  for (const x of d.deadlines) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.due)) continue;
    const [y, mo, dd] = x.due.split('-').map(Number);
    const st = shortTitle(x.title);
    await propose({ firm: m.firm, matter: m.id, user: job.user, source_kind: 'hearing_note', source_id: note.id, change: 'add_deadline', title: `Deadline ${x.due}: ${st.title}`, payload: { title: st.title, due: new Date(Date.UTC(y, mo - 1, dd, 12)).toISOString(), kind: x.kind, origin: 'hearing_note', all_day: true }, rationale: `Set at the hearing${st.detail ? `. Note: ${st.detail}` : ''}`, evidence: ev(x.quote), confidence: conf(x.quote) });
    n++;
  }
  for (const t of d.tasks) {
    const owner = t.owner ? team.find((u) => u.name.toLowerCase().includes(t.owner.toLowerCase()) || t.owner.toLowerCase().includes(u.name.split(' ')[0].toLowerCase())) : null;
    const [y, mo, dd] = /^\d{4}-\d{2}-\d{2}$/.test(t.due) ? t.due.split('-').map(Number) : [0, 0, 0];
    const st = shortTitle(t.title);
    await propose({ firm: m.firm, matter: m.id, user: job.user, source_kind: 'hearing_note', source_id: note.id, change: 'add_task', title: `Task${owner ? ` for ${owner.name}` : ''}: ${st.title}`, payload: { title: st.title, assignee: owner?.id || '', due: y ? new Date(Date.UTC(y, mo - 1, dd, 12)).toISOString() : '', origin: 'hearing_note', origin_id: note.id }, rationale: (owner ? `Owner from your notes: ${t.owner}` : t.owner ? `Owner "${t.owner}" is not on the team; choose one when you approve` : 'No owner named in the notes') + (st.detail ? `. Note: ${st.detail}` : ''), evidence: ev(t.quote), confidence: conf(t.quote) });
    n++;
  }
  const extracted = { outcome: d.outcome, next_date: d.next_date.date, directions: d.directions.map((x) => ({ text: x.text, quote: x.quote, verified: quoteFound(note.text, x.quote) })), proposals: n };
  await pb.collection('hearing_notes').update(note.id, { status: 'extracted', extracted });
  await audit({ firm: m.firm, matter: m.id, type: 'hearing.extracted', actorType: 'lisa', summary: `Nyaya Setu read the hearing notes of ${held}: ${n} proposed update${n === 1 ? '' : 's'}`, resourceType: 'hearing_note', resourceId: note.id });
  return { proposals: n };
}

// ── closure_draft: closure report, lessons learned, knowledge card ────────

const ClosureSchema = z.object({
  report: z.string().describe('Case Closure Report in markdown: ## Summary, ## Chronology, ## Key documents, ## Key arguments and positions, ## Outcome, ## Remaining obligations. Only from the record.'),
  lessons: z.string().describe('Lessons learned in markdown: ## What worked, ## What caused delay, ## What was missing at intake, ## What to do differently. Only from the record; say so where the record is silent.'),
  card: z.object({
    title: z.string().describe('A general, reusable lesson title with no names'),
    body: z.string().describe('The reusable lesson in 80 to 250 words, generalised: no client, party, person or company names, no case numbers, amounts only as ranges'),
    jurisdiction: z.string(), court: z.string(), practice: z.string(), decided: z.string().describe('YYYY-MM or empty'),
    limitations: z.string().describe('When this lesson may not apply'),
    removed: z.array(z.string()).describe('Every name, number and identifying detail you left out of the card'),
  }),
});

async function closureDraft(job: Job) {
  const pb = await db();
  const m = await loadMatter(job.matter);
  await guardMatter(m, 'memo.draft');
  const [sources, issues, deadlines, notes, wps, tasks] = await Promise.all([
    pb.collection('sources').getFullList<any>({ filter: pb.filter('matter = {:m} && status != "failed"', { m: m.id }), sort: 'received_at,created', fields: 'id,title,doc_type,kind,summary,received_at,created' }),
    loadIssues(m.id, 'status != "superseded"'),
    pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: m.id }), sort: 'due' }),
    pb.collection('hearing_notes').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: m.id }), sort: 'held_on', fields: 'held_on,created,text,extracted' }),
    pb.collection('work_products').getFullList<any>({ filter: pb.filter('matter = {:m} && status != "superseded"', { m: m.id }), fields: 'title,kind,status,version' }),
    pb.collection('tasks').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: m.id }), fields: 'title,status,due' }),
  ]);
  const client = m.client ? await pb.collection('clients').getOne<any>(m.client, { fields: 'name' }).catch(() => null) : null;
  const record = [
    `DOCUMENTS (${sources.length}):`, ...sources.slice(-80).map((s) => `- ${String(s.received_at || s.created).slice(0, 10)} ${s.title}${s.doc_type ? ` [${s.doc_type}]` : ''}: ${String(s.summary || '').slice(0, 300)}`),
    `\nISSUES:`, ...issues.sort(bySeverity).slice(0, 40).map((i) => `- [${i.severity}, ${i.status}] ${i.title}${i.resolution ? `. Decision: ${i.resolution}` : ''}`),
    `\nDATES:`, ...deadlines.map((d) => `- ${String(d.due).slice(0, 10)} ${d.kind}: ${d.title} (${d.status})`),
    `\nHEARING NOTES:`, ...notes.map((n) => `- ${String(n.held_on || n.created).slice(0, 10)}: ${String(n.extracted?.outcome || n.text).slice(0, 600)}`),
    `\nWORK PRODUCT:`, ...wps.map((w) => `- ${w.title} (${w.kind}, v${w.version}, ${w.status})`),
    `\nTASKS:`, ...tasks.map((t) => `- ${t.title} (${t.status})`),
    `\nCLOSURE NOTE FROM THE PARTNER: ${String(job.input?.note || '').slice(0, 2000) || 'none'}`,
    // The result the advocate recorded (round 2 closing), when there is one.
    ...((m as any).outcome?.disposal ? [`\nRESULT RECORDED BY THE ADVOCATE: ${(m as any).outcome.disposal} on ${(m as any).outcome.decided_on}, ${(m as any).outcome.result} for our client${(m as any).outcome.summary ? `. Reasons: ${String((m as any).outcome.summary).slice(0, 600)}` : ''}${(m as any).client_instruction?.decision ? `. Client instruction: ${(m as any).client_instruction.decision}` : ''}`] : []),
  ].join('\n');
  const r = await llm({
    purpose: 'closure.draft', model: config.models.drafting,
    system: `You are Nyaya Setu, closing a matter for ${COUNTRY.a} law firm. Write from the record only; where the record does not say, write "Not in the record". Three outputs: a Case Closure Report for the file, Lessons Learned for the team, and a Knowledge Card for the whole firm. The card must be generalised and anonymous: no client, party, person or company names, no case or matter numbers, no exact amounts; list everything you removed. Nothing here is legal advice to a client. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `${dealBrief(m)}\nClient: ${client?.name || 'n/a'}\nJurisdictions: ${(m.jurisdictions || []).join(', ') || 'n/a'}\n\n${record.slice(0, 120000)}`,
    schema: ClosureSchema, effort: 'high',
  });
  await meter(m.firm, m.id, r, 'Drafted the closure report, lessons learned and knowledge card', job.user, 'closure');
  const ctx = { matter: m, plan: { id: '' }, step: { id: '' } } as any;
  const report = await saveWorkProduct(ctx, { kind: 'closure_report', title: `Case closure report: ${m.name}`, content: `# Case Closure Report: ${m.name}\n\n_Drafted by Nyaya Setu from the ${terms().matter} record on ${new Date().toISOString().slice(0, 10)}. Review before relying on it._\n\n${r.data.report}` });
  const lessons = await saveWorkProduct(ctx, { kind: 'lessons_learned', title: `Lessons learned: ${m.name}`, content: `# Lessons Learned: ${m.name}\n\n${r.data.lessons}` });
  let card = '';
  const firm = await firmRecord(m.firm);
  if (flagOn(firm, 'knowledge_cards')) {
    const parties = await pb.collection('matters').getOne<any>(m.id, { fields: 'name,number,cnr' });
    const ids = [client?.name || '', parties.name, parties.number, parties.cnr || '', ...partyNames(parties.name), ...(r.data.card.removed || [])];
    const red = redactCard(r.data.card.body, ids);
    const title = redactCard(r.data.card.title, ids);
    const mem = await pb.collection('memories').create<any>({
      firm: m.firm, scope: 'firm', matter: '', source_matter: m.id, kind: 'knowledge_card', origin: 'lisa', status: 'suggested', created_by: job.user,
      text: title.body.slice(0, 990), body: red.body.slice(0, 19000),
      card: { title: title.body, jurisdiction: r.data.card.jurisdiction, court: r.data.card.court, practice: r.data.card.practice, decided: r.data.card.decided, limitations: r.data.card.limitations, redactions: [...new Set([...(r.data.card.removed || []), ...red.removed, ...title.removed])].slice(0, 100) },
    });
    card = mem.id;
  }
  const cur = await pb.collection('matters').getOne<any>(m.id, { fields: 'closure' });
  await pb.collection('matters').update(m.id, { closure: { ...(cur.closure || {}), status: 'review', work_products: { report: report.id, lessons: lessons.id }, card, error: '' } });
  await audit({ firm: m.firm, matter: m.id, type: 'closure.drafted', actorType: 'lisa', summary: `Nyaya Setu drafted the closure report and lessons learned${card ? ', and suggested a knowledge card' : ''}`, resourceType: 'work_product', resourceId: report.id });
  return { report: report.id, lessons: lessons.id, card };
}

// ── hearing_prep: the court bundle for one hearing ────────────────────────

const PREP_DOC = /order|judgment|judgement|pleading|petition|plaint|written statement|affidavit|application|reply|rejoinder|complaint|answer|motion|brief|notice|summons|vakalat|memo of parties|synopsis|list of dates/i;
const PrepSchema = z.object({
  prep_note: z.string().describe('What to be ready for at this hearing, 3 to 8 sentences, from the record only'),
  missing: z.array(z.string()).describe('Documents, facts or steps that look missing or inconsistent for this hearing'),
});

async function hearingPrep(job: Job) {
  const pb = await db();
  const hearing = await pb.collection('deadlines').getOne<any>(job.ref);
  const m = await loadMatter(hearing.matter);
  await guardMatter(m, 'memo.draft');
  const [sources, issues, evidence, notes, graph] = await Promise.all([
    pb.collection('sources').getFullList<any>({ filter: pb.filter('matter = {:m} && status != "failed"', { m: m.id }), sort: 'received_at,created', fields: 'id,title,folder,doc_type,kind,summary,received_at,created,pages' }),
    loadIssues(m.id, 'status = "open" || status = "needs_judgment"'),
    pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m} && (authority_type = "primary_authority" || authority_type = "persuasive_authority")', { m: m.id }), fields: 'citation,court,url,authority_type' }),
    pb.collection('hearing_notes').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: m.id }), sort: 'held_on', fields: 'held_on,created,extracted,text' }),
    loadGraph(m.id),
  ]);
  const d10 = (s: string) => String(s || '').slice(0, 10);
  const events = (graph?.nodes || []).filter((n) => n.type === 'event' && n.date).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const chronology = events.length
    ? events.slice(0, 60).map((n) => `| ${n.date} | ${n.label.replace(/\|/g, '/')} | ${n.evidence?.[0]?.quote ? `"${n.evidence[0].quote.slice(0, 160).replace(/\|/g, '/')}"` : ''} |`)
    : sources.map((s) => `| ${d10(s.received_at || s.created)} | ${s.title.replace(/\|/g, '/')} | ${String(s.summary || '').slice(0, 160).replace(/\|/g, '/')} |`);
  const pleadings = sources.filter((s) => PREP_DOC.test(`${s.doc_type} ${s.title}`));
  const insights = (graph?.insights || []).filter((i) => i.kind === 'contradiction' || i.kind === 'gap').slice(0, 10);
  const authorities = [...new Map(evidence.filter((e) => e.citation).map((e) => [e.citation, e])).values()];
  const r = await llm({
    purpose: 'hearing.prep', model: config.models.review,
    system: `You are Nyaya Setu, preparing a ${COUNTRY.lawyer} for a hearing. Use only the record given. Be concrete. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `${dealBrief(m)}\n\nHEARING: ${hearing.title} on ${d10(hearing.due)}${hearing.court ? ` before ${hearing.court}` : ''}\n\nPRIOR HEARINGS:\n${notes.map((n) => `- ${d10(n.held_on || n.created)}: ${String(n.extracted?.outcome || n.text).slice(0, 500)}`).join('\n') || 'none recorded'}\n\nOPEN ISSUES:\n${issues.slice(0, 30).map((i) => `- ${i.title}`).join('\n') || 'none'}\n\nPLEADINGS AND ORDERS:\n${pleadings.map((s) => `- ${s.title}: ${String(s.summary || '').slice(0, 300)}`).join('\n') || 'none identified'}\n\nGRAPH FLAGS:\n${insights.map((i) => `- ${i.kind}: ${i.title}. ${i.detail.slice(0, 300)}`).join('\n') || 'none'}`,
    schema: PrepSchema, effort: 'medium',
  });
  await meter(m.firm, m.id, r, `Prepared the bundle for ${hearing.title}`, job.user, 'hearing_prep');
  const content = [
    `# Hearing bundle: ${m.name}`,
    `_${hearing.title}, ${d10(hearing.due)}${hearing.court ? `, ${hearing.court}` : ''}. Prepared by Nyaya Setu on ${new Date().toISOString().slice(0, 10)} from the ${terms().matter} record. Verify before relying on it._`,
    `## Prep note\n${r.data.prep_note}`,
    `## Chronology\n| Date | Event | Source |\n|---|---|---|\n${chronology.join('\n') || '| | Nothing dated in the record | |'}`,
    `## Pleadings and prior orders\n${pleadings.map((s, i) => `${i + 1}. ${s.title}${s.received_at ? ` (${d10(s.received_at)})` : ''}`).join('\n') || 'None identified in the record.'}`,
    `## Exhibit index\n| # | Document | Folder | Pages |\n|---|---|---|---|\n${sources.map((s, i) => `| ${i + 1} | ${s.title.replace(/\|/g, '/')} | ${s.folder || ''} | ${s.pages || ''} |`).join('\n')}`,
    `## Open issues\n${issues.slice(0, 30).map((i) => `- ${i.title}${i.status === 'needs_judgment' ? ' (needs your judgment)' : ''}`).join('\n') || 'None open.'}`,
    `## Authorities already on the ${terms().matter}\n${authorities.map((e) => `- ${e.citation}${e.court ? `, ${e.court}` : ''}`).join('\n') || 'None attached yet.'}`,
    `## Missing or conflicting\n${[...r.data.missing.map((x) => `- ${x}`), ...insights.map((i) => `- ${i.kind === 'contradiction' ? 'Conflict' : 'Gap'}: ${i.title}`)].join('\n') || '- Nothing flagged.'}`,
    notes.length ? `## Prior hearings\n${notes.map((n) => `- ${d10(n.held_on || n.created)}: ${String(n.extracted?.outcome || '').slice(0, 400) || 'notes recorded'}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  const wp = await saveWorkProduct({ matter: m, plan: { id: '' }, step: { id: '' } } as any, { kind: 'hearing_bundle', title: `Hearing bundle: ${hearing.title} (${d10(hearing.due)})`, content, supersede: false, data: { hearing: hearing.id } });
  return { work_product: wp.id };
}

export const JOB_HANDLERS: Record<string, (job: Job) => Promise<Record<string, unknown>>> = {
  email_read: emailRead,
  hearing_extract: hearingExtract,
  closure_draft: closureDraft,
  hearing_prep: hearingPrep,
  conversation_process: (job) => processConversation(job),
  // The case journey from the records (one matter, or the firm's): idempotent, so it is safe to queue again.
  journey_backfill: async (job) => (job.matter ? syncJourney(job.matter) : backfillJourneys({ firm: job.firm })),
};

/** Run one claimed job and record the result. */
export async function runJob(job: Job) {
  const pb = await db();
  const fn = JOB_HANDLERS[job.kind];
  try {
    if (!fn) throw new Error(`Unknown job ${job.kind}`);
    const output = await fn(job);
    await pb.collection('lisa_jobs').update(job.id, { status: 'done', output, error: '', finished_at: new Date().toISOString(), lease_until: '' });
  } catch (err: any) {
    const msg = String(err?.message || err).slice(0, 900);
    console.warn(`[jobs] ${job.kind} ${job.id} failed:`, msg.slice(0, 200));
    // Capacity limits retry later; policy and data errors do not.
    const retry = /capacity|rate.?limit|overloaded|ECONNRESET|fetch failed|timeout/i.test(msg) && job.attempts < 3;
    await pb.collection('lisa_jobs').update(job.id, retry ? { status: 'queued', error: msg, lease_until: new Date(Date.now() + 5 * 60_000).toISOString() } : { status: 'failed', error: msg, finished_at: new Date().toISOString(), lease_until: '' });
    if (!retry) {
      if (job.kind === 'hearing_extract') await pb.collection('hearing_notes').update(job.ref, { status: 'failed', error: msg }).catch(() => {});
      if (job.kind === 'conversation_process') await conversationFailed(job.ref, msg);
      if (job.kind === 'closure_draft') {
        const cur = await pb.collection('matters').getOne<any>(job.matter, { fields: 'closure' }).catch(() => null);
        if (cur) await pb.collection('matters').update(job.matter, { closure: { ...(cur.closure || {}), status: 'checklist', error: msg } }).catch(() => {});
      }
    }
  }
}
