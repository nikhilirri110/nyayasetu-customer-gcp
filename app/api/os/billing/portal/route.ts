// POST /api/os/billing/portal → { url } a one-time Stripe customer portal link
// for the caller's firm (firm admins only): invoices, payment method, billing details.
import { audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { portalUrl } from '@/lib/os/billing';
import { linkOrigin } from '../../people/_lib';

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (user.role !== 'admin') throw new HttpError(403, 'Firm admins only');
  const url = await portalUrl(user.firm, `${linkOrigin(req)}/admin#billing`);
  await audit({ firm: user.firm, actor: user, type: 'billing.portal_opened', summary: `${user.name} opened the billing portal` });
  return Response.json({ url });
});
