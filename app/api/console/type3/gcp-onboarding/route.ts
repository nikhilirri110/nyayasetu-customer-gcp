import { handle, HttpError } from '@/lib/os/server';
import { sendEmail } from '@/lib/os/mailer';
import { buildGcpOnboardingDocument, GcpOnboardingRequest, renderGcpOnboardingEmail, setupConfiguration } from '@/lib/os/gcp-onboarding';
import { requireConsoleAdmin } from '../../_auth';

export const runtime = 'nodejs';

export const POST = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const parsed = GcpOnboardingRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Check the firm, customer GCP project, runtime account, region, zone, machine, disk and email.');
  const data = parsed.data;
  let config;
  try { config = setupConfiguration(); }
  catch { throw new HttpError(503, 'GCP setup guide configuration is invalid. Contact the console operator.'); }
  const doc = await buildGcpOnboardingDocument(data, config);
  if (data.action === 'download') {
    return Response.json({ filename: doc.filename, content: doc.bytes.toString('base64') }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  const result = await sendEmail({
    ...renderGcpOnboardingEmail(data),
    attachment: { filename: doc.filename, bytes: Array.from(doc.bytes) },
  });
  if (!result.sent) {
    if (result.reason === 'not_configured') throw new HttpError(503, 'Console email is not configured. Download the guide to send it manually.');
    if (result.reason === 'suppressed') throw new HttpError(409, 'This email address is suppressed after a bounce or complaint. Check the address or download the guide.');
    throw new HttpError(502, 'Could not send the setup guide. Retry or download it to send manually.');
  }
  return Response.json({ sent: true });
});
