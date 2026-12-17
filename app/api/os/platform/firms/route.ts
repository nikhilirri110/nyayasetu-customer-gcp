// POST /api/os/platform/firms: one-time onboarding of a law firm by the platform
// owner. Creates the firm (profile, subscription, AI settings) and a one-time
// invitation link for each person, within the firm's seats. Each link is
// emailed to its person and also returned once, so the platform owner can pass
// on any that could not be emailed.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { serverCountry } from '@/lib/os/country';
import { assertEmailFree, modelProcessing, requirePlatform, slugify } from '@/lib/os/platform';
import { dateOrEmpty, Features, FirmProfile, Subscription } from '@/lib/os/platform-schemas';
import { emailAccountLink, issueAccountLink, linkOrigin, ROLES } from '../../people/_lib';

const Person = z.object({
  name: z.string().trim().min(1).max(300),
  email: z.string().trim().toLowerCase().email().max(300),
  role: z.enum(ROLES),
});

const Body = z.object({
  firm: FirmProfile,
  subscription: Subscription,
  features: Features.default({ voice_agent: true, independent_council: true, decision_checks: true, knowledge_graph: true, web_browser: false, email_triage: false, calendar: false, daily_brief: false, hearing_capture: false, closure_workflow: false, knowledge_cards: false }),
  people: z.array(Person).min(1).max(100),
  notes: z.string().max(5000).default(''),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requirePlatform(req);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the form');
  const b = parsed.data;
  if (!b.people.some((p) => p.role === 'admin')) throw new HttpError(400, 'Add at least one firm admin');
  if (b.people.length > b.subscription.seats) throw new HttpError(400, `${b.people.length} people but only ${b.subscription.seats} seats`);
  const emails = b.people.map((p) => p.email);
  if (new Set(emails).size !== emails.length) throw new HttpError(400, 'The same email is listed twice');

  const pb = await adminPb();
  for (const e of emails) await assertEmailFree(e);
  let slug = slugify(b.firm.name);
  const clash = await pb.collection('firms').getList(1, 1, { filter: pb.filter('slug = {:s}', { s: slug }), fields: 'id' });
  if (clash.totalItems) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;

  const country = serverCountry();
  const proc = modelProcessing();
  const firm = await pb.collection('firms').create({
    name: b.firm.name, slug, region: country.code,
    settings: {
      residency: { region: country.code, single_region: false },
      model_policy: {
        provider: proc.label, processing_region: proc.region,
        voice_agent: b.features.voice_agent, independent_council: b.features.independent_council, decision_checks: b.features.decision_checks, knowledge_graph: b.features.knowledge_graph, web_browser: b.features.web_browser,
        email_triage: b.features.email_triage, calendar: b.features.calendar, daily_brief: b.features.daily_brief, hearing_capture: b.features.hearing_capture, closure_workflow: b.features.closure_workflow, knowledge_cards: b.features.knowledge_cards,
        zero_data_retention: false, fail_closed: true, training_on_customer_data: false,
      },
      profile: { offices: b.firm.offices, practices: b.firm.practices, jurisdictions: b.firm.jurisdictions, website: b.firm.website, contact_name: b.firm.contact_name, contact_phone: b.firm.contact_phone },
    },
    intake: {},
    status: b.subscription.status, plan: b.subscription.plan, seats: b.subscription.seats,
    trial_ends: dateOrEmpty(b.subscription.trial_ends), renews_on: dateOrEmpty(b.subscription.renews_on),
    price_monthly: b.subscription.price_monthly, currency: b.subscription.currency, ai_budget_usd: b.subscription.ai_budget_usd,
    billing_email: b.subscription.billing_email, platform_notes: b.notes, onboarded_at: new Date().toISOString(),
  });

  const actor = { actorType: 'system' as const, actorLabel: 'CouncilGPT (platform)' };
  await audit({ firm: firm.id, ...actor, type: 'firm.created', summary: `CouncilGPT set up ${b.firm.name}: ${b.subscription.plan}, ${b.subscription.seats} seats`, resourceType: 'firm', resourceId: firm.id });
  const links = [];
  for (const p of b.people) {
    const { code, expires } = await issueAccountLink({ firm: firm.id, kind: 'invite', email: p.email, name: p.name, role: p.role, by: user, hours: 24 * 7 });
    await audit({ firm: firm.id, ...actor, type: 'people.invited', summary: `CouncilGPT invited ${p.name} <${p.email}> as ${p.role}`, resourceType: 'firm', resourceId: firm.id });
    const link = `${linkOrigin(req)}/invite/${code}`;
    const mail = await emailAccountLink({ kind: 'invite', email: p.email, name: p.name, role: p.role, firmName: b.firm.name, link, expires, sentBy: 'CouncilGPT' });
    links.push({ ...p, link, expires, emailed: mail.sent });
  }
  return Response.json({ id: firm.id, links });
});
