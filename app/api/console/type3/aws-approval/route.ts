import { randomBytes } from 'node:crypto';
import { sendEmail } from '@/lib/os/mailer';
import { escapeHtml } from '@/lib/os/account-email';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { activeInvite, awsAuthorizationSettings, approvalMode, connectionFor, Invitation, tokenHash } from '@/lib/os/aws-approval';
import { verifyAws } from '@/lib/os/type3-aws';
import { requireConsoleAdmin } from '../../_auth';

export const POST = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const body = await req.json().catch(() => null);
  const records = (await adminPb()).collection('ns_aws_approvals');
  if (body?.check === true) {
    if (!/^[a-f0-9]{24}$/.test(body.approval)) throw new HttpError(400, 'Invalid request');
    const record = await records.getFirstListItem('approval = "' + body.approval + '"');
    if (!record.connected && !activeInvite(record.expires)) throw new HttpError(410, 'Invitation expired. Send a new invitation.');
    const connection = connectionFor(Invitation.parse(record.details), record.approval);
    const result = await verifyAws(connection, true);
    if (!result.networks?.length) throw new HttpError(409, 'Connected, but no public subnet supports this machine type.');
    const networks = result.networks;
    if (!record.connected) await records.update(record.id, { connected: true });
    const target = { ...connection, vpcId: networks[0].vpcId, subnetId: networks[0].subnetId };
    return Response.json({ target, networks, report: await verifyAws(target, false, approvalMode(record.ai_mode)) });
  }

  const parsed = Invitation.safeParse(body);
  if (!parsed.success) throw new HttpError(400, 'Check firm, AWS account, region, machine, disk and authorization method. An email is required only for email authorization.');
  const data = parsed.data;
  const env = process.env;
  const { issues, subject, mode } = await awsAuthorizationSettings(env);
  if (issues.length) throw new HttpError(503, 'Configure AWS authorization settings: ' + issues.join(', '));
  const approval = randomBytes(12).toString('hex');
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 86400000).toISOString();
  const record = await records.create({ approval, details: data, ai_mode: mode, google_subject: subject, token_hash: tokenHash(token), expires });
  const link = env.APP_URL + '/api/aws/authorize?token=' + token;
  // Manual requests return a private review/download link to the authenticated
  // administrator. They do not contact SMTP or claim customer approval. The
  // same hashed token, expiry, template, role and worker check apply.
  if ('manual' in data) return Response.json({ manual: true, approval, expires, reviewUrl: link },
    { headers: { 'cache-control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  const lines = [
    'Please review the proposed deployment for ' + data.name + '.',
    'AWS account ' + data.accountId + ' in ' + data.region + ', ' + data.machineType + ', ' + data.disk + ' GiB.',
    mode === 'managed' ? 'Your AWS account pays for resources. NyayaSetu manages Google AI.' : mode === 'managed_google' ? 'Your AWS account pays for resources. Your application settings are retained; NyayaSetu provides Google authentication for Voice.' : 'Your AWS account pays for resources. The application uses your approved environment and model settings.',
    'Review the permissions and approve in AWS within 24 hours:',
  ];
  const note = 'Opening this link does not grant access or start deployment. Ignore unexpected requests.';
  // Use the same PocketBase mail path as the working GCP onboarding guide,
  // including its SMTP settings and bounce/complaint suppression policy.
  const result = await sendEmail({
    to: { address: data.email },
    subject: 'Review an AWS deployment request from NyayaSetu',
    text: [...lines, link, note].join('\n\n'),
    html: lines.map(line => '<p>' + escapeHtml(line) + '</p>').join('') +
      '<p><a href="' + escapeHtml(link) + '">Review AWS authorization request</a></p><p>' + escapeHtml(note) + '</p>',
  });
  if (!result.sent) {
    await records.delete(record.id);
    if (result.reason === 'not_configured') throw new HttpError(503, 'Console email is not configured. Check PocketBase SMTP settings.');
    if (result.reason === 'suppressed') throw new HttpError(409, 'This email address is suppressed after a bounce or complaint. Check the recipient address.');
    throw new HttpError(502, 'Could not deliver the invitation. Check console SMTP settings and retry.');
  }
  return Response.json({ sent: true, approval, expires }, { headers: { 'cache-control': 'no-store' } });
});
