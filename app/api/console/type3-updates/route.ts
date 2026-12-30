import { z } from 'zod';
import { handle, HttpError } from '@/lib/os/server';
import { requireConsoleAdmin } from '../_auth';
import { createType3UpdateRollout, eligibleType3UpdateFirms, recentType3UpdateRollouts, validReleaseSha } from '@/lib/os/type3-updates';

export const runtime = 'nodejs';

export const GET = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const [rollouts, eligible] = await Promise.all([recentType3UpdateRollouts(), eligibleType3UpdateFirms()]);
  return Response.json({ rollouts, eligible }, { headers: { 'Cache-Control': 'no-store' } });
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireConsoleAdmin(req);
  const body = z.object({
    release: z.string().trim().toLowerCase().refine(validReleaseSha),
    summary: z.string().trim().min(20).max(1000),
    provider: z.enum(['gcp', 'aws', 'all']).default('gcp'),
  }).strict()
    .safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, 'Enter the full 40-character release commit SHA.');
  try {
    const rollout = await createType3UpdateRollout(body.data.release, body.data.summary, user.email, body.data.provider);
    return Response.json(rollout, { status: 202, headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    const code = String(error?.message || '');
    const messages: Record<string, [number, string]> = {
      invalid_release: [400, 'Enter a full, lowercase 40-character commit SHA.'],
      invalid_release_notes: [400, 'Add a release summary between 20 and 1,000 characters.'],
      update_email_not_configured: [503, 'The secure console email URL is not configured.'],
      firm_version_missing: [409, 'Verify and record the installed release for each selected firm before requesting approval.'],
      no_eligible_firms: [409, 'There are no active Type 3 firms to update.'],
      firm_contact_or_url_missing: [409, 'Every selected active Type 3 firm needs an admin email, live URL and VM identity before starting this rollout.'],
      rollout_already_active: [409, 'Finish the current approval rollout before starting another.'],
      all_notifications_failed: [502, 'The release was recorded, but no approval emails could be delivered. Check SMTP and retry after resolving the issue.'],
    };
    const [status, message] = messages[code] || [502, 'Could not start the update approval rollout.'];
    throw new HttpError(status, message);
  }
});
