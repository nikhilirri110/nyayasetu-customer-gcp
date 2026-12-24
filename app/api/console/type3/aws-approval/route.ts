import { randomBytes } from 'node:crypto';
import { createTransport } from 'nodemailer';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { activeInvite, connectionFor, Invitation, launchUrl, tokenHash } from '@/lib/os/aws-approval';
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
    return Response.json({ target, networks, report: await verifyAws(target) });
  }

  const parsed = Invitation.safeParse(body);
  if (!parsed.success) throw new HttpError(400, 'Check firm, AWS account, region, machine, disk and authorization email.');
  const data = parsed.data;
  const env = process.env;
  const port = Number(env.SMTP_PORT || 587);
  if (!env.SMTP_HOST?.trim() || !env.SMTP_SENDER_ADDRESS?.trim() ||
      !!env.SMTP_USERNAME !== !!env.SMTP_PASSWORD || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new HttpError(503, 'Check console SMTP host, port, sender and username/password pair before sending AWS invitations.');
  if (!/^https:\/\/[a-zA-Z0-9.-]+$/.test(env.APP_URL || '') ||
      !/^\d{15,25}$/.test(env.TYPE3_AWS_GOOGLE_SUBJECT || '') || !env.TYPE3_AWS_AI_POOL)
    throw new HttpError(503, 'Configure console email, HTTPS URL, worker Google subject and managed AI pool first.');
  const approval = randomBytes(12).toString('hex');
  const token = randomBytes(32).toString('hex');
  if (env.TYPE3_AWS_TEMPLATE_URL) {
    try { launchUrl(data, approval, env.TYPE3_AWS_GOOGLE_SUBJECT!, env.TYPE3_AWS_TEMPLATE_URL); }
    catch { throw new HttpError(503, 'Configure a valid regional S3 template URL or clear it to use template upload.'); }
  }
  const expires = new Date(Date.now() + 86400000).toISOString();
  const record = await records.create({ approval, details: data, token_hash: tokenHash(token), expires });
  const link = env.APP_URL + '/api/aws/authorize?token=' + token;
  const transport = createTransport({
    host: env.SMTP_HOST, port, secure: port === 465 || (port !== 587 && env.SMTP_TLS === 'true'), requireTLS: true,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    auth: env.SMTP_USERNAME ? { user: env.SMTP_USERNAME, pass: env.SMTP_PASSWORD } : undefined,
  });
  try {
    await transport.sendMail({
      from: env.SMTP_SENDER_ADDRESS, to: [{ name: '', address: data.email }],
      subject: 'Review an AWS deployment request from NyayaSetu',
      text: [
        'Please review the proposed deployment for ' + data.name + '.',
        'AWS account ' + data.accountId + ' in ' + data.region + ', ' + data.machineType + ', ' + data.disk + ' GB.',
        'Your AWS account pays for resources. NyayaSetu manages Google AI.',
        'Review the permissions and approve in AWS within 24 hours:',
        link, 'Opening this link does not grant access. Ignore unexpected requests.',
      ].join('\n\n'),
    });
  } catch {
    await records.delete(record.id);
    throw new HttpError(502, 'Could not deliver the invitation. Check console SMTP settings.');
  }
  return Response.json({ approval, expires });
});
