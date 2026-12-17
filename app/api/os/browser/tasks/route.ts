// POST /api/os/browser/tasks: give Nyaya Setu a job to do in a browser.
//   { goal, url?, matter?, source? } -> { task }
// With a matter, Nyaya Setu works in that matter's own browser (its saved session,
// shared by the team; the lawyer must be on the team). Without one, in the
// lawyer's own. One task at a time per browser. The engine runs it
// (engine/src/browse.ts) and the lawyer watches it live.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { assertBrowser, browserMatter } from '@/lib/os/browser-server';
import { terms } from '@/lib/os/country';

const Body = z.object({
  goal: z.string().trim().min(8).max(4000),
  url: z.string().trim().max(2000).optional().default(''),
  matter: z.string().trim().max(40).optional().default(''),
  source: z.enum(['app', 'voice']).default('app'),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  await assertBrowser(user);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  if (b.matter) await browserMatter(user, b.matter);
  if (b.url && !/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}([/?#:].*)?$/i.test(b.url)) throw new HttpError(400, 'That start address does not look like a web address.');
  const live = '(status = "queued" || status = "running" || status = "waiting")';
  const busy = await pb.collection('browser_tasks').getList(1, 1, {
    filter: b.matter ? pb.filter(`matter = {:m} && ${live}`, { m: b.matter }) : pb.filter(`user = {:u} && matter = "" && ${live}`, { u: user.id }),
  });
  if (busy.items.length) throw new HttpError(409, b.matter ? `Nyaya Setu is already working in this ${terms().matter}'s browser. Stop that task first.` : 'Nyaya Setu is already working in your browser. Stop that task first.');
  const task = await pb.collection('browser_tasks').create({ firm: user.firm, user: user.id, matter: b.matter || '', goal: b.goal, start_url: b.url, status: 'queued', steps: [], source: b.source });
  try {
    await quick('browse', user, { task: task.id });
  } catch (err: any) {
    await pb.collection('browser_tasks').update(task.id, { status: 'failed', error: String(err?.message || err).slice(0, 500) }).catch(() => {});
    throw err;
  }
  await audit({ firm: user.firm, matter: b.matter || undefined, actor: user, type: 'browser.task_started', summary: `${user.name} asked Nyaya Setu to work in ${b.matter ? `the ${terms().matter}'s` : 'their'} browser`, resourceType: 'browser_task', resourceId: task.id });
  return Response.json({ task: task.id });
});
