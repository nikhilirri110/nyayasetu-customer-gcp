// (server-only) Proposed updates: what Nyaya Setu suggests from an email, a hearing
// note, a calendar event or a closure, applied only when a lawyer approves.
// Who may decide: anyone on the matter team (not walled) for a matter's
// proposal, partners and admins where the proposal asks for a partner, and
// only its owner for a personal one (a calendar event or an email link).
// The lawyer may correct the details while approving (date, title, owner);
// the audit trail keeps what Nyaya Setu proposed and what was applied.
import { z } from 'zod';
import { adminPb, audit, canonicalJson, HttpError, sha256 } from '@/lib/os/server';
import { sendEmail } from '@/lib/os/mailer';
import type { MatterRecord, ProposalRecord, UserRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

export const Edits = z.object({
  title: z.string().trim().min(2).max(500).optional(),
  due: z.string().trim().max(40).optional(),
  kind: z.enum(['hearing', 'filing', 'signing', 'closing', 'internal', 'regulatory', 'contractual', 'condition', 'other']).optional(),
  assignee: z.string().trim().max(30).optional(),
  court: z.string().trim().max(500).optional(),
  matter: z.string().trim().max(30).optional(),
}).strict();
export type ProposalEdits = z.infer<typeof Edits>;

const isoOrEmpty = (s: unknown) => {
  const v = String(s || '').trim();
  if (!v) return '';
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : v);
  if (!Number.isFinite(t)) throw new HttpError(400, 'That date is not valid');
  return new Date(t).toISOString();
};

export async function canDecide(user: UserRecord, p: ProposalRecord): Promise<{ ok: boolean; reason?: string; matter?: MatterRecord }> {
  if (p.firm !== user.firm) return { ok: false, reason: 'Not found' };
  const personal = p.change === 'link_event' || p.change === 'link_email' || !p.matter;
  if (personal && p.user !== user.id) return { ok: false, reason: 'Only the lawyer this was proposed to can decide it' };
  let matter: MatterRecord | undefined;
  if (p.matter) {
    const pb = await adminPb();
    matter = await pb.collection('matters').getOne<MatterRecord>(p.matter).catch(() => undefined);
    if (!matter || matter.firm !== user.firm || !(matter.team || []).includes(user.id) || (matter.walled_users || []).includes(user.id)) return { ok: false, reason: 'Not found' };
  }
  if (p.required_role === 'partner' && !['partner', 'admin'].includes(user.role)) return { ok: false, reason: 'A partner must approve this' };
  if (p.change === 'publish_knowledge' && !['partner', 'admin', 'knowledge'].includes(user.role)) return { ok: false, reason: 'A knowledge lawyer, partner or admin must approve this' };
  if (p.change === 'update_status' && !['partner', 'admin'].includes(user.role) && matter?.responsible_partner !== user.id) return { ok: false, reason: 'A partner must approve this' };
  return { ok: true, matter };
}

/** Apply an approved proposal. Returns what was created or changed. */
export async function applyProposal(user: UserRecord, p: ProposalRecord, edits: ProposalEdits = {}): Promise<Record<string, unknown>> {
  const pb = await adminPb();
  const payload = { ...(p.payload || {}) };
  switch (p.change) {
    case 'add_deadline': {
      const due = isoOrEmpty(edits.due ?? payload.due);
      if (!due) throw new HttpError(400, 'Set the date before approving');
      const rec = await pb.collection('deadlines').create({
        matter: p.matter, title: String(edits.title ?? payload.title ?? p.title).slice(0, 490), due, due_text: String(payload.due_text || '').slice(0, 190),
        kind: edits.kind ?? payload.kind ?? 'other', status: 'open', note: String(payload.note || '').slice(0, 1900), created_by_lisa: true,
        origin: payload.origin || p.source_kind, verified_by: user.id, verified_at: new Date().toISOString(), court: String(edits.court ?? payload.court ?? '').slice(0, 490),
        all_day: !!payload.all_day && !(edits.due && edits.due.includes('T')),
      });
      return { deadline: rec.id };
    }
    case 'update_deadline': {
      const d = await pb.collection('deadlines').getOne<any>(String(payload.deadline)).catch(() => null);
      if (!d || d.matter !== p.matter) throw new HttpError(404, `That date is no longer on the ${terms().matter}`);
      const patch: Record<string, unknown> = { verified_by: user.id, verified_at: new Date().toISOString() };
      if (edits.due ?? payload.due) patch.due = isoOrEmpty(edits.due ?? payload.due);
      if (payload.status) patch.status = payload.status;
      if (edits.title) patch.title = edits.title;
      await pb.collection('deadlines').update(d.id, patch);
      return { deadline: d.id };
    }
    case 'add_task': {
      const assignee = edits.assignee ?? payload.assignee ?? '';
      if (assignee) {
        const m = await pb.collection('matters').getOne<MatterRecord>(p.matter).catch(() => null);
        const u = await pb.collection('users').getOne<UserRecord>(assignee).catch(() => null);
        if (!u || u.firm !== user.firm || (m && (!(m.team || []).includes(u.id) || (m.walled_users || []).includes(u.id)))) throw new HttpError(400, `The owner must be on the ${terms().matter} team`);
      }
      const rec = await pb.collection('tasks').create({
        firm: user.firm, matter: p.matter || '', title: String(edits.title ?? payload.title ?? p.title).slice(0, 490), detail: String(payload.detail || '').slice(0, 3900),
        assignee, created_by: p.user || user.id, due: isoOrEmpty(edits.due ?? payload.due), status: 'open', priority: payload.priority || 'normal',
        origin: payload.origin || p.source_kind, origin_id: payload.origin_id || p.source_id, approved_by: user.id,
      });
      if (assignee && assignee !== user.id) await notifyAssignee(assignee, user, String(edits.title ?? payload.title ?? p.title), p.matter);
      return { task: rec.id };
    }
    case 'link_event': {
      const ev = await pb.collection('calendar_events').getOne<any>(String(payload.event)).catch(() => null);
      if (!ev || ev.user !== user.id) throw new HttpError(404, 'That event is no longer in your calendar');
      await pb.collection('calendar_events').update(ev.id, { matter: edits.matter || payload.matter || p.matter });
      return { event: ev.id };
    }
    case 'link_email': {
      const it = await pb.collection('inbox_items').getOne<any>(String(payload.item)).catch(() => null);
      if (!it || it.user !== user.id) throw new HttpError(404, 'That email is no longer in your inbox');
      await pb.collection('inbox_items').update(it.id, { matter: edits.matter || payload.matter || p.matter, triaged_by: 'lawyer' });
      return { item: it.id };
    }
    case 'update_status': {
      const status = String(payload.status || '');
      if (!['onboarding', 'active', 'on_hold'].includes(status)) throw new HttpError(400, `That status change goes through the ${terms().matter} itself`);
      await pb.collection('matters').update(p.matter, { status });
      return { status };
    }
    case 'publish_knowledge': {
      const mem = await pb.collection('memories').getOne<any>(String(payload.memory)).catch(() => null);
      if (!mem || mem.firm !== user.firm) throw new HttpError(404, 'That card no longer exists');
      await pb.collection('memories').update(mem.id, { status: 'active', approved_by: user.id });
      return { memory: mem.id };
    }
    default:
      throw new HttpError(400, 'This kind of update cannot be applied here');
  }
}

async function notifyAssignee(assignee: string, by: UserRecord, title: string, matterId: string) {
  const pb = await adminPb();
  const u = await pb.collection('users').getOne<UserRecord>(assignee).catch(() => null);
  if (!u?.email) return;
  const m = matterId ? await pb.collection('matters').getOne<MatterRecord>(matterId).catch(() => null) : null;
  const base = (process.env.APP_URL || '').replace(/\/+$/, '');
  const link = base ? `${base}${m ? `/matters/${m.id}` : '/today'}` : '';
  await sendEmail({
    to: { address: u.email, name: u.name },
    subject: `New task from ${by.name}${m ? `: ${m.name}` : ''}`.slice(0, 280),
    text: `${by.name} assigned you a task${m ? ` on ${m.name}` : ''}:\n\n${title}${link ? `\n\n${link}` : ''}`,
    html: `<p>${by.name.replace(/[<>&]/g, '')} assigned you a task${m ? ` on <b>${m.name.replace(/[<>&]/g, '')}</b>` : ''}:</p><p>${title.replace(/[<>&]/g, '')}</p>${link ? `<p><a href="${link}">Open in Nyaya Setu</a></p>` : ''}`,
  });
}

// One decision per key at a time in this process. A double click or a client retry
// waits for the first decision, then re-reads the proposal and finds it no longer
// pending, so a proposal is never applied twice (duplicate deadlines, tasks).
const inFlight = new Map<string, Promise<unknown>>();
export async function oncePerKey<T>(key: string, fn: () => Promise<T>): Promise<T> {
  // From the loop exit to set() runs without yielding, so two waiters cannot both start.
  while (inFlight.has(key)) await inFlight.get(key)!.catch(() => {});
  const run = fn();
  inFlight.set(key, run);
  try { return await run; } finally { if (inFlight.get(key) === run) inFlight.delete(key); }
}

/** Approve or reject, with the audit trail. Idempotent: a second decision gets 409. */
export function decideProposal(user: UserRecord, id: string, action: 'approve' | 'reject', edits: ProposalEdits = {}, note = '') {
  return oncePerKey(`proposal:${id}`, () => decideOnce(user, id, action, edits, note));
}

async function decideOnce(user: UserRecord, id: string, action: 'approve' | 'reject', edits: ProposalEdits, note: string) {
  const pb = await adminPb();
  const p = await pb.collection('proposals').getOne<ProposalRecord>(id).catch(() => null);
  if (!p) throw new HttpError(404, 'Not found');
  const can = await canDecide(user, p);
  if (!can.ok) throw new HttpError(can.reason === 'Not found' ? 404 : 403, can.reason || 'Not allowed');
  if (p.status !== 'pending') throw new HttpError(409, `Already ${p.status}`);
  if (p.payload_hash && sha256(canonicalJson(p.payload)) !== p.payload_hash) throw new HttpError(409, 'This proposal changed after it was made. Ask Nyaya Setu again.');
  const now = new Date().toISOString();
  if (action === 'reject') {
    await pb.collection('proposals').update(p.id, { status: 'rejected', decided_by: user.id, decided_at: now, result: note ? { note: note.slice(0, 500) } : null });
    await audit({ firm: user.firm, matter: p.matter || undefined, actor: user, type: 'proposal.rejected', summary: `${user.name} declined: ${p.title}`.slice(0, 500), resourceType: 'proposal', resourceId: p.id });
    return { status: 'rejected' as const };
  }
  try {
    const result = await applyProposal(user, p, edits);
    await pb.collection('proposals').update(p.id, { status: 'approved', decided_by: user.id, decided_at: now, result: { ...result, ...(Object.keys(edits).length ? { edits } : {}) } });
    await audit({ firm: user.firm, matter: p.matter || undefined, actor: user, type: 'proposal.approved', summary: `${user.name} approved: ${p.title}`.slice(0, 500), resourceType: 'proposal', resourceId: p.id, detail: { change: p.change, source: p.source_kind, edited: Object.keys(edits) } });
    return { status: 'approved' as const, result };
  } catch (e: any) {
    if (e instanceof HttpError && e.status < 500) throw e;
    await pb.collection('proposals').update(p.id, { status: 'failed', error: String(e?.message || e).slice(0, 900), decided_by: user.id, decided_at: now });
    throw e;
  }
}
