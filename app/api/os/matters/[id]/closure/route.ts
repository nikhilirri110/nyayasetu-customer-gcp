// GET  /api/os/matters/:id/closure -> { state, checks, ready, can_close }
// POST /api/os/matters/:id/closure { action, checks?, note?, waive? }
//   start    open the closure checklist
//   check    tick or untick the manual checks
//   draft    Nyaya Setu drafts the closure report, lessons learned and (if Knowledge
//            cards is on) an anonymised knowledge card for the firm (queued job)
//   close    close the matter (all checks, or the automatic ones waived with a note)
//   reopen   back to the status it had, with full history
//   cancel   leave the checklist without closing
// Partners and admins on the team, or the responsible partner. Needs the
// firm's Matter closure switch. Closed matters keep everything.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireMatter } from '@/lib/os/server';
import { queueJob } from '@/lib/os/jobs';
import { workflowOn } from '@/lib/os/workflow';
import { closureChecks, readyToClose, MANUAL_CHECKS } from '@/lib/os/closure';
import type { ClosureState, MatterRecord, UserRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const Body = z.object({
  action: z.enum(['start', 'check', 'draft', 'close', 'reopen', 'cancel']),
  checks: z.record(z.string(), z.boolean()).optional(),
  note: z.string().max(2000).optional(),
  waive: z.boolean().optional(),
});

const canClose = (user: UserRecord, m: MatterRecord) => ['partner', 'admin'].includes(user.role) || m.responsible_partner === user.id;

async function counts(m: MatterRecord) {
  const pb = await adminPb();
  const c = (col: string, filter: string) => pb.collection(col).getList(1, 1, { filter: pb.filter(filter, { m: m.id }), fields: 'id' }).then((r) => r.totalItems);
  const [openDeadlines, openTasks, pendingApprovals, pendingProposals, runningPlans] = await Promise.all([
    c('deadlines', 'matter = {:m} && status = "open"'), c('tasks', 'matter = {:m} && status = "open"'), c('approvals', 'matter = {:m} && status = "pending"'),
    c('proposals', 'matter = {:m} && status = "pending"'), c('plans', 'matter = {:m} && (status = "running" || status = "approved" || status = "compiling" || status = "paused")'),
  ]);
  return { openDeadlines, openTasks, pendingApprovals, pendingProposals, runningPlans };
}

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, matter } = await requireMatter(req, id);
  const checks = closureChecks(await counts(matter), matter.closure);
  return Response.json({ state: matter.closure || null, checks, ready: readyToClose(checks), can_close: canClose(user, matter) });
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const firm = await (await adminPb()).collection('firms').getOne(user.firm).catch(() => null);
  if (!workflowOn(firm, 'closure_workflow')) throw new HttpError(403, 'The closure workflow is turned off for this firm.');
  if (!canClose(user, matter)) throw new HttpError(403, `Only a partner or admin on the ${terms().matter} can close it`);
  if (matter.status === 'archived') throw new HttpError(409, `Restore the ${terms().matter} from the archive first`);
  const b = Body.parse(await req.json());
  const cur: ClosureState = (matter.closure as ClosureState) || { status: 'checklist', checks: {} };
  const save = (closure: ClosureState, extra: Record<string, unknown> = {}) => pb.collection('matters').update(matter.id, { closure, ...extra });
  const now = new Date().toISOString();

  switch (b.action) {
    case 'start':
      if (matter.status === 'closed') throw new HttpError(409, 'Already closed');
      await save({ ...cur, status: cur.status === 'drafting' || cur.status === 'review' ? cur.status : 'checklist', checks: cur.checks || {}, started_by: user.id, started_at: cur.started_at || now });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'closure.started', summary: `${user.name} started closing ${matter.name}`, resourceType: 'matter', resourceId: matter.id });
      break;
    case 'check': {
      const allowed = new Set(MANUAL_CHECKS.map((c) => c.key));
      const next = { ...(cur.checks || {}) };
      for (const [k, v] of Object.entries(b.checks || {})) if (allowed.has(k)) next[k] = v;
      await save({ ...cur, checks: next });
      break;
    }
    case 'draft': {
      const job = await queueJob(user, 'closure_draft', { matter: matter.id, ref: matter.id, input: { note: b.note || cur.note || '' } });
      await save({ ...cur, status: 'drafting', job: job.id, note: b.note ?? cur.note, error: '' });
      return Response.json({ job: job.id });
    }
    case 'close': {
      const checks = closureChecks(await counts(matter), cur);
      const waive = !!b.waive && !!(b.note || '').trim();
      if (!readyToClose(checks, waive)) throw new HttpError(409, b.waive ? 'Add a note saying why the open items can stay open' : 'Finish the checklist first');
      await save({ ...cur, status: 'closed', ...(waive ? { note: b.note } : {}) }, { status: 'closed', closed_from: matter.status === 'closed' ? (matter.closed_from || 'active') : matter.status, closed_at: now, closed_by: user.id });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'matter.closed', summary: `${user.name} closed ${matter.name}${waive ? ' (open items waived)' : ''}`, resourceType: 'matter', resourceId: matter.id, detail: { waived: waive ? checks.filter((c) => c.auto && !c.ok).map((c) => c.key) : [], note: waive ? b.note : undefined } });
      break;
    }
    case 'reopen': {
      if (matter.status !== 'closed') throw new HttpError(409, `This ${terms().matter} is not closed`);
      const back = ['onboarding', 'active', 'on_hold'].includes(matter.closed_from || '') ? matter.closed_from! : 'active';
      await save({ ...cur, status: 'reopened', reopened_at: now, reopened_by: user.id }, { status: back });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'matter.reopened', summary: `${user.name} reopened ${matter.name} (${back.replace('_', ' ')})`, resourceType: 'matter', resourceId: matter.id });
      break;
    }
    case 'cancel':
      if (cur.status === 'closed') throw new HttpError(409, `Reopen the ${terms().matter} instead`);
      await pb.collection('matters').update(matter.id, { closure: null });
      break;
  }
  return Response.json({ ok: true });
});
