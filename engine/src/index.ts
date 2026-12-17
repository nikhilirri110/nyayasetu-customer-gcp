// Nyaya Setu execution engine — entry point.
import { createServer } from 'node:http';
import { config, assertLocal } from './config.js';
import { db } from './pb.js';
import { drain, recoverStuck, tick } from './runner.js';
import { handleQuick } from './quick.js';
import { llmScope } from './lanes.js';
import { recoverBrowseTasks } from './browse.js';
import { kickJobs, stopWorkflow, workflowTick, WORKFLOW_TICK_MS } from './workflow/scheduler.js';
import { startZdrWatch } from './workflow/zdr.js';

assertLocal();

// A rejected promise is a transient database/network blip: durable state lives
// in PocketBase, so the next tick picks up where this one left off. An uncaught
// exception leaves the process in an unknown state: log it and exit, and the
// container restart policy brings a clean engine back.
process.on('unhandledRejection', (err: any) => {
  console.error('[engine] unhandled rejection (continuing):', err?.stack || err?.message || err);
});
process.on('uncaughtException', (err: any) => {
  console.error('[engine] uncaught exception, exiting:', err?.stack || err?.message || err);
  process.exit(1);
});

let running = false;
let lastTick = 0;
let lastError = '';

async function loop() {
  if (running) return;
  running = true;
  try {
    await tick();
    lastTick = Date.now();
    lastError = '';
  } catch (err: any) {
    lastError = String(err?.message || err);
    console.error('[engine] tick failed:', lastError);
  } finally {
    running = false;
  }
}

async function main() {
  for (let i = 0; ; i++) {
    try { await db(); break; } catch (err: any) {
      console.error(`[engine] waiting for PocketBase (${err?.message || err})`);
      await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * (i + 1))));
    }
  }
  console.log(`[engine] Nyaya Setu execution engine up, PocketBase ${config.pbUrl}`);
  await recoverBrowseTasks();
  // Chat answers and extractions cut off by the last shutdown.
  await recoverStuck().catch((err) => console.error('[engine] startup sweep failed:', err?.message || err));
  console.log(`[engine] models: planner=${config.models.planner} review=${config.models.review} council=${config.models.council}${config.models.councilAlt ? ` + ${config.models.councilAlt}` : ''} drafting=${config.models.drafting}`);
  const planTimer = setInterval(loop, config.pollMs);
  void loop();
  // Lawyer workflow: mailbox and calendar sync, jobs, briefs, reminders (engine/src/workflow).
  startZdrWatch();
  const workflowTimer = setInterval(() => { void workflowTick(); }, WORKFLOW_TICK_MS);
  void workflowTick();
  // SIGTERM (deploy, docker stop): take no new work, let running steps finish
  // for up to ENGINE_DRAIN_MS, then put the rest and leased jobs back in the queue.
  let stopping = false;
  const shutdown = async (sig: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[engine] ${sig}: draining`);
    clearInterval(planTimer);
    clearInterval(workflowTimer);
    const ms = Number(process.env.ENGINE_DRAIN_MS || 8000);
    const [left] = await Promise.all([drain(ms), stopWorkflow()]).catch((err) => { console.error('[engine] drain failed:', err?.message || err); return [-1]; });
    console.log(`[engine] stopped${left ? ` (${left} step(s) re-queued)` : ''}`);
    process.exit(0);
  };
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });
  createServer(async (req, res) => {
    // Requests from the app and voice are someone waiting: the interactive model lane.
    if (await llmScope.run({ lane: 'interactive' }, () => handleQuick(req, res))) return;
    if (req.url === '/healthz') {
      const ok = Date.now() - lastTick < 60_000;
      res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok, lastTick, lastError, models: config.models }));
      return;
    }
    if (req.url === '/kick' && req.method === 'POST') { void loop(); void kickJobs(); void workflowTick(); res.writeHead(202); res.end(); return; }
    res.writeHead(404); res.end();
  }).listen(config.port, () => console.log(`[engine] health on :${config.port}`));
}

main().catch((err) => { console.error(err); process.exit(1); });
