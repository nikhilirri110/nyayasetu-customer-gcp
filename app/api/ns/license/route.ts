// PUT /api/ns/license (console only): seats, expiry, monthly AI budget and
// features for this instance's firm. Voice follows the license's switch.
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { budgetUsd, LicenseSchema } from '@/lib/os/license';
import { forgetHold } from '@/lib/os/license-server';
import { CONSOLE_ACTOR, requireConsoleKey } from '../_lib';

export const PUT = handle(async (req: Request) => {
  requireConsoleKey(req);
  const parsed = LicenseSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Check the license');
  const l = parsed.data;
  const pb = await adminPb();
  const firm = (await pb.collection('firms').getList<any>(1, 1, { sort: 'created' })).items[0];
  if (!firm) throw new HttpError(409, 'Set up the firm first');
  const settings = { ...(firm.settings || {}), license: l, model_policy: { ...(firm.settings?.model_policy || {}), voice_agent: l.features.voice } };
  await pb.collection('firms').update(firm.id, { settings, seats: l.seats, ai_budget_usd: budgetUsd(l) });
  forgetHold(firm.id);
  await audit({ firm: firm.id, ...CONSOLE_ACTOR, type: 'firm.license', summary: `License: ${l.seats} seats, until ${l.expires_on || 'no end date'}, ₹${l.budget_inr.toLocaleString('en-IN')} a month`, resourceType: 'firm', resourceId: firm.id });
  return Response.json({ ok: true, ai_budget_usd: budgetUsd(l) });
});
