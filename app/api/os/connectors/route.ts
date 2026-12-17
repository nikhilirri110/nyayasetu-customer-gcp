// GET  /api/os/connectors: the lawyer's own mailbox and calendar connections,
//      which vendors this site can connect, and which features the firm allows.
// POST /api/os/connectors { vendor, features[], backfill_days? } -> { url }
//      The vendor's consent page, opened in a popup; it returns to
//      /api/connectors/{vendor}/callback.
import { z } from 'zod';
import { adminPb, handle, HttpError, requireUser } from '@/lib/os/server';
import { authorizeUrl, scopesFor, siteBase, vendorConfigured, type Feature } from '@/lib/os/connectors/oauth';
import { allowedFeatures, publicConnector } from '@/lib/os/connectors/store';
import type { ConnectorRecord, FirmRecord } from '@/lib/os/types';
import { workflowOn } from '@/lib/os/workflow';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const pb = await adminPb();
  const [firm, rows] = await Promise.all([
    pb.collection('firms').getOne<FirmRecord>(user.firm).catch(() => null),
    pb.collection('connectors').getFullList<ConnectorRecord>({ filter: pb.filter('user = {:u}', { u: user.id }), sort: 'created' }),
  ]);
  return Response.json({
    connectors: rows.map(publicConnector),
    vendors: { google: vendorConfigured('google'), microsoft: vendorConfigured('microsoft') },
    firm: { mail: workflowOn(firm, 'email_triage'), calendar: workflowOn(firm, 'calendar'), drive: workflowOn(firm, 'email_triage') || workflowOn(firm, 'calendar') },
    scopes: {
      google: { mail: scopesFor('google', ['mail']).slice(2), calendar: scopesFor('google', ['calendar']).slice(2), calendar_write: scopesFor('google', ['calendar_write']).slice(2), drive: scopesFor('google', ['drive']).slice(2) },
      microsoft: { mail: scopesFor('microsoft', ['mail']).slice(5), calendar: scopesFor('microsoft', ['calendar']).slice(5), calendar_write: scopesFor('microsoft', ['calendar_write']).slice(5) },
    },
  });
});

const Body = z.object({
  vendor: z.enum(['google', 'microsoft']),
  features: z.array(z.enum(['mail', 'calendar', 'calendar_write', 'drive'])).min(1).max(4),
  backfill_days: z.number().int().min(0).max(14).default(0),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  if (!vendorConfigured(b.vendor)) throw new HttpError(404, `${b.vendor === 'google' ? 'Google' : 'Microsoft'} connections are not set up on this site.`);
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<FirmRecord>(user.firm).catch(() => null);
  // Drive is Google only for now (Microsoft OneDrive later).
  const features = allowedFeatures(firm, Array.from(new Set(b.features)).filter((f) => f !== 'drive' || b.vendor === 'google') as Feature[]);
  if (!features.length) throw new HttpError(403, 'Your firm has not turned on email or calendar connections. An admin can turn them on in Admin, Model governance.');
  const url = authorizeUrl({ uid: user.id, firm: user.firm, vendor: b.vendor, features, base: siteBase(req), backfill: features.includes('mail') ? b.backfill_days : 0 }, user.email);
  return Response.json({ url, features });
});
