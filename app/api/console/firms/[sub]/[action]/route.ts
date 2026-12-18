// POST /api/console/firms/:sub/:action
//   license      body: License         set seats, expiry, budget, features (applied at once)
//   person       body: {name,email,role} invite one more person (within seats)
//   person-state body: {id, disabled}   deactivate or reactivate a person
//   auto-upgrade body: {on}
//   upgrade      body: {version?}       backup, then the newest (or that) version
//   rollback | backup | suspend | resume | retry
//   destroy                             Type 3 only: remove the firm's VM
// Long actions run in the background; the page follows ns_events.
// The instance actions (people, license, upgrade, backup) need the console to
// reach the firm, which only works for firms on the shared server.
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { instanceApi, nsEvent } from '@/lib/os/console';
import { LicenseSchema } from '@/lib/os/license';
import { firmJob, provisionFirm } from '@/lib/os/console-flow';
import { queueType3Job, latestType3Job } from '@/lib/os/type3-jobs';
import { requireConsoleAdmin } from '../../../_auth';

const ROLES = ['partner', 'associate', 'paralegal', 'knowledge', 'admin'] as const;
const SHARED_ONLY = 'This action needs the shared server; Type 3 firms manage this from their own deployment';

export const POST = handle(async (req: Request, ctx: { params: Promise<{ sub: string; action: string }> }) => {
  const { user } = await requireConsoleAdmin(req);
  const { sub, action } = await ctx.params;
  const pb = await adminPb();
  const f = await pb.collection('ns_firms').getFirstListItem<any>(pb.filter('sub = {:s}', { s: sub })).catch(() => null);
  if (!f) throw new HttpError(404, 'No such firm');
  const body = await req.json().catch(() => ({}));
  const live = () => { if (f.status !== 'active' || !f.console_key) throw new HttpError(409, `${f.name} is ${f.status}`); };

  if (f.deployment_type === 'type3') {
    const current = await latestType3Job(f.id);
    if (current && ['queued', 'leased', 'running'].includes(current.status)) {
      throw new HttpError(409, 'Wait for the current deployment job to finish');
    }
    if (action === 'retry') {
      if (current?.kind === 'type3_destroy') throw new HttpError(409, 'Retry removal from the firm page');
      if (!['failed', 'provisioning'].includes(f.status)) throw new HttpError(409, `${f.name} is ${f.status}; only a failed deployment can be retried`);

      const job = await queueType3Job(f.id, f.sub, 'type3_apply', user.email);
      await pb.collection('ns_firms').update(f.id, { terraform_job_id: job.id });
      await nsEvent(f.id, 'type3.retry', `${user.email} queued another attempt (job ${job.id})`, {}, user.email);
      return Response.json({ started: 'apply', job: job.id }, { status: 202 });
    }
    if (action === 'destroy') {
      if (body?.firmId !== f.id || body?.confirm !== f.sub) throw new HttpError(409, 'Confirm the current firm subdomain');

      const job = await queueType3Job(f.id, f.sub, 'type3_destroy', user.email);
      await nsEvent(f.id, 'type3.destroy', `${user.email} queued removal of the VM (job ${job.id})`, {}, user.email);
      return Response.json({ started: 'destroy', job: job.id }, { status: 202 });
    }
    throw new HttpError(409, SHARED_ONLY);
  }

  switch (action) {
    case 'license': {
      live();
      const l = LicenseSchema.parse(body);
      await instanceApi(f.sub, f.console_key, '/license', { method: 'PUT', json: l });
      await pb.collection('ns_firms').update(f.id, { license: l });
      await nsEvent(f.id, 'license', `License: ${l.seats} seats, until ${l.expires_on || 'no end date'}, ₹${l.budget_inr.toLocaleString('en-IN')} a month, voice ${l.features.voice ? 'on' : 'off'}, cause lists ${l.features.causelists ? 'on' : 'off'}`, {}, user.email);
      return Response.json({ ok: true });
    }
    case 'person': {
      live();
      const p = z.object({ name: z.string().trim().min(1).max(300), email: z.string().trim().toLowerCase().email(), role: z.enum(ROLES) }).parse(body);
      const r = await instanceApi<{ link: string; emailed: boolean }>(f.sub, f.console_key, '/people', { json: p });
      await nsEvent(f.id, 'person.invited', `Invited ${p.name} <${p.email}> as ${p.role}${r.emailed ? '' : ' (email not sent)'}`, {}, user.email);
      return Response.json(r);
    }
    case 'person-state': {
      live();
      const p = z.object({ id: z.string().min(5).max(40), disabled: z.boolean() }).parse(body);
      await instanceApi(f.sub, f.console_key, `/people/${p.id}`, { method: 'PATCH', json: { disabled: p.disabled } });
      await nsEvent(f.id, p.disabled ? 'person.deactivated' : 'person.reactivated', `${p.disabled ? 'Deactivated' : 'Reactivated'} a person`, {}, user.email);
      return Response.json({ ok: true });
    }
    case 'auto-upgrade': {
      const on = z.object({ on: z.boolean() }).parse(body).on;
      await pb.collection('ns_firms').update(f.id, { auto_upgrade: on });
      await nsEvent(f.id, 'auto-upgrade', `Auto-upgrade ${on ? 'on' : 'off'}`, {}, user.email);
      return Response.json({ ok: true });
    }
    case 'upgrade': case 'rollback': case 'backup': case 'suspend': case 'resume': {
      const version = action === 'upgrade' ? z.object({ version: z.string().regex(/^[a-f0-9]{7,40}$/).optional() }).parse(body).version || '' : '';
      void firmJob(f.id, action, user.email, version);
      return Response.json({ started: action }, { status: 202 });
    }
    case 'retry': {
      if (f.status !== 'failed') throw new HttpError(409, 'Only a failed firm can be retried');
      await pb.collection('ns_firms').update(f.id, { status: 'provisioning' });
      void provisionFirm(f.id, user.email, true);
      return Response.json({ started: 'provision' }, { status: 202 });
    }
    default:
      throw new HttpError(404, 'No such action');
  }
});
