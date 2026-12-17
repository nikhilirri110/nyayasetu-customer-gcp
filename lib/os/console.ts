// (server-only) Nyaya Setu console: the super admin's view of every private
// firm instance. Talks to the provisioner (signed jobs, private network) to
// change containers, and to each instance's /api/ns/* with its own key over
// that firm's edge network. Subdomain rules match deploy/nyayasetu/lib.sh.
import { createHmac } from 'node:crypto';
import { adminPb, HttpError } from './server';
import { nsRole } from './ns-role';

export const SUB_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const RESERVED = new Set('www console admin api app pb voice traefik mail smtp status nyayasetu static assets cdn auth login platform help support ns'.split(' '));

/** '' when the subdomain can be used, else why not (same rules as `ns`). */
export function checkSub(s: string, taken: string[]): string {
  if (!SUB_RE.test(s)) return 'Use 3 to 32 lowercase letters, digits or single dashes, starting with a letter';
  if (s.includes('--')) return 'No double dashes';
  if (RESERVED.has(s)) return `${s} is reserved`;
  if (taken.includes(s)) return `${s} is already in use`;
  return '';
}

export function suggestSub(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 24) || 'firm';
}

export function requireConsole() {
  if (nsRole() !== 'console') throw new HttpError(404, 'Not found');
}

/** HMAC-SHA256 over "<ts>.<body>", hex: deploy/nyayasetu/provisioner/sign.mjs. */
export const signJob = (key: string, ts: string, body: string) => createHmac('sha256', key).update(`${ts}.${body}`).digest('hex');

const PROV = () => (process.env.NS_PROVISIONER_URL || 'http://provisioner:8799').replace(/\/+$/, '');

async function provisionerFetch(path: string, method: 'GET' | 'POST', body = ''): Promise<any> {
  const key = process.env.NS_PROVISIONER_KEY || '';
  const ts = String(Date.now());
  const res = await fetch(`${PROV()}${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'x-ns-ts': ts, 'x-ns-sig': signJob(key, ts, method === 'GET' ? path : body) },
    body: method === 'POST' ? body : undefined, signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, `Provisioner: ${data?.error || res.status}`);
  return data;
}

export interface Job { id: string; cmd: string; args: string[]; status: 'queued' | 'running' | 'done' | 'failed'; output: string; log: string; code?: number }

export const startJob = (cmd: string, args: string[] = []) => provisionerFetch('/jobs', 'POST', JSON.stringify({ cmd, args })) as Promise<{ id: string }>;
export const jobStatus = (id: string) => provisionerFetch(`/jobs/${id}`, 'GET') as Promise<Job>;

/** Start a job and wait for it (polling), up to `timeoutMs`. */
export async function runJob(cmd: string, args: string[] = [], timeoutMs = 20 * 60_000): Promise<Job> {
  const { id } = await startJob(cmd, args);
  const until = Date.now() + timeoutMs;
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    const j = await jobStatus(id);
    if (j.status === 'done' || j.status === 'failed') return j;
    if (Date.now() > until) return { ...j, status: 'failed', log: `${j.log}\nTimed out waiting for the job` };
  }
}

/** Last JSON line a job printed (ns prints one object per command). */
export function jobJson<T = any>(j: Job): T | null {
  const line = j.output.trim().split('\n').reverse().find((l) => l.startsWith('{'));
  try { return line ? JSON.parse(line) : null; } catch { return null; }
}

/** Call a firm instance's console API (/api/ns/*) with its key. */
export async function instanceApi<T = any>(sub: string, key: string, path: string, init: { method?: string; json?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const res = await fetch(`http://ns-${sub}-app:3000/api/ns${path}`, {
    method: init.method || (init.json !== undefined ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${key}`, ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
    signal: AbortSignal.timeout(init.timeoutMs || 60_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status === 404 ? 502 : res.status, data?.error || `${sub} answered ${res.status}`);
  return data as T;
}

export async function nsEvent(firm: string, kind: string, summary: string, detail: unknown = {}, by = '') {
  const pb = await adminPb();
  await pb.collection('ns_events').create({ firm, kind, summary: summary.slice(0, 1000), detail, by }).catch(() => {});
}

export const domainFor = (sub: string) => `${sub}.${process.env.NS_DOMAIN_ROOT || 'nyayasetu.councilgpt.com'}`;

export interface ServerStatus { free_disk_gb?: number; free_mem_mb?: number; versions?: string[]; firms?: { sub: string; version?: string; previous?: string; state?: string; last_backup?: string }[] }

/** Subdomains in use: the console's records and any firm on the server's disk. */
export function takenSubs(records: { sub: string }[], server: ServerStatus | null): string[] {
  return Array.from(new Set([...records.map((r) => r.sub), ...(server?.firms || []).map((f) => f.sub)]));
}

/** The console's records with what the server says now (version, rollback target, last backup, state). */
export function withServer<T extends { sub: string; version?: string; previous_version?: string; last_backup?: string }>(firms: T[], server: ServerStatus | null): (T & { state?: string })[] {
  const by = new Map((server?.firms || []).map((f) => [f.sub, f]));
  return firms.map((f) => {
    const s = by.get(f.sub);
    if (!s) return f;
    return { ...f, version: s.version || f.version, previous_version: s.previous ?? f.previous_version, last_backup: s.last_backup || f.last_backup, state: s.state };
  });
}
