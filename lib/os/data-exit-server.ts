// (server-only) Shared pieces of the data exit routes (/api/os/data/*, the
// platform's offboarding route): queueing an export, the download tickets and
// what a browser may see of an export record.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { adminPb, HttpError } from './server';
import type { DataExportRecord, MatterRecord, UserRecord } from './types';
import { terms } from '@/lib/os/country';

const ENGINE_URL = process.env.ENGINE_URL || 'http://127.0.0.1:8787';
const TICKET_MS = 5 * 60_000;

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/** Constant-time check of a presented token against a stored sha256 hex. */
export function tokenMatches(presented: string, storedHash: string): boolean {
  if (!presented || !/^[0-9a-f]{64}$/.test(storedHash || '')) return false;
  const a = Buffer.from(hashToken(presented), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function loadMatter(id: string): Promise<MatterRecord> {
  if (!/^[a-z0-9]{1,30}$/.test(id)) throw new HttpError(404, `${terms().Matter} not found`);
  const pb = await adminPb();
  return pb.collection('matters').getOne<MatterRecord>(id).catch(() => { throw new HttpError(404, `${terms().Matter} not found`); });
}

export function kickEngine() {
  void fetch(`${ENGINE_URL}/kick`, { method: 'POST' }).catch(() => {});
}

/** Queue an export (one live export per person and scope: a second click returns the same one). */
export async function queueExport(p: { firm: string; scope: 'matter' | 'firm'; matter?: string; purpose: 'export' | 'offboarding'; by: Pick<UserRecord, 'id'> }): Promise<DataExportRecord> {
  const pb = await adminPb();
  const live = await pb.collection('data_exports').getList<DataExportRecord>(1, 1, {
    filter: pb.filter('requested_by = {:u} && firm = {:f} && scope = {:s} && matter = {:m} && purpose = {:p} && (status = "queued" || status = "running")', { u: p.by.id, f: p.firm, s: p.scope, m: p.matter || '', p: p.purpose }),
  });
  if (live.items[0]) return live.items[0];
  const rec = await pb.collection('data_exports').create<DataExportRecord>({
    firm: p.firm, matter: p.matter || '', scope: p.scope, purpose: p.purpose, requested_by: p.by.id, status: 'queued', progress: 0, attempts: 0, downloads: 0,
  });
  kickEngine();
  return rec;
}

/** What a browser sees of an export: never the file name on storage or any token. */
export function exportView(r: any) {
  return {
    id: r.id, scope: r.scope, purpose: r.purpose, matter: r.matter || '', status: r.status, progress: r.progress || 0, note: r.note || '',
    filename: r.filename || '', size: r.size || 0, counts: r.counts || null, withheld: Array.isArray(r.withheld) ? r.withheld.length : 0,
    expires: r.expires || '', error: r.error || '', downloads: r.downloads || 0, created: r.created,
  };
}

export const expired = (r: { expires?: string }, now = Date.now()) => {
  const t = Date.parse(String(r.expires || '').replace(' ', 'T'));
  return !t || t <= now;
};

/** A one-time download ticket for the signed-in requester, good for five minutes. */
export async function issueTicket(exportId: string): Promise<string> {
  const pb = await adminPb();
  const ticket = randomBytes(32).toString('base64url');
  await pb.collection('data_exports').update(exportId, { ticket_hash: hashToken(ticket), ticket_expires: new Date(Date.now() + TICKET_MS).toISOString() });
  return ticket;
}
