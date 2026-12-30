import { z } from 'zod';
import { createHmac } from 'node:crypto';
import { TYPE3_PROJECT_ID } from './type3-deployment';
import { HttpError } from './server';
export const CustomerTarget = z.object({
  projectId: z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/),
  serviceAccountEmail: z.string().max(254),
  runtimeServiceAccountEmail: z.string().max(254).optional(),
  firmSlug: z.string().optional(),
  region: z.string().regex(/^[a-z]{2,}(?:-[a-z]+)+[0-9]$/),
  zone: z.string().max(32),
}).strict().refine(t => t.projectId !== TYPE3_PROJECT_ID && t.serviceAccountEmail === `ns-deployer@${t.projectId}.iam.gserviceaccount.com` && t.zone.startsWith(t.region + '-') && /^[a-z]$/.test(t.zone.slice(t.region.length + 1)) &&
  (t.runtimeServiceAccountEmail
    ? /^[a-z][a-z0-9-]{4,29}@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(t.runtimeServiceAccountEmail) &&
      t.runtimeServiceAccountEmail.endsWith(`@${t.projectId}.iam.gserviceaccount.com`) &&
      t.runtimeServiceAccountEmail !== t.serviceAccountEmail && !!t.firmSlug &&
      /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(t.firmSlug) && !t.firmSlug.includes('--')
    : !t.firmSlug), 'Invalid customer project, deployment account, runtime account or placement');
export async function verifyCustomer(target: z.infer<typeof CustomerTarget>) {
  const key = process.env.TYPE3_WORKER_KEY || '';
  const url = process.env.TYPE3_WORKER_URL;
  if (!url || key.length < 32) throw new HttpError(503, 'Customer deployment worker is not configured');
  const body = JSON.stringify(target), timestamp = String(Date.now());
  const signature = createHmac('sha256', key).update(`${timestamp}.POST./verify.${body}`).digest('hex');
  try {
    const response = await fetch(new URL('/verify', url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-type3-timestamp': timestamp, 'x-type3-signature': signature }, body, signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error('worker rejected verification');
    const report = await response.json();
    if (target.runtimeServiceAccountEmail && report.mode !== 'customer_managed') throw new Error('worker does not support customer-managed identity');
    return report;
  } catch { throw new HttpError(502, 'Customer GCP verification worker unavailable'); }
}
