// (server-only) Phone line tools, run as the caller. Matter reads and Nyaya Setu go
// through the MCP tool code (matter boundary, ethical walls, audit), plus the
// voice data policy (client AI permission, residency). Answers are short plain
// text because they are spoken.
import { adminPb, audit, HttpError } from '../server';
import { quick } from '../engine';
import { voiceMatterBlock } from '../voice-server';
import { queueGraphBuild } from '../graph-server';
import { sendEmail } from '../mailer';
import { escapeHtml } from '../account-email';
import { callMcpTool, resolveMatter } from '../voice-run';
import { callerMatters, type Caller } from '@/app/api/mcp/_lib/access';
import type { ApprovalRecord, DeadlineRecord, FirmRecord, MatterRecord, UserRecord } from '../types';
import { PHONE_OPEN_TOOLS, PHONE_TOOLS, unlockedMessage, type PhoneToolName } from '../phone-tools';
import { memoryBrief } from '../conversations';
import { scheduleCallback, unlockCall, type CallRow } from './server';
import { runWorkflowVoiceTool } from '../workflow-voice';
import { matchForVoice } from '../voice-match';
import { openMatter } from '../matter-open';
import { COURT_FROM_TEXT, newMatterInput } from '../conversation-server';
import { dayBounds, validTz } from '../schedule-time';

/** caller: on an inbound unlock, who is calling (the gateway keeps it for reconnects). */
export type ToolAnswer = { status: string; message: string; caller?: { name: string; role: string; firm: string; memory: string } };

const MAX_CHARS = 3000;
const clip = (s: string, n = MAX_CHARS) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const ok = (message: string): ToolAnswer => ({ status: 'ok', message: clip(message) });
const err = (message: string): ToolAnswer => ({ status: 'error', message: clip(message) });
/** All-day dates are stored at 12:00 UTC: read them in UTC; timed ones in the caller's zone. */
const speakDate = (iso: string, tz = 'UTC') => {
  const d = new Date(String(iso).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10) : d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: tz });
};

// The last draft on each live call, so "email me that" sends exactly what Nyaya Setu wrote.
const lastDraft = new Map<string, { title: string; text: string; at: number }>();
const NAMES = new Set<string>(PHONE_TOOLS.map((t) => t.name));

export async function runPhoneTool(call: CallRow, user: UserRecord, name: string, args: Record<string, unknown>, origin: string): Promise<ToolAnswer> {
  if (!NAMES.has(name)) return err(`Unknown tool ${name}.`);
  const tool = name as PhoneToolName;
  if (tool === 'unlock') {
    const wasOpen = call.direction === 'outbound' || call.unlocked;
    const r = await unlockCall(call, String(args.pin || ''));
    if (r.status !== 'unlocked' || wasOpen) return r;
    // Identity and memory only now, after the PIN (caller ID alone can be spoofed).
    const pb = await adminPb();
    const [firm, memory] = await Promise.all([pb.collection('firms').getOne<FirmRecord>(user.firm), memoryBrief(user, 1800).catch(() => '')]);
    const who = { name: user.name, role: user.role, firm: firm.name };
    return { status: 'unlocked', message: unlockedMessage(who, memory), caller: { ...who, memory } };
  }
  if (tool === 'call_back') {
    const minutes = Number(args.minutes);
    if (!Number.isFinite(minutes) || minutes < 1) return err('Call backs can be 1 to 240 minutes from now.');
    return scheduleCallback(user, minutes, String(args.reason || ''));
  }
  if (tool === 'end_call') return ok('Ending the call.');
  // Everything else is privileged matter data: the PIN first, unless we placed the call.
  const trusted = call.direction === 'outbound' || call.unlocked;
  if (!trusted && !PHONE_OPEN_TOOLS.includes(tool)) return { status: 'locked', message: "This needs the caller's phone PIN first. Ask for it and use unlock." };

  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<FirmRecord>(user.firm);
  const caller: Caller = { user, scopes: ['matters:read', 'lisa:ask', 'lisa:objective'], client: 'Nyaya Setu phone line', tokenId: 'phone', firm };

  let matter: MatterRecord | null = null;
  const ref = typeof args.matter === 'string' ? args.matter.trim() : '';
  if (ref) {
    try { matter = await resolveMatter(caller, ref); } catch (e: any) { return err(e?.message || 'Matter not found.'); }
    const block = voiceMatterBlock(matter as any, firm);
    if (block) return err(block.replace('Nyaya Setu voice', 'the phone line').replace('the matter page', 'the Nyaya Setu app'));
  }
  const needMatter = () => err('Which matter? Ask the lawyer.');

  try {
    switch (tool) {
      case 'my_calendar': case 'next_hearing': case 'my_tasks': case 'get_brief': case 'add_hearing_note': case 'my_email':
        return ok((await runWorkflowVoiceTool(user, tool, args, matter, 'phone')).text);
      case 'get_status': return ok(await status(caller));
      case 'list_matters': return mcp(caller, origin, 'list_matters', args.include_archived === true ? { include_archived: true } : {});
      case 'get_matter': return matter ? mcp(caller, origin, 'get_matter', { matter: matter.id }) : needMatter();
      case 'list_issues': return matter ? mcp(caller, origin, 'list_issues', { matter: matter.id, ...(args.severity ? { severity: String(args.severity) } : {}) }) : needMatter();
      case 'search_matter': return matter ? mcp(caller, origin, 'search_matter', { matter: matter.id, query: String(args.query || '').slice(0, 500), limit: 5 }) : needMatter();
      case 'list_work_product': return mcp(caller, origin, 'list_work_product', matter ? { matter: matter.id } : {});
      case 'upcoming_deadlines': return ok(await deadlines(caller, matter, Number(args.days) || 14));
      case 'pending_approvals': return ok(await approvals(caller));
      case 'get_work_product': return workProduct(caller, origin, String(args.id || ''));
      case 'ask_lisa': return askLisa(call, caller, matter, String(args.question || ''), args.call_back_when_ready === true, origin);
      case 'draft': {
        const instruction = String(args.instruction || '').slice(0, 4000);
        if (instruction.length < 5) return err('What should Nyaya Setu draft?');
        const r = await quick<{ title: string; text: string; notes: string[] }>('draft', user, { matter: matter?.id, instruction, surface: 'phone' });
        lastDraft.set(call.call_uuid, { title: r.title, text: r.text, at: Date.now() });
        await audit({ firm: user.firm, matter: matter?.id, actor: user, actorType: 'integration', actorLabel: `${user.name} via the phone line`, type: 'phone.draft', summary: `Drafted "${r.title.slice(0, 80)}" by phone` });
        return ok(`Draft "${r.title}" is ready. Opening: ${r.text.slice(0, 900)}${r.text.length > 900 ? ' ...' : ''}${(r.notes || []).length ? ` Nyaya Setu's notes: ${r.notes.slice(0, 3).join(' ')}` : ''} Offer to email the full draft with email_me.`);
      }
      case 'email_me': {
        if (args.confirmed !== true) return err('Read back what you will email and get a clear yes first.');
        const what = args.what === 'last_draft' ? 'last_draft' : 'notes';
        const draft = lastDraft.get(call.call_uuid);
        if (what === 'last_draft' && !draft) return err('There is no draft from this call yet.');
        const subject = String(args.subject || (what === 'last_draft' ? draft!.title : 'Notes from your call with Nyaya Setu')).slice(0, 150);
        const body = what === 'last_draft' ? draft!.text : String(args.notes || '').slice(0, 6000);
        if (!body.trim()) return err('There is nothing to send yet.');
        const sent = await sendEmail({
          to: { address: user.email, name: user.name },
          subject: `Nyaya Setu: ${subject}`,
          text: `${body}\n\nSent at your request from a phone call with Nyaya Setu. Nothing was sent to anyone else.`,
          html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#111">${escapeHtml(body).replace(/\n/g, '<br>')}<p style="color:#666;font-size:12px;margin-top:24px">Sent at your request from a phone call with Nyaya Setu. Nothing was sent to anyone else.</p></div>`,
        });
        await audit({ firm: user.firm, actor: user, actorType: 'integration', actorLabel: `${user.name} via the phone line`, type: 'phone.email_me', summary: `Emailed ${what === 'last_draft' ? 'a draft' : 'call notes'} to ${user.name}` });
        return sent.sent ? ok(`Sent to ${user.email}.`) : err('The email could not be sent right now. The draft is still available in the app.');
      }
      case 'start_objective': {
        if (!matter) return needMatter();
        if (args.confirmed !== true) return err('Read the objective back and get a clear yes first.');
        const r = await mcp(caller, origin, 'propose_objective', { matter: matter.id, objective: String(args.objective || '').slice(0, 4000) });
        return r.status === 'ok' ? ok(`Objective set on ${matter.name}. Nyaya Setu is drafting a plan, about a minute. Nothing runs until the lawyer approves the plan in the app.`) : r;
      }
      case 'match_matter': return ok(await matchForVoice(user, firm, args, 'phone'));
      case 'open_matter': {
        if (args.confirmed !== true) return err('Read back the summary and what is still missing, and get a clear yes first.');
        const court = String(args.court || '');
        const input = await newMatterInput(user, {
          ...Object.fromEntries(Object.entries(args).filter(([k, v]) => typeof v === 'string' && k !== 'court' && k !== 'confirmed')),
          ...(court ? { court_code: COURT_FROM_TEXT(court) } : {}),
          case_numbers: String(args.case_numbers || '').split(/[;,]/).map((n) => n.trim()).filter(Boolean),
        }).catch((e: any) => { throw new HttpError(400, e?.issues ? 'I still need the client and a matter name.' : e?.message || 'Some details are missing.'); });
        const opened = await openMatter(user, input, 'by phone');
        await audit({ firm: user.firm, matter: opened.id, actor: user, actorType: 'integration', actorLabel: `${user.name} via the phone line`, type: 'phone.matter_opened', summary: `Opened ${input.name} by phone` });
        return ok(`${input.name} (${opened.number}) is open. It is in the Nyaya Setu app now; documents can be added there. Tell the lawyer in one sentence${input.number ? '' : ', including its new matter number'}.`);
      }
      case 'build_graph': {
        if (!matter) return needMatter();
        if (args.confirmed !== true) return err('Tell the lawyer it takes several minutes and has a model cost, and get a clear yes first.');
        const r = await queueGraphBuild(pb, matter, user, ' by phone');
        return ok(r.status === 'building' ? 'Nyaya Setu is already building the knowledge graph for this matter.' : 'Nyaya Setu has started building the knowledge graph. It takes several minutes; progress shows on the Graph tab in the app.');
      }
      default: return err(`Unknown tool ${name}.`);
    }
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : e?.status;
    if (!status || status >= 500) console.error(`[phone] tool ${name} failed:`, e?.message || e);
    return err(status && status < 500 ? e.message : 'That did not work just now. Offer to try again.');
  }
}

async function mcp(c: Caller, origin: string, name: string, args: Record<string, unknown>, timeoutMs = 60_000): Promise<ToolAnswer> {
  const out = await callMcpTool(c, origin, name, args, timeoutMs);
  return out.isError ? err(out.text || 'That did not work.') : ok(out.text || 'Done.');
}

/**
 * Rows across the caller's matters. A lawyer can be on hundreds of matters and
 * one filter naming them all is too long for PocketBase, so this asks in chunks.
 */
async function acrossMatters<T>(collection: string, mine: MatterRecord[], where: string, perPage: number, opts: { sort?: string; fields?: string } = {}): Promise<{ items: T[]; total: number }> {
  const pb = await adminPb();
  const chunks: MatterRecord[][] = [];
  for (let i = 0; i < mine.length; i += 30) chunks.push(mine.slice(i, i + 30));
  const pages = await Promise.all(chunks.map((ms) => pb.collection(collection).getList<T>(1, perPage, {
    filter: `(${ms.map((m) => pb.filter('matter = {:m}', { m: m.id })).join(' || ')}) && ${where}`, ...opts,
  })));
  return { items: pages.flatMap((p) => p.items), total: pages.reduce((n, p) => n + p.totalItems, 0) };
}

async function status(c: Caller): Promise<string> {
  const mine = await callerMatters(c);
  const open = mine.filter((m) => m.status !== 'closed');
  const parts = [`${open.length} open matter${open.length === 1 ? '' : 's'}${open.length ? `: ${open.slice(0, 4).map((m) => m.name).join('; ')}${open.length > 4 ? ' and more' : ''}` : ''}.`];
  parts.push(await deadlines(c, null, 14));
  parts.push(await approvals(c));
  if (open.length) {
    const high = await acrossMatters('issues', open, 'severity = "high" && (status = "open" || status = "needs_judgment")', 1, { fields: 'id' }).catch(() => null);
    if (high) parts.push(`${high.total} open high severity issue${high.total === 1 ? '' : 's'}.`);
  }
  return parts.join(' ');
}

async function deadlines(c: Caller, matter: MatterRecord | null, days: number): Promise<string> {
  const n = Math.min(90, Math.max(1, Math.round(days)));
  const mine = matter ? [matter] : await callerMatters(c);
  if (!mine.length) return 'No matters, so no deadlines.';
  // Days in the caller's own zone, not UTC: a US evening or an Indian early morning is still "today".
  const tz = validTz(c.user.timezone);
  const day = (d: Date) => JSON.stringify(d.toISOString().replace('T', ' '));
  const today = day(dayBounds(new Date(), tz).start);
  const [rows, overdue] = await Promise.all([
    acrossMatters<DeadlineRecord>('deadlines', mine, `status = "open" && due >= ${today} && due < ${day(dayBounds(new Date(), tz, n).end)}`, 8, { sort: 'due' }),
    acrossMatters<DeadlineRecord>('deadlines', mine, `status = "open" && due != "" && due < ${today}`, 1, { fields: 'id' }),
  ]);
  const late = overdue.total ? ` ${overdue.total} open deadline${overdue.total === 1 ? ' is' : 's are'} past due; the app lists them.` : '';
  if (!rows.items.length) return `No open deadlines in the next ${n} days.${late}`;
  const soonest = rows.items.sort((a, b) => String(a.due).localeCompare(String(b.due))).slice(0, 8);
  const name = Object.fromEntries(mine.map((m) => [m.id, m.name]));
  return `${rows.total} deadline${rows.total === 1 ? '' : 's'} in the next ${n} days: ${soonest.map((d) => `${d.title}, ${name[d.matter] || 'a matter'}, ${speakDate(d.due, d.all_day ? 'UTC' : tz)}`).join('; ')}.${late}`;
}

async function approvals(c: Caller): Promise<string> {
  const mine = await callerMatters(c);
  if (!mine.length) return 'Nothing is waiting for approval.';
  const rows = await acrossMatters<ApprovalRecord>('approvals', mine, 'status = "pending"', 5, { sort: '-created' });
  if (!rows.items.length) return 'Nothing is waiting for approval.';
  const latest = rows.items.sort((a, b) => String(b.created).localeCompare(String(a.created))).slice(0, 5);
  const name = Object.fromEntries(mine.map((m) => [m.id, m.name]));
  return `${rows.total} approval${rows.total === 1 ? '' : 's'} waiting: ${latest.map((a) => `${a.title} (${name[a.matter] || 'a matter'})`).join('; ')}. Approving happens in the app.`;
}

/** By id, or by the title as the lawyer said it, across their own matters. */
async function workProduct(c: Caller, origin: string, ref: string): Promise<ToolAnswer> {
  const key = ref.trim();
  if (!key) return err('Which work product?');
  let id = /^[a-z0-9]{15}$/.test(key) ? key : '';
  if (!id) {
    const mine = await callerMatters(c);
    if (!mine.length) return err('No matters, so no work product.');
    const words = key.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
    const list = await acrossMatters<any>('work_products', mine, 'status != "superseded"', 50, { sort: '-updated', fields: 'id,title' });
    const ranked = list.items.map((w) => ({ w, s: words.filter((x) => String(w.title).toLowerCase().includes(x)).length })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    if (!ranked.length) return err(`No work product matches "${key}".`);
    id = ranked[0].w.id;
  }
  const r = await mcp(c, origin, 'get_work_product', { id });
  return r.status === 'ok' ? ok(clip(r.message.replace(/\n---\nCitations[\s\S]*$/, ''), 2500)) : r;
}

async function askLisa(call: CallRow, c: Caller, matter: MatterRecord | null, question: string, later: boolean, origin: string): Promise<ToolAnswer> {
  const q = question.slice(0, 4000);
  if (q.length < 3) return err('What is the question?');
  const run = async (): Promise<string> => {
    if (!matter) {
      const r = await quick<{ answer: string }>('ask', c.user, { question: q, surface: 'phone' });
      await audit({ firm: c.user.firm, actor: c.user, actorType: 'integration', actorLabel: `${c.user.name} via the phone line`, type: 'phone.ask_lisa', summary: 'Asked Nyaya Setu a general question by phone' });
      return r.answer || 'Nyaya Setu had no answer.';
    }
    const out = await callMcpTool(c, origin, 'ask_lisa', { matter: matter.id, question: q }, 330_000);
    if (out.isError) throw new HttpError(400, out.text || 'Nyaya Setu could not answer.');
    return out.text;
  };
  if (later) {
    // Runs on after the tool returns; when the answer is ready the line calls the lawyer back.
    void run()
      .then((answer) => scheduleCallback(c.user, 0, `the answer to: ${q.slice(0, 200)}`, answer))
      .catch((e) => scheduleCallback(c.user, 0, `your question could not be answered (${String(e?.message || 'error').slice(0, 120)})`, ''))
      .catch(() => {});
    return ok(`Nyaya Setu is working on it${matter ? ` for ${matter.name}` : ''}. Nyaya Setu will call back on the verified number as soon as the answer is ready, usually within a few minutes. The answer will also be in the matter's Nyaya Setu tab.`);
  }
  try {
    return ok(await run());
  } catch (e: any) {
    if (/time(d)? ?out/i.test(String(e?.message || e))) return err("Nyaya Setu is still working on this answer. It will appear in the matter's Nyaya Setu tab when it is ready. Offer to call the lawyer back instead of asking again.");
    throw e;
  }
}

/** Called when the call ends, so drafts do not outlive it. */
export function forgetCall(callUuid: string) {
  lastDraft.delete(callUuid);
}

