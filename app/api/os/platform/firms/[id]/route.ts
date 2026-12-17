// GET   /api/os/platform/firms/:id → firm, subscription, people, open invitations,
//                                    counts and usage (no matter content)
// PATCH /api/os/platform/firms/:id {profile?, subscription?, features?, notes?}
// Suspending a firm disables its people at once (their open sessions stop
// working, see migration 1790001000); reactivating it re-enables only the
// people the suspension disabled.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { lockPeopleForStatus, requirePlatform } from '@/lib/os/platform';
import { pushSubscriptionChange } from '@/lib/os/billing';
import { billingMode } from '@/lib/os/billing-map';
import { dateOrEmpty, Features, FirmProfile, Subscription } from '@/lib/os/platform-schemas';
import { firmCounts, firmUsage } from '@/lib/os/platform-usage';
import { WORKFLOW_FLAGS } from '@/lib/os/workflow';

async function loadFirm(id: string) {
  const pb = await adminPb();
  try { return await pb.collection('firms').getOne<any>(id); } catch { throw new HttpError(404, 'Firm not found'); }
}

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requirePlatform(req);
  const { id } = await ctx.params;
  const firm = await loadFirm(id);
  const pb = await adminPb();
  const now = new Date().toISOString().replace('T', ' ');
  const [people, invites, counts, usage] = await Promise.all([
    pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: id }), sort: 'name', fields: 'id,name,email,role,title,disabled,last_seen,created' }),
    pb.collection('invites').getFullList<any>({ filter: pb.filter('firm = {:f} && used = false && revoked = false && expires > {:now}', { f: id, now }), sort: '-created', fields: 'id,kind,email,name,role,expires,created' }),
    firmCounts(id),
    firmUsage(id),
  ]);
  const mp = firm.settings?.model_policy || {};
  return Response.json({
    firm: {
      id: firm.id, name: firm.name, slug: firm.slug, region: firm.region, created: firm.created, onboarded_at: firm.onboarded_at,
      profile: firm.settings?.profile || {},
      subscription: { plan: firm.plan, status: firm.status, seats: firm.seats, trial_ends: firm.trial_ends, renews_on: firm.renews_on, price_monthly: firm.price_monthly, currency: firm.currency, ai_budget_usd: firm.ai_budget_usd, billing_email: firm.billing_email },
      features: { voice_agent: mp.voice_agent === true, independent_council: mp.independent_council !== false, decision_checks: mp.decision_checks !== false, knowledge_graph: mp.knowledge_graph !== false, web_browser: mp.web_browser === true, ...Object.fromEntries(WORKFLOW_FLAGS.map((k) => [k, mp[k] === true])) },
      models: { provider: mp.provider || '', processing_region: mp.processing_region || '' },
      notes: firm.platform_notes || '',
    },
    people: people.map((p) => ({ ...p, activity: usage.byUser[p.id] || null })),
    invites, counts, usage: { mtd: usage.mtd, lastMonth: usage.lastMonth, series: usage.series },
  });
});

const Patch = z.object({
  profile: FirmProfile.partial().optional(),
  subscription: Subscription.partial().optional(),
  features: Features.partial().optional(),
  notes: z.string().max(5000).optional(),
});

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requirePlatform(req);
  const { id } = await ctx.params;
  const firm = await loadFirm(id);
  const parsed = Patch.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the form');
  const b = parsed.data;
  // A firm being offboarded (or already removed) stays locked: cancel the offboarding first.
  const wanted = b.subscription?.status;
  if (wanted && wanted !== 'suspended' && wanted !== 'cancelled' && (firm.offboard_after || firm.purged_at)) {
    throw new HttpError(409, firm.purged_at ? 'This firm has been removed' : 'Cancel the offboarding before reactivating the firm');
  }
  const pb = await adminPb();
  const patch: Record<string, unknown> = {};
  const settings = { ...(firm.settings || {}) };
  const changes: string[] = [];

  if (b.profile) {
    const { name, ...rest } = b.profile;
    if (name && name !== firm.name) { patch.name = name; changes.push(`renamed to ${name}`); }
    settings.profile = { ...(settings.profile || {}), ...rest };
  }
  if (b.features) {
    settings.model_policy = { ...(settings.model_policy || {}), ...b.features };
    changes.push(Object.entries(b.features).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v ? 'on' : 'off'}`).join(', '));
  }
  if (b.profile || b.features) patch.settings = settings;
  if (b.notes !== undefined) patch.platform_notes = b.notes;
  if (b.subscription) {
    const s = b.subscription;
    for (const k of ['plan', 'status', 'seats', 'price_monthly', 'currency', 'ai_budget_usd', 'billing_email'] as const) if (s[k] !== undefined) patch[k] = s[k];
    if (s.trial_ends !== undefined) patch.trial_ends = dateOrEmpty(s.trial_ends);
    if (s.renews_on !== undefined) patch.renews_on = dateOrEmpty(s.renews_on);
    if (s.seats !== undefined && s.seats !== firm.seats) changes.push(`seats ${firm.seats || 0} to ${s.seats}`);
    if (s.plan && s.plan !== firm.plan) changes.push(`plan ${s.plan}`);
  }
  // A firm billed through Stripe: plan and price changes go to its subscription
  // first (from the next invoice, no proration mid-period). If Stripe refuses,
  // nothing is saved here either. A firm billed by hand is never pushed to
  // Stripe, even if an old subscription is still running.
  if (b.subscription && firm.stripe_subscription && billingMode(firm) === 'stripe') {
    const note = await pushSubscriptionChange(firm, b.subscription);
    if (note) changes.push(note);
  }
  await pb.collection('firms').update(id, patch);

  // Status changes lock or unlock the firm's people.
  const next = b.subscription?.status;
  if (next) {
    const note = await lockPeopleForStatus(id, firm.status, next);
    if (note) changes.push(note);
    else if (next !== firm.status) changes.push(`status ${next}`);
  }

  if (changes.filter(Boolean).length) {
    await audit({ firm: id, actorType: 'system', actorLabel: 'CouncilGPT (platform)', type: 'firm.updated', summary: `CouncilGPT updated the firm: ${changes.filter(Boolean).join('; ')}`.slice(0, 500), resourceType: 'firm', resourceId: id });
  }
  return Response.json({ ok: true });
});
