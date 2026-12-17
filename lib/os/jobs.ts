// (server-only) Queue background work for Nyaya Setu (lisa_jobs): the engine's
// workflow scheduler claims it within seconds (a kick makes it immediate) and
// the page follows the job record live.
import { adminPb, HttpError } from '@/lib/os/server';
import type { LisaJobRecord, UserRecord } from '@/lib/os/types';

const ENGINE_URL = process.env.ENGINE_URL || 'http://127.0.0.1:8787';

export async function queueJob(user: Pick<UserRecord, 'id' | 'firm'>, kind: LisaJobRecord['kind'], opts: { matter?: string; ref?: string; input?: Record<string, unknown> } = {}): Promise<LisaJobRecord> {
  const pb = await adminPb();
  // One live job per thing: a second click while Nyaya Setu is working returns the same job.
  if (opts.ref) {
    const live = await pb.collection('lisa_jobs').getList<LisaJobRecord>(1, 1, { filter: pb.filter('kind = {:k} && ref = {:r} && (status = "queued" || status = "running")', { k: kind, r: opts.ref }) });
    if (live.items[0]) return live.items[0];
  }
  const recent = await pb.collection('lisa_jobs').getList(1, 1, { filter: pb.filter('user = {:u} && (status = "queued" || status = "running")', { u: user.id }), fields: 'id' });
  if (recent.totalItems >= 10) throw new HttpError(429, 'Nyaya Setu is already working on 10 things for you. Try again in a minute.');
  const job = await pb.collection('lisa_jobs').create<LisaJobRecord>({ firm: user.firm, user: user.id, matter: opts.matter || '', kind, ref: opts.ref || '', input: opts.input || {}, status: 'queued', attempts: 0 });
  void fetch(`${ENGINE_URL}/kick`, { method: 'POST' }).catch(() => {});
  return job;
}
