// POST /api/ns/firm (console only): set up this instance's one firm and invite
// its first admin. Calling it again returns the firm already set up.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { modelProcessing, slugify } from '@/lib/os/platform';
import { budgetUsd, LicenseSchema } from '@/lib/os/license';
import { emailAccountLink, issueAccountLink, linkOrigin } from '../../os/people/_lib';
import { CONSOLE_ACTOR, CONSOLE_USER, firmSettingsFor, requireConsoleKey } from '../_lib';

const Body = z.object({
  name: z.string().trim().min(2).max(200),
  admin: z.object({ name: z.string().trim().min(1).max(300), email: z.string().trim().toLowerCase().email().max(300) }),
  license: LicenseSchema,
});

export const POST = handle(async (req: Request) => {
  requireConsoleKey(req);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the request');
  const b = parsed.data;
  const pb = await adminPb();
  const existing = await pb.collection('firms').getList<any>(1, 1, { sort: 'created' });
  if (existing.items[0]) return Response.json({ firm: existing.items[0].id, created: false, links: [] });

  const firm = await pb.collection('firms').create({
    name: b.name, slug: slugify(b.name), region: 'IN',
    settings: firmSettingsFor(b.license, modelProcessing()), intake: {},
    status: 'active', plan: 'Pilot', seats: b.license.seats, currency: 'INR', price_monthly: 0,
    ai_budget_usd: budgetUsd(b.license), billing_email: '', platform_notes: 'Nyaya Setu private instance', onboarded_at: new Date().toISOString(),
  });
  await audit({ firm: firm.id, ...CONSOLE_ACTOR, type: 'firm.created', summary: `Nyaya Setu set up ${b.name}: ${b.license.seats} seats`, resourceType: 'firm', resourceId: firm.id });
  const { code, expires } = await issueAccountLink({ firm: firm.id, kind: 'invite', email: b.admin.email, name: b.admin.name, role: 'admin', by: CONSOLE_USER, hours: 24 * 7 });
  const link = `${linkOrigin(req)}/invite/${code}`;
  const mail = await emailAccountLink({ kind: 'invite', email: b.admin.email, name: b.admin.name, role: 'admin', firmName: b.name, link, expires, sentBy: 'CouncilGPT' });
  await audit({ firm: firm.id, ...CONSOLE_ACTOR, type: 'people.invited', summary: `Nyaya Setu invited ${b.admin.name} <${b.admin.email}> as admin`, resourceType: 'firm', resourceId: firm.id });
  return Response.json({ firm: firm.id, created: true, links: [{ email: b.admin.email, link, expires, emailed: mail.sent }] });
});
