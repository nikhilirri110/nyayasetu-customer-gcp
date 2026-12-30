import { EC2_TYPES } from './ec2';
import { z } from 'zod';
import { createHmac } from 'node:crypto';
import type { AwsAiMode } from './aws-approval';
import { HttpError } from './server';

const connection = z.object({
  accountId: z.string().regex(/^\d{12}$/),
  roleArn: z.string().regex(/^arn:aws:iam::\d{12}:role\/[A-Za-z0-9+=,.@_/-]{1,512}$/),
  externalId: z.string().regex(/^[A-Za-z0-9+=,.@:/_-]{16,1224}$/),
  region: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/),
  machineType: z.enum(EC2_TYPES),
}).strict();
const sameAccount = (t: z.infer<typeof connection>) => t.roleArn.split(':')[4] === t.accountId;
export const AwsConnection = connection.refine(sameAccount, 'Role must belong to the customer account');
export const AwsTarget = connection.extend({
  vpcId: z.string().regex(/^vpc-[a-f0-9]{8,17}$/),
  subnetId: z.string().regex(/^subnet-[a-f0-9]{8,17}$/),
}).refine(sameAccount, 'Role must belong to the customer account');

export async function verifyAws(target: z.infer<typeof AwsTarget> | z.infer<typeof AwsConnection>, discover = false, aiMode?: AwsAiMode) {
  const key = process.env.TYPE3_WORKER_KEY || '';
  const url = process.env.TYPE3_WORKER_URL;
  if (!url || key.length < 32) throw new HttpError(503, 'Customer deployment worker is not configured');
  const body = JSON.stringify({ cloud: 'aws', target, ...(discover ? { discover } : {}), ...(aiMode ? { aiMode } : {}) });
  const timestamp = String(Date.now());
  const signature = createHmac('sha256', key).update(`${timestamp}.POST./verify.${body}`).digest('hex');
  try {
    const response = await fetch(new URL('/verify', url), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-type3-timestamp': timestamp, 'x-type3-signature': signature },
      body, signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) throw new Error('verification_failed');
    return await response.json();
  } catch { throw new HttpError(502, 'Customer AWS verification worker unavailable'); }
}
