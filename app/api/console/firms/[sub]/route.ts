// GET /api/console/firms/:sub: the firm, its history and its people.
// A Type 3 firm runs on its own VM, which the console cannot reach, so it gets
// its latest Terraform job instead of a people list.
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { instanceApi } from '@/lib/os/console';
import { latestType3Job } from '@/lib/os/type3-jobs';
import { requireConsoleAdmin } from '../../_auth';

export const GET = handle(async (req: Request, ctx: { params: Promise<{ sub: string }> }) => {
  await requireConsoleAdmin(req);
  const { sub } = await ctx.params;
  const pb = await adminPb();
  const f = await pb.collection('ns_firms').getFirstListItem<any>(pb.filter('sub = {:s}', { s: sub })).catch((error) => {
    if (error?.status === 404) return null;
    throw error;
  });
  if (!f) throw new HttpError(404, 'No such firm');
  const events = await pb.collection('ns_events').getList<any>(1, 60, { filter: pb.filter('firm = {:f}', { f: f.id }), sort: '-created' });
  const isType3 = f.deployment_type === 'type3';
  let people: any = null;
  let job: Awaited<ReturnType<typeof latestType3Job>> = null;
  if (isType3) job = await latestType3Job(f.id);
  else if (f.status === 'active' && f.console_key) people = await instanceApi(f.sub, f.console_key, '/people', { timeoutMs: 15_000 }).catch((e) => ({ error: e.message }));
  const { console_key: _console_key, ...firm } = f;
  return Response.json({
    firm: { ...firm, terraform_state_prefix: isType3 ? firm.terraform_state_prefix : undefined },
    job,
    events: events.items.map((e) => ({ ...e, detail: e.kind === 'provision.firm' ? e.detail : undefined })),
    people,
  });
});
