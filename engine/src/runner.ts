// Durable execution loop. All state lives in PocketBase, so the engine can be
// killed and restarted at any point: stale "running" steps are re-queued and
// resumed; idempotency keys + handler guards prevent duplicate side effects.
import { db } from './pb.js';
import { config } from './config.js';
import { audit, sha256 } from './audit.js';
import { decide } from './policy.js';
import { compilePlan } from './planner.js';
import { answerMessage } from './chat.js';
import { buildGraph } from './graph/build.js';
import { ingestSource } from './capabilities/ingest.js';
import { HANDLERS } from './capabilities/index.js';
import { CAP } from './registry.js';
import { assertBudget, BudgetError } from './budget.js';
const CAP_USES_MODEL = (c: string) => !!CAP[c]?.usesModel;
import { loadMatter, loadFirm, recomputeHealth, setLisa, loadIssues, archivedMatters } from './matter.js';
import type { Step, Plan, StepCtx } from './capabilities/types.js';
import { guardStep, StepStopped, type StepGuard } from './step-guard.js';
import { llmScope } from './lanes.js';

const inflight = new Set<string>();       // step ids / plan ids / message ids being worked
const touched = new Set<string>();        // matters whose health needs recompute
const live = new Map<string, { plan: string; guard: StepGuard }>(); // running steps, by step id
let lastHealth = 0;
let lastSweep = Date.now();
let draining = false;

// A step that reports no progress for STEP_IDLE_MS (one model call can take 27
// minutes with retries) or runs past STEP_MAX_MS is aborted and fails.
const STEP_IDLE_MS = Number(process.env.STEP_IDLE_MS || 35 * 60_000);
const STEP_MAX_MS = Number(process.env.STEP_MAX_MS || 12 * 3600_000);
const SWEEP_EVERY_MS = 5 * 60_000;
const STUCK_MS = Number(process.env.STUCK_MS || 45 * 60_000);

const TERMINAL = new Set(['completed', 'skipped', 'cancelled', 'failed']);

// Model-capacity back-off (subscription session limits, provider 429s).
const CAPACITY_BACKOFF_MS = Number(process.env.CAPACITY_BACKOFF_MS || 5 * 60 * 1000);
let capacityPausedUntil = 0;
export function isCapacityError(msg: string) {
  return /session limit|rate.?limit|usage limit|overloaded|too many requests|\b429\b|\b529\b|capacity/i.test(msg);
}
const capacityPaused = () => Date.now() < capacityPausedUntil;

export async function tick() {
  if (draining) return;
  const pb = await db();
  if (Date.now() - lastSweep > SWEEP_EVERY_MS) { lastSweep = Date.now(); await recoverStuck(STUCK_MS).catch((e) => console.error('[sweep]', e?.message || e)); }
  await stopHalted().catch((e) => console.error('[halt]', e?.message || e));
  await Promise.all([compilePending(), advancePlans(), incrementalWatch(), indexEdited(), answerPending(), graphPending()]);
  if (touched.size && Date.now() - lastHealth > 2500) {
    lastHealth = Date.now();
    const ids = [...touched];
    touched.clear();
    for (const id of ids) await recomputeHealth(id).catch(() => {});
  }
  void pb;
}

async function compilePending() {
  const pb = await db();
  const plans = await pb.collection('plans').getFullList<any>({ filter: 'status = "compiling"' });
  const archived = await archivedMatters(plans.map((p) => p.matter));
  for (const p of plans) {
    if (inflight.has(p.id) || archived.has(p.matter)) continue;
    inflight.add(p.id);
    compilePlan(p.id)
      .catch(async (err) => {
        console.error('[planner]', err);
        await pb.collection('plans').update(p.id, { status: 'failed', error: String(err?.message || err).slice(0, 900) });
        await setLisa(p.matter, 'blocked', 'Could not compile a plan. See details');
      })
      .finally(() => { inflight.delete(p.id); touched.add(p.matter); });
  }
}

async function advancePlans() {
  const pb = await db();
  const approved = await pb.collection('plans').getFullList<any>({ filter: 'status = "approved"' });
  // Archived matters: approved plans wait and running plans dispatch no new steps until restored.
  const held = await archivedMatters(approved.map((p) => p.matter));
  for (const p of approved) {
    if (held.has(p.matter)) continue;
    await pb.collection('plans').update(p.id, { status: 'running' });
    await audit({ firm: (await loadMatter(p.matter)).firm, matter: p.matter, type: 'plan.started', summary: `Started executing: ${p.summary || p.objective}`, resourceType: 'plan', resourceId: p.id });
  }
  const running = await pb.collection('plans').getFullList<Plan>({ filter: 'status = "running"' });
  const archived = await archivedMatters(running.map((p) => p.matter));
  for (const plan of running) if (!archived.has(plan.matter)) await advancePlan(plan).catch((e) => console.error('[advance]', plan.id, e?.message || e));
}

async function advancePlan(plan: Plan) {
  const pb = await db();
  const steps = await pb.collection('plan_steps').getFullList<Step>({ filter: pb.filter('plan = {:p}', { p: plan.id }), sort: 'seq' });
  const byKey = new Map(steps.map((s) => [s.key, s]));
  const matter = await loadMatter(plan.matter);
  const firm = await loadFirm(matter.firm);
  let active = false;

  for (const s of steps) {
    if (TERMINAL.has(s.status) || s.status === 'blocked') continue;
    active = true;
    if (inflight.has(s.id)) continue;

    // Durability: a "running" step no engine is working on → resume it.
    if (s.status === 'running') {
      const hb = Date.parse((s as any).heartbeat_at || (s as any).started_at || '') || 0;
      if (Date.now() - hb > Math.min(config.stepStaleMs, 90_000)) {
        await pb.collection('plan_steps').update(s.id, { status: 'queued', progress_note: 'Resuming after interruption' });
        await audit({ firm: matter.firm, matter: matter.id, type: 'step.resumed', actorType: 'system', summary: `Resumed "${s.title}" after an interruption`, resourceType: 'plan_step', resourceId: s.id });
      }
      continue;
    }

    const deps = (s.depends_on || []).map((k) => byKey.get(k)).filter(Boolean) as Step[];
    if (deps.some((d) => d.status === 'failed' || d.status === 'cancelled')) {
      await pb.collection('plan_steps').update(s.id, { status: 'cancelled', progress_note: `Not run: "${deps.find((d) => d.status === 'failed' || d.status === 'cancelled')!.title}" did not complete` });
      continue;
    }
    if (!deps.every((d) => d.status === 'completed' || d.status === 'skipped')) continue;

    if (s.status === 'waiting_judgment') {
      const waiting = await loadIssues(matter.id, 'status = "needs_judgment"');
      if (!waiting.length) void runStep(s, plan, byKey);
      continue;
    }

    // Policy is re-evaluated at execution time (it may have changed since planning).
    const decision = decide(s.capability, matter, firm);
    if (decision.rule === 'blocked') {
      await pb.collection('plan_steps').update(s.id, { status: 'blocked', policy_decision: decision, progress_note: decision.reason });
      await audit({ firm: matter.firm, matter: matter.id, type: 'policy.blocked', actorType: 'system', actorLabel: 'Policy engine', summary: `Blocked "${s.title}": ${decision.reason}`, policy: decision as any, resourceType: 'plan_step', resourceId: s.id });
      continue;
    }
    if (decision.rule === 'approval') {
      const outcome = await ensureApproval(s, plan, matter, byKey, decision);
      if (outcome !== 'approved') continue;
    }
    if (capacityPaused() && CAP_USES_MODEL(s.capability)) continue;
    void runStep(s, plan, byKey);
  }

  if (!active) {
    const failed = steps.some((s) => s.status === 'failed');
    await pb.collection('plans').update(plan.id, { status: failed ? 'failed' : 'completed', completed_at: new Date().toISOString() });
    const monitoring = steps.some((s) => s.capability === 'matter.monitor' && s.status === 'completed');
    await setLisa(matter.id, monitoring ? 'idle' : 'idle', monitoring ? 'Monitoring the matter for new documents and correspondence' : 'Plan complete');
    await audit({ firm: matter.firm, matter: matter.id, type: failed ? 'plan.failed' : 'plan.completed', summary: `${failed ? 'Plan finished with failures' : 'Plan complete'}: ${plan.summary || plan.objective}`, resourceType: 'plan', resourceId: plan.id });
    touched.add(matter.id);
  } else {
    const waitingJ = steps.some((s) => s.status === 'waiting_judgment');
    const waitingA = steps.some((s) => s.status === 'waiting_approval');
    const run = steps.find((s) => s.status === 'running');
    const state = run ? 'running' : waitingJ || waitingA ? 'waiting' : 'running';
    const note = run ? `${run.title}${(run as any).progress_note ? `, ${(run as any).progress_note}` : ''}` : waitingJ ? 'Waiting for your judgment on open decisions' : waitingA ? 'Waiting for your approval' : 'Working';
    if (matter.lisa_state !== state || (matter as any).lisa_note !== note) await setLisa(matter.id, state, note);
  }
}

/** Create (or read) the approval gate for a step. Returns its current status. */
async function ensureApproval(s: Step, plan: Plan, matter: any, byKey: Map<string, Step>, decision: any): Promise<string> {
  const pb = await db();
  if (s.approval) {
    const a = await pb.collection('approvals').getOne<any>(s.approval);
    if (a.status === 'approved') return 'approved';
    if (a.status === 'rejected') {
      await pb.collection('plan_steps').update(s.id, { status: 'cancelled', progress_note: `Rejected by attorney${a.decision_note ? `: ${a.decision_note}` : ''}` });
      return 'rejected';
    }
    if (a.status === 'returned') {
      // "Return to Nyaya Setu": re-run the drafting dependency with the lawyer's note, then ask again.
      const draft = (s.depends_on || []).map((k) => byKey.get(k)).find((d) => d && ['email.draft', 'memo.draft'].includes(d.capability));
      if (draft) {
        await pb.collection('plan_steps').update(draft.id, { status: 'queued', params: { ...(draft.params || {}), revision_note: a.decision_note || '' }, progress: 0, progress_note: 'Revising per attorney instructions' });
      }
      await pb.collection('plan_steps').update(s.id, { status: 'queued', approval: '', progress_note: 'Returned to Nyaya Setu for revision' });
      return 'returned';
    }
    if (s.status !== 'waiting_approval') await pb.collection('plan_steps').update(s.id, { status: 'waiting_approval' });
    return 'pending';
  }
  const depOut = (cap: string) => (s.depends_on || []).map((k) => byKey.get(k)).find((d) => d?.capability === cap)?.output as any;
  const users = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: matter.firm }) });
  const partner = users.find((u: any) => u.id === matter.responsible_partner);
  const unresolved = (await loadIssues(matter.id, 'status = "needs_judgment"')).length;
  const verifiedSources = new Set((await pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m} && verified = true && authority_type = "client_document"', { m: matter.id }), fields: 'source' })).map((e) => e.source)).size;
  let body: any;
  if (s.capability === 'email.send_external') {
    const email = depOut('email.draft')?.email || {};
    const payload = { to: email.to || [], cc: email.cc || [], subject: email.subject || '', body: email.body || '' };
    body = {
      title: `Send external email: “${payload.subject}”`, summary: payload.to.length ? `To ${payload.to.join(', ')}. Drafted by Nyaya Setu from the matter record.` : 'No recipient yet: add one before approving. Drafted by Nyaya Setu from the matter record.',
      reason: 'External communication to a party outside the firm', payload, payload_hash: sha256(JSON.stringify(payload)),
      work_product: depOut('email.draft')?.work_product || '', required_role: 'partner',
    };
  } else if (s.capability === 'workproduct.approve') {
    const memo = depOut('memo.draft') || {};
    body = {
      title: 'Partner sign-off: legal due diligence memorandum', summary: `Memo v-latest · ${memo.citations ?? 0} citations resolving to source · ${memo.excluded_unverified ?? 0} unverified items excluded.`,
      reason: 'Final work product requires the responsible partner', payload: { work_product: memo.work_product }, work_product: memo.work_product || '', required_role: 'partner',
    };
  } else {
    body = { title: s.title, summary: s.description, reason: decision.reason, payload: { params: s.params }, required_role: 'any' };
  }
  const a = await pb.collection('approvals').create({
    matter: matter.id, plan: plan.id, step: s.id, action: s.capability, risk_class: decision.risk_class, status: 'pending',
    policy: `${decision.reason} (${decision.policy_ref})`, basis_count: verifiedSources, unresolved_count: unresolved, ...body,
  });
  await pb.collection('plan_steps').update(s.id, { status: 'waiting_approval', approval: a.id, policy_decision: decision, progress_note: `Waiting for ${partner?.name || 'attorney'} approval` });
  await audit({ firm: matter.firm, matter: matter.id, type: 'approval.requested', summary: `Requested approval: ${body.title}`, policy: decision, resourceType: 'approval', resourceId: a.id });
  touched.add(matter.id);
  return 'pending';
}

async function runStep(s: Step, plan: Plan, byKey: Map<string, Step>) {
  if (inflight.has(s.id) || draining) return;
  inflight.add(s.id);
  try {
    // Inside the try: a PocketBase blip here must not leave the step in flight until restart.
    const matter = await loadMatter(plan.matter);
    await executeStep(s, plan, byKey, matter, await loadFirm(matter.firm));
  } catch (err: any) {
    console.error('[step]', s.capability, 'could not run:', String(err?.message || err).slice(0, 300));
  } finally {
    inflight.delete(s.id);
    touched.add(plan.matter);
  }
}

async function executeStep(s: Step, plan: Plan, byKey: Map<string, Step>, matter: any, firm: any) {
  const pb = await db();
  const handler = HANDLERS[s.capability];
  const guard = guardStep(STEP_IDLE_MS, STEP_MAX_MS);
  live.set(s.id, { plan: plan.id, guard });
  let cost = 0;
  // The heartbeat only beats while the step makes progress, so a hung step goes stale and is reaped.
  const hb = setInterval(() => { if (guard.alive()) pb.collection('plan_steps').update(s.id, { heartbeat_at: new Date().toISOString() }).catch(() => {}); }, 20_000);
  try {
    if (!handler) throw new Error(`No handler for ${s.capability}`);
    if (CAP[s.capability]?.usesModel) await assertBudget(matter.firm);
    await pb.collection('plan_steps').update(s.id, {
      status: 'running', attempts: (s.attempts || 0) + 1, started_at: (s as any).started_at || new Date().toISOString(), heartbeat_at: new Date().toISOString(), error: '',
    });
    if (s.status !== 'waiting_judgment') await audit({ firm: matter.firm, matter: matter.id, type: 'step.started', summary: `Started: ${s.title}`, resourceType: 'plan_step', resourceId: s.id, policy: (s as any).policy_decision || undefined });
    await setLisa(matter.id, 'running', s.title);
    const deps: Record<string, any> = {};
    for (const k of s.depends_on || []) deps[k] = byKey.get(k)?.output;
    const ctx: StepCtx = {
      step: { ...s }, plan, matter, firm, signal: guard.signal, deps,
      progress: async (pct, note) => { guard.touch(); touched.add(matter.id); await pb.collection('plan_steps').update(s.id, { progress: Math.round(pct), progress_note: note.slice(0, 480), heartbeat_at: new Date().toISOString() }); },
      metered: async (r, purpose, resource) => {
        guard.touch();
        cost += r.costUsd;
        await audit({
          firm: matter.firm, matter: matter.id, type: 'model.call', summary: `${purpose} · ${r.model}`, model: r.model, costUsd: r.costUsd,
          tokensIn: r.tokensIn, tokensOut: r.tokensOut, requestHash: r.requestHash, resultHash: r.resultHash,
          resourceType: resource?.type || 'plan_step', resourceId: resource?.id || s.id, detail: { ms: r.ms, step: s.id },
        });
      },
    };
    const res = await guard.race(llmScope.run({ firm: matter.firm, lane: 'bulk' }, () => handler(ctx)));
    guard.done();
    // Cancelled while the handler ran: keep the cost, drop the result.
    const current = await pb.collection('plans').getOne<any>(plan.id, { fields: 'status' }).catch(() => null);
    if (current?.status === 'cancelled') throw new StepStopped('cancelled');
    const status = res.status || 'completed';
    await pb.collection('plan_steps').update(s.id, {
      status, output: { ...res.output, summary: res.summary || '' }, progress: status === 'completed' ? 100 : (s.progress || 0),
      progress_note: res.summary || '', finished_at: status === 'completed' ? new Date().toISOString() : '', cost_usd: ((s as any).cost_usd || 0) + cost,
    });
    // Atomic increment: steps of one plan finish concurrently.
    await pb.collection('plans').update(plan.id, { 'cost_usd+': cost });
    if (status === 'completed') await audit({ firm: matter.firm, matter: matter.id, type: 'step.completed', summary: `Completed: ${s.title}${res.summary ? `, ${res.summary}` : ''}`, resourceType: 'plan_step', resourceId: s.id, costUsd: cost });
    else if (s.status !== 'waiting_judgment') await audit({ firm: matter.firm, matter: matter.id, type: 'step.waiting_judgment', summary: `${s.title}: ${res.summary}`, resourceType: 'plan_step', resourceId: s.id });
  } catch (caught: any) {
    // A stopped or timed-out step reports why it stopped, not the abort error its handler threw.
    const err = guard.signal.aborted && guard.signal.reason instanceof Error ? guard.signal.reason : caught;
    const msg = String(err?.message || err).slice(0, 1500);
    console.error('[step]', s.capability, msg);
    if (err instanceof StepStopped) {
      // Cancelled: stop here. Paused or shutting down: back in the queue, without using an attempt.
      const cancelled = err.reason === 'cancelled';
      await pb.collection('plan_steps').update(s.id, { status: cancelled ? 'cancelled' : 'queued', attempts: s.attempts || 0, progress_note: cancelled ? 'Stopped: the plan was cancelled' : err.reason === 'paused' ? 'Paused' : 'Resuming after a restart', cost_usd: ((s as any).cost_usd || 0) + cost });
      if (cancelled) await audit({ firm: matter.firm, matter: matter.id, type: 'step.cancelled', actorType: 'system', summary: `Stopped "${s.title}": the plan was cancelled`, resourceType: 'plan_step', resourceId: s.id, costUsd: cost });
      return;
    }
    if (isCapacityError(msg)) {
      // Model capacity (rate / session limit): not the step's fault. Pause all
      // model work, re-queue without consuming an attempt, resume automatically.
      capacityPausedUntil = Date.now() + CAPACITY_BACKOFF_MS;
      await pb.collection('plan_steps').update(s.id, { status: 'queued', attempts: s.attempts || 0, progress_note: 'Paused: model capacity reached, resuming automatically', cost_usd: ((s as any).cost_usd || 0) + cost });
      await audit({ firm: matter.firm, matter: matter.id, type: 'step.paused', actorType: 'system', summary: `Paused "${s.title}", model capacity reached; will resume automatically`, resourceType: 'plan_step', resourceId: s.id });
      return;
    }
    const attempts = (s.attempts || 0) + 1;
    const retry = attempts < 2 && !(err instanceof BudgetError) && !/refusing|not granted|No granted approval/i.test(msg);
    await pb.collection('plan_steps').update(s.id, { status: retry ? 'queued' : 'failed', error: msg, progress_note: retry ? 'Retrying after an error' : `Failed: ${msg.slice(0, 200)}`, cost_usd: ((s as any).cost_usd || 0) + cost });
    await audit({ firm: matter.firm, matter: matter.id, type: retry ? 'step.retry' : 'step.failed', actorType: 'system', summary: `${retry ? 'Retrying' : 'Failed'}: ${s.title}, ${msg.slice(0, 300)}`, resourceType: 'plan_step', resourceId: s.id });
  } finally {
    clearInterval(hb);
    guard.done();
    live.delete(s.id);
    touched.add(matter.id);
  }
}

/** Abort running steps whose plan was cancelled or paused, so they stop spending. */
export async function stopHalted() {
  if (!live.size) return;
  const pb = await db();
  const plans = [...new Set([...live.values()].map((l) => l.plan))];
  const halted = new Map<string, 'cancelled' | 'paused'>();
  for (let i = 0; i < plans.length; i += 50) {
    const rows = await pb.collection('plans').getFullList<any>({ filter: plans.slice(i, i + 50).map((id) => pb.filter('id = {:id}', { id })).join(' || '), fields: 'id,status' });
    for (const r of rows) if (r.status === 'cancelled' || r.status === 'paused') halted.set(r.id, r.status);
  }
  for (const { plan, guard } of live.values()) {
    const st = halted.get(plan);
    if (st) guard.stop(new StepStopped(st));
  }
}

/**
 * After a restart (olderThanMs = 0) and every few minutes (older rows only):
 * chat messages left "running" fail with a "please ask again" reply, and
 * sources left "extracting" go back to the queue. Work in flight here is skipped.
 */
export async function recoverStuck(olderThanMs = 0) {
  const pb = await db();
  const old = olderThanMs ? pb.filter(' && updated < {:c}', { c: new Date(Date.now() - olderThanMs).toISOString().replace('T', ' ') }) : '';
  const msgs = (await pb.collection('messages').getFullList<any>({ filter: `status = "running"${old}`, fields: 'id,role', batch: 200 })).filter((m) => !inflight.has(m.id));
  for (const m of msgs) {
    await pb.collection('messages').update(m.id, m.role === 'user' ? { status: 'failed' } : { status: 'failed', content: 'I was interrupted before I could finish this answer. Please ask again.', error: 'Interrupted by an engine restart' }).catch(() => {});
  }
  const srcs = (await pb.collection('sources').getFullList<any>({ filter: `status = "extracting"${old}`, fields: 'id', batch: 200 })).filter((s) => !inflight.has(`edit:${s.id}`));
  for (const s of srcs) await pb.collection('sources').update(s.id, { status: 'queued', error: '' }).catch(() => {});
  if (msgs.length || srcs.length) console.log(`[sweep] reset ${msgs.length} interrupted message(s) and ${srcs.length} interrupted extraction(s)`);
  return { messages: msgs.length, sources: srcs.length };
}

/** Graceful shutdown: take no new work, wait up to `ms` for running steps, then put the rest back in the queue. */
export async function drain(ms: number) {
  draining = true;
  const until = Date.now() + ms;
  while (live.size && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
  for (const { guard } of live.values()) guard.stop(new StepStopped('shutdown'));
  const grace = Date.now() + 3000;
  while (live.size && Date.now() < grace) await new Promise((r) => setTimeout(r, 100));
  return live.size;
}

// ── Incremental matter updates ("what changed") ───────────────────────────
const firstSeenQueued = new Map<string, number>();

async function incrementalWatch() {
  const pb = await db();
  const queued = await pb.collection('sources').getFullList<any>({ filter: 'status = "queued" && origin != "chat" && origin != "edited"', fields: 'id,matter,created,origin' });
  const byMatter = new Map<string, any[]>();
  for (const s of queued) (byMatter.get(s.matter) || byMatter.set(s.matter, []).get(s.matter)!).push(s);
  const archived = await archivedMatters([...byMatter.keys()]);
  for (const [matterId, list] of byMatter) {
    if (inflight.has(`inc:${matterId}`) || archived.has(matterId)) continue;
    const plans = await pb.collection('plans').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matterId }), sort: '-created' });
    const hasBaseline = plans.some((p) => p.kind === 'objective' && ['running', 'completed'].includes(p.status));
    const busyWithIngest = plans.some((p) => ['compiling', 'proposed', 'approved'].includes(p.status) || (p.status === 'running' && p.kind === 'incremental'));
    if (!hasBaseline || busyWithIngest) continue;
    // A running objective plan that has not ingested yet will pick these up itself.
    const runningObjective = plans.find((p) => p.kind === 'objective' && p.status === 'running');
    if (runningObjective) {
      const ingest = await pb.collection('plan_steps').getList(1, 1, { filter: pb.filter('plan = {:p} && capability = "source.ingest" && status = "completed"', { p: runningObjective.id }) });
      if (!ingest.items.length) continue;
    }
    // Debounce multi-file drops.
    const newest = Math.max(...list.map((s) => Date.parse(s.created)));
    const seen = firstSeenQueued.get(matterId) || Date.now();
    firstSeenQueued.set(matterId, seen);
    if (Date.now() - newest < 6000) continue;
    firstSeenQueued.delete(matterId);
    inflight.add(`inc:${matterId}`);
    try { await startIncremental(matterId, list); } finally { inflight.delete(`inc:${matterId}`); }
  }
}

async function startIncremental(matterId: string, newSources: any[]) {
  const pb = await db();
  const matter = await loadMatter(matterId);
  const firm = await loadFirm(matter.firm);
  const ids = newSources.map((s) => s.id);
  const hasEmail = newSources.some((s) => s.origin === 'email');
  const memoExists = (await pb.collection('work_products').getList(1, 1, { filter: pb.filter('matter = {:m} && kind = "diligence_memo"', { m: matterId }) })).items.length > 0;
  const plan = await pb.collection('plans').create({
    matter: matterId, kind: 'incremental', status: 'running', version: 1,
    objective: `Review ${ids.length} new item${ids.length > 1 ? 's' : ''} and update the matter`,
    summary: `New ${hasEmail ? 'correspondence and documents' : 'documents'} arrived. Nyaya Setu is reviewing what changed and updating the register, matrix, calendar${memoExists ? ' and memo' : ''}.`,
  });
  const steps: [string, string, string, any, string[]][] = [
    ['ingest', 'Index the new items', 'source.ingest', {}, []],
    ['classify', 'Classify the new items', 'document.classify', {}, ['ingest']],
    ['review', 'Review what changed against the existing register', 'diligence.review', { source_ids: ids, compare_with_prior: true }, ['classify']],
    ['verify', 'Verify every new citation', 'evidence.verify', {}, ['review']],
    ['deadlines', 'Update deadlines and closing conditions', 'deadlines.track', { source_ids: ids }, ['classify']],
    ['council', 'Second-opinion review of material changes', 'council.review', {}, ['verify']],
    ['changes', 'Report what changed', 'change.report', { source_ids: ids }, ['council', 'deadlines']],
    ['matrix', 'Update the consent matrix', 'consent.matrix', {}, ['council']],
    ['register', 'Update the issue register', 'issue.register', {}, ['council']],
  ];
  if (memoExists) steps.push(['memo', 'Update the diligence memorandum', 'memo.draft', {}, ['changes', 'matrix']]);
  if (hasEmail) {
    steps.push(['reply', 'Draft a reply to counterparty counsel', 'email.draft', { to: 'counterparty_counsel', purpose: 'Respond to the new correspondence: confirm what we can, list what the Seller still needs to deliver, and confirm dates.' }, ['changes']]);
    steps.push(['send', 'Send the reply', 'email.send_external', {}, ['reply']]);
  }
  steps.push(['pack', 'Refresh the partner review pack', 'review_pack.prepare', {}, memoExists ? ['memo'] : ['changes']]);
  let seq = 0;
  for (const [key, title, cap, params, dependsOn] of steps) {
    const d = decide(cap, matter, firm);
    await pb.collection('plan_steps').create({
      plan: plan.id, matter: matterId, key, seq: seq++, title, description: '', capability: cap, params, depends_on: dependsOn,
      risk_class: d.risk_class, policy_decision: d, requires_approval: d.rule === 'approval', status: d.rule === 'blocked' ? 'blocked' : 'queued',
      progress: 0, attempts: 0, idempotency_key: `${matter.firm}:${matterId}:${plan.id}:${key}:v1`,
    });
  }
  await audit({ firm: matter.firm, matter: matterId, type: 'monitor.triggered', summary: `${ids.length} new item(s) arrived, Nyaya Setu started an update run`, resourceType: 'plan', resourceId: plan.id, detail: { sources: ids } });
  await setLisa(matterId, 'running', 'Reviewing new items');
}

// Versions edited in the browser: index the new text so answers use it, but
// the lawyer made the change, so no review run starts.
async function indexEdited() {
  const pb = await db();
  const queued = await pb.collection('sources').getFullList<any>({ filter: 'status = "queued" && origin = "edited"' });
  for (const s of queued) {
    const key = `edit:${s.id}`;
    if (inflight.has(key)) continue;
    inflight.add(key);
    pb.collection('matters').getOne<any>(s.matter, { fields: 'firm' })
      .then((m) => ingestSource(s, m.firm))
      .catch((e) => console.error('[edited]', e?.message || e))
      .finally(() => { inflight.delete(key); touched.add(s.matter); });
  }
}

// ── Nyaya Setu conversation ─────────────────────────────────────────────────────
async function answerPending() {
  const pb = await db();
  const msgs = await pb.collection('messages').getFullList<any>({ filter: 'status = "pending" && role = "user"', sort: 'created' });
  for (const m of msgs) {
    if (inflight.has(m.id)) continue;
    inflight.add(m.id);
    // Everything a chat answer needs (attachments read, graph research) runs in the interactive lane.
    llmScope.run({ lane: 'interactive' }, () => answerMessage(m)).catch((e) => console.error('[chat]', e?.message || e)).finally(() => inflight.delete(m.id));
  }
}

// ── Matter knowledge graph ────────────────────────────────────────────────
// "building" records not in flight were interrupted by a restart: resume them.
async function graphPending() {
  if (capacityPaused()) return;
  const pb = await db();
  const recs = await pb.collection('matter_graphs').getFullList<any>({ filter: 'status = "queued" || status = "building"', fields: 'id,matter,status' }).catch(() => []);
  for (const g of recs) {
    const key = `graph:${g.id}`;
    if (inflight.has(key)) continue;
    inflight.add(key);
    buildGraph(g.id)
      .catch(async (err) => {
        const msg = String(err?.message || err);
        console.error('[graph]', g.matter, msg);
        if (isCapacityError(msg)) {
          capacityPausedUntil = Date.now() + CAPACITY_BACKOFF_MS;
          await pb.collection('matter_graphs').update(g.id, { status: 'queued', note: 'Waiting for model capacity, will resume shortly' }).catch(() => {});
        } else {
          await pb.collection('matter_graphs').update(g.id, { status: 'failed', note: 'Could not build the graph', error: msg.slice(0, 1900) }).catch(() => {});
        }
      })
      .finally(() => inflight.delete(key));
  }
}
