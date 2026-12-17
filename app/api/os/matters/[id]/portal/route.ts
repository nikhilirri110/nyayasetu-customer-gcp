// GET  /api/os/matters/:id/portal -> { portals } the court portals for the matter's court (registry: lib/os/portals.ts), the advocate's primary court first.
// POST /api/os/matters/:id/portal { portal, action: 'status' | 'file', documents?: [source ids] } -> { browser_task }
// Starts Nyaya Setu on a court portal in the matter's own browser (spec section 10):
//  - status: read only; it opens the status page with the case number filled
//    in, the CAPTCHA goes to the advocate, and what it reads becomes suggested
//    journey events to confirm;
//  - file: e-filing with the documents the advocate picked (checked against the
//    portal's rules first: PDF, 20 MB, 45 character names); every submit,
//    upload, payment, eSign and agreement waits for an acknowledgement, and
//    the filing number it sees is recorded on the matter.
// Matter team; needs Nyaya Setu's browser on this site and for the firm.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { assertBrowser } from '@/lib/os/browser-server';
import { documentProblems, portalById, portalGoal, portalsFor, portalSupports, matterCourts } from '@/lib/os/portals';
import { terms } from '@/lib/os/country';

const Body = z.object({
  portal: z.string().trim().max(40),
  action: z.enum(['status', 'file']),
  documents: z.array(z.string().regex(/^[a-z0-9]{1,30}$/)).max(20).optional().default([]),
});

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, matter } = await requireMatter(req, id);
  return Response.json({ portals: portalsFor(matter, Array.isArray((user as any).courts) ? (user as any).courts : []) });
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  await assertBrowser(user);
  const b = Body.parse(await jsonBody(req));
  const portal = portalById(b.portal);
  if (!portal || !portal.courts.some((c) => matterCourts(matter).includes(c))) throw new HttpError(400, `That portal is not for this ${terms().matter}'s court.`);
  if (!portalSupports(portal, b.action)) throw new HttpError(400, b.action === 'status' ? `${portal.short} has no case status search.` : `${portal.short} is not a filing portal.`);
  const cases: string[] = Array.isArray(matter.case_numbers) ? matter.case_numbers.filter(Boolean) : [];
  if (b.action === 'status' && !cases.length && !matter.cnr) throw new HttpError(400, `Add the case number (or CNR) to the ${terms().matter} first.`);
  if (b.action === 'status' && b.documents.length) throw new HttpError(400, 'A status check attaches no documents.');

  const docs: { id: string; name: string }[] = [];
  if (b.documents.length) {
    const rows: any[] = [];
    for (const sid of [...new Set(b.documents)]) {
      const s = await pb.collection('sources').getOne<any>(sid).catch(() => null);
      if (!s || s.matter !== matter.id || !s.file) throw new HttpError(400, `One of those documents is not on this ${terms().matter}.`);
      rows.push(s);
    }
    const problems = documentProblems(portal, rows);
    if (problems.length) return Response.json({ error: 'Some documents do not meet the portal\'s rules. Fix them and try again.', problems }, { status: 422 });
    docs.push(...rows.map((s) => ({ id: s.id, name: String(s.filename || s.title) })));
  }

  const live = '(status = "queued" || status = "running" || status = "waiting")';
  const busy = await pb.collection('browser_tasks').getList(1, 1, { filter: pb.filter(`matter = {:m} && ${live}`, { m: matter.id }) });
  if (busy.items.length) throw new HttpError(409, `Nyaya Setu is already working in this ${terms().matter}'s browser. Stop that task first.`);

  const client = matter.client ? await pb.collection('clients').getOne<any>(matter.client).catch(() => null) : null;
  const ids: any[] = Array.isArray((user as any).advocate_ids) ? (user as any).advocate_ids : [];
  const goal = portalGoal(portal, b.action, {
    name: matter.name, number: matter.number, case_numbers: cases, cnr: matter.cnr, court_code: matter.court_code, client: client?.name || '',
  }, {
    advocate: { name: user.name, enrolment: ids.find((x) => x?.kind === 'enrolment')?.value || (user as any).enrolment_no || '', codes: ids.filter((x) => x?.kind && x.kind !== 'enrolment').map((x) => String(x.value)).slice(0, 4) },
    documents: docs,
  }).slice(0, 4000);
  const startUrl = (b.action === 'status' ? portal.urls.status : portal.urls.efiling) || '';
  const task = await pb.collection('browser_tasks').create({
    firm: user.firm, user: user.id, matter: matter.id, goal, start_url: startUrl, status: 'queued', steps: [], source: 'app',
    portal: { id: portal.id, action: b.action, documents: docs.map((d) => d.id) },
  });
  try {
    await quick('browse', user, { task: task.id });
  } catch (err: any) {
    await pb.collection('browser_tasks').update(task.id, { status: 'failed', error: String(err?.message || err).slice(0, 500) }).catch(() => {});
    throw err;
  }
  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: 'browser.task_started', summary: `${user.name} asked Nyaya Setu to ${b.action === 'status' ? 'check the case status' : 'file online'} on ${portal.short}`.slice(0, 500),
    resourceType: 'browser_task', resourceId: task.id, detail: { portal: portal.id, action: b.action, documents: docs.map((d) => d.id) },
  });
  return Response.json({ browser_task: task.id });
});
