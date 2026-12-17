// Local try-out of Nyaya Setu's browser agent against the local stack (no engine loop).
//   npx tsx scripts/browse-try.ts <firm> <user> "<goal>" [startUrl] [approve]
import { db } from '../src/pb.js';
import { browseControl, startBrowse } from '../src/browse.js';

const [firm, user, goal, url = '', approve = ''] = process.argv.slice(2);
const pb = await db();
const task = await pb.collection('browser_tasks').create({ firm, user, goal, start_url: url, status: 'queued', steps: [], source: 'app' });
await startBrowse({ firm, user: { id: user }, task: task.id });
let seen = 0;
for (;;) {
  await new Promise((r) => setTimeout(r, 2000));
  const t: any = await pb.collection('browser_tasks').getOne(task.id);
  for (const s of (t.steps || []).slice(seen)) console.log(`  [${s.kind}] ${String(s.text).slice(0, 160)}`);
  seen = (t.steps || []).length;
  if (t.status === 'waiting' && t.ask) {
    console.log(`  >> waiting (${t.ask.kind}): ${t.ask.message.slice(0, 160)}`);
    if (t.ask.kind === 'captcha' && approve === 'handback') {
      // Simulates the lawyer taking over, solving it and handing back in the live view.
      await new Promise((r) => setTimeout(r, 3000));
      await fetch(`${process.env.BROWSER_URL}/s/${user}/control`, { method: 'POST', headers: { 'x-browser-key': process.env.BROWSER_KEY!, 'Content-Type': 'application/json' }, body: JSON.stringify({ to: 'agent' }) });
      console.log('  >> (simulated) lawyer handed the browser back');
    }
    if (t.ask.kind === 'approval') await browseControl({ firm, user: { id: user }, task: task.id, action: approve === 'approve' ? 'approve' : 'deny', note: approve === 'approve' ? undefined : 'Not now, this is a test.' }).catch(() => {});
  }
  if (['done', 'failed', 'stopped'].includes(t.status)) {
    console.log(`STATUS ${t.status} cost=$${Number(t.cost_usd || 0).toFixed(3)} error=${t.error || ''}`);
    console.log(`RESULT:\n${t.result}`);
    process.exit(0);
  }
}
