import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { Invitation, connectionFor, approvalMode, type AwsAiMode } from '@/lib/os/aws-approval';
import { CustomerTarget } from '@/lib/os/type3-customer';
import { TYPE3_PROJECT_ID } from '@/lib/os/type3-deployment';
import { requireConsoleAdmin } from '../../_auth';

const Upload = z.object({
  cloud: z.enum(['gcp', 'aws']),
  id: z.string().max(30),
  customer: CustomerTarget.optional(),
  replaceVersion: z.string().regex(/^[0-9]{1,20}$/).optional(),
  approval: z.string().regex(/^[a-f0-9]{24}$/).optional(),
  data: z.string().max(87384).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
}).strict().refine(v => v.cloud === 'aws' ? !v.customer && !v.replaceVersion && /^\d{12}$/.test(v.id)
  : !v.approval && !!v.customer?.runtimeServiceAccountEmail && v.customer.projectId === v.id && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v.id) && v.id !== TYPE3_PROJECT_ID);

export const POST = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  if (Number(req.headers.get('content-length') || 0) > 90000) throw new HttpError(413, 'File is too large');
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, 'Missing file');
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 90000) { await reader.cancel(); throw new HttpError(413, 'File is too large'); }
    chunks.push(value);
  }
  let parsed;
  try { parsed = Upload.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
  catch { throw new HttpError(400, 'Invalid upload'); }
  if (!parsed.success || !parsed.data.data) throw new HttpError(400, 'Invalid customer or environment file');
  const key = process.env.TYPE3_WORKER_KEY || '', url = process.env.TYPE3_WORKER_URL;
  if (!url || key.length < 32) throw new HttpError(503, 'Deployment worker is not configured');
  const firmSlug = parsed.data.customer?.firmSlug;
  if (firmSlug) {
    const pb = await adminPb();
    const registered = await pb.collection('ns_firms').getList(1, 1, { filter: 'sub = "' + firmSlug + '"' });
    if (registered.totalItems) throw new HttpError(409, 'This firm already exists. Use the approved secret rotation procedure.');
  }
  let target;
  let aiMode: AwsAiMode | undefined;
  let approvalRecord: { id: string } | undefined;
  if (parsed.data.approval) {
    const pb = await adminPb();
    const record = await pb.collection('ns_aws_approvals').getFirstListItem('approval = "' + parsed.data.approval + '"');
    const details = Invitation.parse(record.details);
    if (typeof record.env_uploaded !== 'boolean') throw new HttpError(503, 'Update the console database to enable direct AWS environment uploads.');
    if (record.connected !== true || record.approval !== parsed.data.approval || details.accountId !== parsed.data.id)
      throw new HttpError(409, 'AWS authorization must be verified for this customer before upload.');
    // An authorization is bound to a single firm. Never use onboarding to
    // rotate credentials for a firm which has already been registered.
    const firms = await pb.collection('ns_firms').getList(1, 1, { filter: 'id = "' + record.approval.slice(0, 15) + '"' });
    if (firms.totalItems > 0) throw new HttpError(409, 'This firm is already registered. Use the approved secret rotation procedure.');
    // Derive the account, region and role from server-side approval, not client input.
    target = connectionFor(details, record.approval);
    aiMode = approvalMode(record.ai_mode);
    approvalRecord = record;
  }
  const body = JSON.stringify({ ...parsed.data, ...(target ? { target, aiMode } : {}) }), timestamp = String(Date.now());
  // A separate worker endpoint prevents older workers silently storing direct uploads in GCP.
  const workerPath = firmSlug ? '/customer-env/gcp-firm' : target ? '/customer-env/aws-direct' : '/customer-env';
  const signature = createHmac('sha256', key).update(`${timestamp}.POST.${workerPath}.${body}`).digest('hex');
  let response;
  try {
    response = await fetch(new URL(workerPath, url), {
      method: 'POST', body, headers: { 'content-type': 'application/json', 'x-type3-timestamp': timestamp, 'x-type3-signature': signature },
      signal: AbortSignal.timeout(60000),
    });
  } catch { throw new HttpError(502, 'Environment upload unavailable'); }
  if (firmSlug && response.status === 409) throw new HttpError(409, 'The firm configuration changed. Review it before retrying.');
  if (firmSlug && response.status === 404) throw new HttpError(503, 'Upgrade the Terraform worker before uploading a GCP environment.');
  if (response.status === 409) throw new HttpError(409, 'Customer configuration already exists and was not changed. Remove the selected file and verify access to use it. Contact the operator to rotate the stored configuration if needed.');
  if (!response.ok) throw new HttpError(400, 'Upload failed. Check the file and worker Secret Manager permissions.');
  const result = await response.json().catch(() => null);
  if (firmSlug && /^[0-9]{1,20}$/.test(result?.confirmVersion || '')) {
    return Response.json({ confirmVersion: result.confirmVersion }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (result?.ok !== true) throw new HttpError(502, 'The worker did not confirm the upload.');
  if (approvalRecord) {
    const saved = await (await adminPb()).collection('ns_aws_approvals').update(approvalRecord.id, { env_uploaded: true });
    if (saved.env_uploaded !== true) throw new HttpError(502, 'The AWS secret was created but its upload status could not be confirmed. Contact the operator before deploying.');
  }
  return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
});
