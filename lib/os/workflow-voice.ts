// (server-only) Lawyer workflow tools for Nyaya Setu voice and the phone line:
// my_email, my_calendar, next_hearing, my_tasks, get_brief and add_hearing_note.
// Answers are short plain text because they are spoken. Voice and phone can
// read and can add hearing notes (which become proposals); they never approve.
// When the lawyer asks about their email or calendar and it is not connected,
// Nyaya Setu says the feature is there and makes connecting one step: voice opens
// Settings, Mail and calendar in the app; the phone line emails a link.
import { adminPb, audit, HttpError } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { queueJob } from '@/lib/os/jobs';
import { loadCalendar, visibleMatters } from '@/lib/os/calendar-server';
import { dateUnconfirmed, findClashes } from '@/lib/os/calendar';
import { workflowOn } from '@/lib/os/workflow';
import { defaultTz, dayBounds, validTz } from '@/lib/os/schedule-time';
import { sendEmail } from '@/lib/os/mailer';
import { voiceBlockedMatters } from '@/lib/os/voice-server';
import type { BriefRecord, ConnectorRecord, FirmRecord, InboxItemRecord, MatterRecord, TaskRecord, UserRecord } from '@/lib/os/types';

export const WORKFLOW_VOICE_TOOLS = ['my_email', 'my_calendar', 'next_hearing', 'my_tasks', 'get_brief', 'add_hearing_note'] as const;
export type VoiceAnswer = { text: string; open?: string };
/** Settings, Mail and calendar, with the section highlighted. */
export const CONNECT_PATH = '/settings?connect=1#mail';
export type WorkflowVoiceTool = (typeof WORKFLOW_VOICE_TOOLS)[number];

/** A hearing note from any surface: saved, then Nyaya Setu extracts proposals (queued job). */
export async function createHearingNote(user: UserRecord, matter: MatterRecord, b: { text: string; held_on?: string; hearing?: string; origin: 'typed' | 'dictated' | 'voice' | 'phone' }) {
  const pb = await adminPb();
  const held = b.held_on ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(b.held_on) ? `${b.held_on}T12:00:00Z` : b.held_on) : new Date();
  if (!Number.isFinite(held.getTime())) throw new HttpError(400, 'That date is not valid');
  const note = await pb.collection('hearing_notes').create({ firm: user.firm, matter: matter.id, user: user.id, hearing: b.hearing || '', held_on: held.toISOString(), text: b.text, origin: b.origin, status: 'extracting' });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'hearing.note_added', summary: `${user.name} added hearing notes for ${held.toISOString().slice(0, 10)}${b.origin === 'voice' || b.origin === 'phone' ? ` by ${b.origin}` : ''}`, resourceType: 'hearing_note', resourceId: note.id });
  const job = await queueJob(user, 'hearing_extract', { matter: matter.id, ref: note.id });
  return { note: note.id, job: job.id };
}

const fmt = (iso: string, tz: string, allDay: boolean) => new Date(iso).toLocaleString('en-US', allDay ? { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' } : { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The lawyer's connection that has this feature, if any (active first, else one needing a reconnect). */
async function connection(user: string, feature: 'mail' | 'calendar'): Promise<ConnectorRecord | null> {
  const pb = await adminPb();
  const rows = await pb.collection('connectors').getFullList<ConnectorRecord>({ filter: pb.filter('user = {:u}', { u: user }) });
  const has = (c: ConnectorRecord) => (c.features || []).some((f) => (feature === 'mail' ? f === 'mail' : f === 'calendar' || f === 'calendar_write'));
  return rows.find((c) => has(c) && c.status === 'active') || rows.find(has) || null;
}

const sentLink = new Map<string, number>();
/**
 * Not connected (or the connection broke): say the feature is there and make
 * connecting one step. Voice opens the connect screen; the phone line emails a
 * link (at most once an hour per lawyer).
 */
export async function connectPrompt(user: UserRecord, what: 'mail' | 'calendar', surface: 'voice' | 'phone', broken = false): Promise<VoiceAnswer> {
  const thing = what === 'mail' ? 'email' : 'calendar';
  const lead = broken
    ? `Their ${thing} connection needs them to sign in again (the provider ended it).`
    : `Their ${thing} is not connected to Nyaya Setu yet. Nyaya Setu can ${what === 'mail' ? 'read and sort their email (new leads, urgent mail, mail for each matter) and draft replies that are never sent without them' : 'show their own Google or Outlook meetings next to hearings and deadlines and warn about clashes'} once they connect it.`;
  if (surface === 'voice') {
    return { text: `${lead} The connect screen is now open on their screen: they click Connect Google or Connect Microsoft and allow access; it takes under a minute. Tell them this in one or two short sentences.`, open: CONNECT_PATH };
  }
  const base = (process.env.APP_URL || '').replace(/\/+$/, '');
  const last = sentLink.get(user.id) || 0;
  if (base && user.email && Date.now() - last > 3600_000) {
    const link = `${base}${CONNECT_PATH}`;
    const r = await sendEmail({
      to: { address: user.email, name: user.name },
      subject: `Connect your ${thing} to Nyaya Setu`,
      text: `You asked Nyaya Setu about your ${thing}. Connect it here (under a minute): ${link}\n\nLisa reads and sorts; it never sends anything without you.`,
      html: `<p>You asked Nyaya Setu about your ${thing} on the phone.</p><p><a href="${link}">Connect your ${thing} to Nyaya Setu</a> (under a minute).</p><p>Nyaya Setu reads and sorts; it never sends anything without you.</p>`,
    });
    if (r.sent) {
      sentLink.set(user.id, Date.now());
      return { text: `${lead} Nyaya Setu has just emailed them a link that opens the connect screen; they tap Connect Google or Connect Microsoft and allow access. Tell them in one or two short sentences.` };
    }
  }
  return { text: `${lead} They can connect it in the Nyaya Setu app under Settings, Mail and calendar, in under a minute. Tell them in one or two short sentences.` };
}

/** Run one workflow tool. `matter` is already resolved and checked by the caller (team, walls, voice policy). */
export async function runWorkflowVoiceTool(user: UserRecord, name: WorkflowVoiceTool, args: Record<string, unknown>, matter: MatterRecord | null, surface: 'voice' | 'phone'): Promise<VoiceAnswer> {
  const t = await run(user, name, args, matter, surface);
  return typeof t === 'string' ? { text: t } : t;
}

async function run(user: UserRecord, name: WorkflowVoiceTool, args: Record<string, unknown>, matter: MatterRecord | null, surface: 'voice' | 'phone'): Promise<string | VoiceAnswer> {
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<FirmRecord>(user.firm);
  const me = await pb.collection('users').getOne<any>(user.id, { fields: 'timezone' }).catch(() => ({}));
  const tz = validTz(me.timezone || defaultTz());
  // Matters whose client said no to AI, or that must stay in another region, are left out of every answer.
  const blocked = await voiceBlockedMatters(user, firm);
  const allowed = (m?: string) => !m || !blocked.has(m);

  if (name === 'my_email') {
    if (!workflowOn(firm, 'email_triage')) return 'Email is not turned on for this firm. An admin can turn it on in Admin, Model governance. Tell the lawyer in one sentence.';
    const c = await connection(user.id, 'mail');
    if (!c) return connectPrompt(user, 'mail', surface);
    if (c.status === 'needs_reconnect') return connectPrompt(user, 'mail', surface, true);
    const days = Math.max(1, Math.min(14, Number(args.days) || 3));
    const since = new Date(Date.now() - days * 86400_000).toISOString().replace('T', ' ');
    const which = String(args.which || 'all');
    const q = String(args.query || '').trim().slice(0, 100);
    const parts = [pb.filter('user = {:u} && received_at >= {:s} && (status = "new" || status = "reviewed") && queue != "quarantine" && category != "newsletter"', { u: user.id, s: since })];
    if (which === 'urgent') parts.push('urgency >= 2');
    if (which === 'leads') parts.push('queue = "leads"');
    if (which === 'matter' && matter) parts.push(pb.filter('matter = {:m}', { m: matter.id }));
    if (q) parts.push(pb.filter('(from_name ~ {:q} || from_email ~ {:q} || subject ~ {:q})', { q }));
    const page = await pb.collection('inbox_items').getList<InboxItemRecord>(1, 8, { filter: parts.join(' && '), sort: '-urgency,-received_at' });
    const kept = page.items.filter((i) => allowed(i.matter));
    const rows = { items: kept, totalItems: page.totalItems - (page.items.length - kept.length) };
    const names = await visibleMatters(user);
    const held = await pb.collection('inbox_items').getList(1, 1, { filter: pb.filter('user = {:u} && queue = "quarantine" && status = "new"', { u: user.id }), fields: 'id' });
    const heldNote = held.totalItems ? ` ${held.totalItems} suspicious message${held.totalItems === 1 ? ' is' : 's are'} held in quarantine.` : '';
    if (!rows.items.length) return `No ${which === 'leads' ? 'new leads' : which === 'urgent' ? 'urgent email' : 'email that needs them'}${q ? ` matching "${q}"` : ''} in the last ${days} day${days === 1 ? '' : 's'}${c.last_mail_sync ? '' : ' (the first check of their mailbox may still be running)'}.${heldNote}`;
    const line = (i: InboxItemRecord) => `${i.from_name || i.from_email}: "${i.subject || '(no subject)'}"${i.queue === 'leads' ? ', a possible new client' : ''}${i.urgency >= 3 ? ', urgent' : i.urgency === 2 ? ', needs attention today' : ''}${i.matter && names.get(i.matter) ? `, about ${names.get(i.matter)!.name}` : ''}${i.read?.summary?.length ? `. Nyaya Setu's summary: ${i.read.summary.slice(0, 2).join(' ')}` : ''}`;
    return `${rows.totalItems} email${rows.totalItems === 1 ? '' : 's'} in the last ${days} day${days === 1 ? '' : 's'}${rows.totalItems > 8 ? ', most important first' : ''}: ${rows.items.map(line).join('; ')}.${heldNote} This is what Nyaya Setu sorted (sender, subject and a short preview); offer to open the Inbox, where they can read one with Nyaya Setu and draft a reply.`;
  }

  if (name === 'my_calendar') {
    const day = String(args.day || 'today').trim().toLowerCase();
    let bounds = dayBounds(new Date(), tz);
    if (day === 'tomorrow') bounds = dayBounds(new Date(), tz, 1);
    else if (/^\d{4}-\d{2}-\d{2}$/.test(day)) bounds = dayBounds(new Date(`${day}T12:00:00Z`), tz);
    else if (day === 'week' || day === 'this week') bounds = { start: bounds.start, end: new Date(bounds.start.getTime() + 7 * 86400_000) };
    const items = (await loadCalendar(user, { from: bounds.start, to: bounds.end, view: 'mine', tz })).filter((i) => i.kind !== 'busy' && allowed(i.matter));
    // Their own meetings come from their Google or Outlook calendar: without it, answer what Nyaya Setu knows and make connecting one step.
    const cal = workflowOn(firm, 'calendar') ? await connection(user.id, 'calendar') : null;
    if (workflowOn(firm, 'calendar') && (!cal || cal.status === 'needs_reconnect')) {
      const p = await connectPrompt(user, 'calendar', surface, !!cal);
      const known = items.length
        ? `From CouncilGPT for ${day}: ${items.slice(0, 10).map((i) => `${i.allDay ? 'all day' : new Date(i.start).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })} ${i.title}${i.matterName ? ` (${i.matterName})` : ''}`).join('; ')}.`
        : `Nothing from CouncilGPT (hearings, deadlines, tasks) for ${day}.`;
      return { text: `${known} Their own meetings are not included. ${p.text}`, open: p.open };
    }
    if (!items.length) return `Nothing on the calendar for ${day}.`;
    const clashes = findClashes(items, tz);
    const lines = items.slice(0, 15).map((i) => `${i.allDay ? 'All day' : new Date(i.start).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })}: ${i.kind === 'hearing' ? 'Hearing, ' : i.kind === 'filing' ? 'Filing due, ' : i.kind === 'task' ? 'Task, ' : ''}${i.title}${i.matterName ? ` (${i.matterName})` : ''}${i.court ? `, ${i.court}` : ''}${i.unconfirmed ? ', date not yet confirmed' : ''}`);
    return `${items.length} item${items.length === 1 ? '' : 's'} for ${day}: ${lines.join('; ')}.${clashes.length ? ` Watch out: ${clashes.map((c) => c.reason).slice(0, 3).join('; ')}.` : ''}`;
  }

  if (name === 'next_hearing') {
    const matters = matter ? new Map([[matter.id, matter]]) : new Map([...(await visibleMatters(user))].filter(([id]) => allowed(id)));
    const ids = [...matters.keys()];
    if (!ids.length) return 'No matters to look at.';
    // Ask by team, not by listing every matter id (too long a filter past ~100 matters), then trim.
    const scope = matter ? pb.filter('matter = {:m}', { m: matter.id }) : pb.filter('matter.team.id ?= {:u}', { u: user.id });
    const page = await pb.collection('deadlines').getList<any>(1, 50, { filter: `kind = "hearing" && status = "open" && due >= "${new Date().toISOString().replace('T', ' ')}" && ${scope}`, sort: 'due' });
    const rows = { items: page.items.filter((d: any) => matters.has(d.matter)).slice(0, 3) };
    if (!rows.items.length) return matter ? `No upcoming hearing is recorded on ${matter.name}.` : 'No upcoming hearings are recorded on your matters.';
    return rows.items.map((d: any, n: number) => `${n === 0 ? 'Next' : 'Then'}: ${fmt(new Date(String(d.due).replace(' ', 'T')).toISOString(), tz, !!d.all_day)}, ${d.title} on ${matters.get(d.matter)?.name || 'a matter'}${d.court ? `, ${d.court}` : ''}${d.item_no ? `, item ${d.item_no}` : ''}${dateUnconfirmed(d) ? ' (date not yet confirmed by a lawyer)' : ''}`).join('. ') + '.';
  }

  if (name === 'my_tasks') {
    const page = await pb.collection('tasks').getList<TaskRecord>(1, 10, { filter: pb.filter('assignee = {:u} && status = "open"', { u: user.id }), sort: 'due' });
    const kept = page.items.filter((t) => allowed(t.matter));
    const rows = { items: kept, totalItems: page.totalItems - (page.items.length - kept.length) };
    if (!rows.items.length) return 'No open tasks.';
    const names = await visibleMatters(user);
    return `${rows.totalItems} open task${rows.totalItems === 1 ? '' : 's'}: ` + rows.items.map((t) => `${t.title}${t.matter && names.get(t.matter) ? ` (${names.get(t.matter)!.name})` : ''}${t.due ? `, due ${fmt(new Date(String(t.due).replace(' ', 'T')).toISOString(), tz, true)}` : ''}`).join('; ') + '.';
  }

  if (name === 'get_brief') {
    if (!workflowOn(firm, 'daily_brief')) return 'The daily brief is turned off for this firm. Offer my_calendar and pending approvals instead.';
    // The brief is one text across all their matters: it cannot be read aloud with some of them left out.
    if (blocked.size) return 'The daily brief covers a matter whose client does not permit AI by voice, or that must stay in another region, so it is not read aloud. It is on the Today page in the app. Offer my_calendar and my_tasks instead.';
    const today = new Date(Date.now() - 6 * 3600_000).toISOString().replace('T', ' ');
    const last = await pb.collection('briefs').getList<BriefRecord>(1, 1, { filter: pb.filter('user = {:u} && created >= {:t}', { u: user.id, t: today }), sort: '-created' });
    if (last.items[0] && args.fresh !== true) return last.items[0].text;
    const r = await quick<{ text: string }>('brief_now', user, { kind: 'on_demand' });
    return r.text;
  }

  // add_hearing_note
  if (!workflowOn(firm, 'hearing_capture')) return 'Hearing notes are turned off for this firm.';
  if (!matter) return 'Which matter? Ask the lawyer.';
  if (args.confirmed !== true) return 'Read the note back in one or two sentences and get a clear yes first.';
  const text = String(args.text || '').trim();
  if (text.length < 10) return 'What happened at the hearing? Ask the lawyer for the outcome, next date and directions.';
  await createHearingNote(user, matter, { text: text.slice(0, 20000), held_on: typeof args.held_on === 'string' ? args.held_on : undefined, origin: surface });
  return `Saved the hearing notes on ${matter.name}. Nyaya Setu is reading them now; the next date, directions and tasks it finds will wait in Approvals, Proposed updates for the lawyer to approve on screen.`;
}
