import { ec2Label } from '@/lib/os/ec2';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { requireConsole } from '@/lib/os/console';
import { adminPb } from '@/lib/os/server';
import { activeInvite, approvalMode, awsGoogleSubject, Invitation, launchUrl, tokenHash } from '@/lib/os/aws-approval';

const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" };
const escape = (v: string) => v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

export async function GET(request: Request) {
  const invalid = () => new Response('This request is invalid or expired. Ask your administrator for a new invitation.', { status: 410, headers });
  const params = new URL(request.url).searchParams;
  const token = params.get('token') || '';
  if (!/^[a-f0-9]{64}$/.test(token)) return invalid();
  try {
    requireConsole();
    const record = await (await adminPb()).collection('ns_aws_approvals').getFirstListItem('token_hash = "' + tokenHash(token) + '"');
    if (!activeInvite(record.expires) || record.connected) return invalid();
    const data = Invitation.parse(record.details);
    const subject = record.google_subject || await awsGoogleSubject();
    const template = process.env.TYPE3_AWS_TEMPLATE_URL;
    if (!/^\d{15,25}$/.test(subject) || !/^[a-f0-9]{24}$/.test(record.approval)) return invalid();
    if (params.has('download')) {
      let text = await readFile(join(process.cwd(), 'public', 'nyayasetu-aws-direct.yaml'), 'utf8');
      text = text.replaceAll('\r\n', '\n');
      for (const [key,value] of Object.entries({ FirmId: record.approval.slice(0,15), GoogleSubject: subject, ApprovalId: record.approval,
        CustomerAccount: data.accountId, DeploymentRegion: data.region }))
        text = text.replace('  ' + key + ':\n', '  ' + key + ':\n    Default: "' + value + '"\n');
      return new Response(text, { headers: { ...headers, 'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="nyayasetu-aws-direct.yaml"' } });
    }
    const url = template ? launchUrl(data, record.approval, subject, template) :
      'https://' + data.region + '.console.aws.amazon.com/cloudformation/home?region=' + data.region + '#/stacks/create';
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Review AWS access | NyayaSetu</title><style>body{background:#f2f6fa;color:#17273b;font:17px/1.55 system-ui;margin:6vh auto;max-width:640px;padding:20px}main{background:white;padding:6%;border-radius:18px}h1{font-size:1.6em}a{color:#135e77}.action{display:inline-block;background:#125e72;color:white;padding:12px 20px;border-radius:8px;text-decoration:none}</style>
<main><strong>NyayaSetu / AWS access</strong><h1>Review access for ${escape(data.name)}</h1>
<p>Account <b>${data.accountId}</b> in <b>${data.region}</b><br>EC2 instance: ${ec2Label(data.machineType)} · ${data.disk} GiB gp3 EBS.</p>
<p>Your AWS administrator can approve a deployment role and a permissions boundary. The role trusts Google worker ${subject}. It permits regional EC2 operations, including creating and terminating instances, and scoped IAM and Secrets Manager operations. Review the full template before granting access.</p>
<p>Your account pays AWS charges. ${approvalMode(record.ai_mode) === 'managed' ? 'Google AI is managed by NyayaSetu.' : approvalMode(record.ai_mode) === 'managed_google' ? 'Your approved environment selects the application AI provider; NyayaSetu supplies Google authentication for Voice.' : 'Your approved application environment determines the AI provider and charges.'} Approval persists until you revoke it in IAM. Revocation does not stop existing instances or charges.</p>
<p><a href="?token=${token}&amp;download=1">Download permissions template</a></p>
<p>${template ? 'Review the prefilled stack' : 'Choose Create stack, upload the downloaded template and use stack name NyayaSetu-' + record.approval}, acknowledge named IAM resources and create the stack. Wait for CREATE_COMPLETE. No credentials need to be sent back.</p>
<a class="action" href="${escape(url)}">Continue to AWS</a></main></html>`, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  } catch { return invalid(); }
}
