import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { handle, HttpError } from '@/lib/os/server';
import { TYPE3_PROJECT_ID } from '@/lib/os/type3-deployment';
import { requireConsoleAdmin } from '../../_auth';

const Upload = z.object({
  cloud: z.enum(['gcp', 'aws']),
  id: z.string().max(30),
  data: z.string().max(87384).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
}).strict().refine(v => v.cloud === 'aws' ? /^\d{12}$/.test(v.id)
  : /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v.id) && v.id !== TYPE3_PROJECT_ID);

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
  const body = JSON.stringify(parsed.data), timestamp = String(Date.now());
  const signature = createHmac('sha256', key).update(`${timestamp}.POST./customer-env.${body}`).digest('hex');
  let response;
  try {
    response = await fetch(new URL('/customer-env', url), {
      method: 'POST', body, headers: { 'content-type': 'application/json', 'x-type3-timestamp': timestamp, 'x-type3-signature': signature },
      signal: AbortSignal.timeout(60000),
    });
  } catch { throw new HttpError(502, 'Environment upload unavailable'); }
  if (response.status === 409) throw new HttpError(409, 'Customer configuration already exists and was not changed. Remove the selected file and verify access to use it. Contact the operator to rotate the stored configuration if needed.');
  if (!response.ok) throw new HttpError(400, 'Upload failed. Check the file and worker Secret Manager permissions.');
  return Response.json({ ok: true });
});
