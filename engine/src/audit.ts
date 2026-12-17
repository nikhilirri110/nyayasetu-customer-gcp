// Append-only, hash-chained audit trail (plan §8.5). Same chain format as
// lib/os/server.ts in the app so one verifier covers both writers.
import { createHash } from 'node:crypto';
import { db } from './pb.js';
import { COUNTRY } from './country.js';

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Canonical JSON (recursively sorted keys) — storage may reorder JSON keys. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonicalJson(o[k])).join(',') + '}';
}

export function chainHash(prev: string, b: { type: string; summary: string; actor_label: string; matter: string; resource_id: string; detail: unknown }) {
  return sha256([prev, b.type, b.summary, b.actor_label, b.matter, b.resource_id, canonicalJson(b.detail ?? null)].join('␟'));
}

let chain: Promise<unknown> = Promise.resolve();

export interface AuditInput {
  firm: string;
  matter?: string;
  type: string;
  summary: string;
  actorType?: 'lisa' | 'system' | 'integration' | 'user';
  actorLabel?: string;
  actor?: string;
  detail?: Record<string, unknown>;
  resourceType?: string;
  resourceId?: string;
  policy?: Record<string, unknown>;
  model?: string;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
  requestHash?: string;
  resultHash?: string;
  region?: string;
}

/** Serialized within the engine so our own events chain cleanly. */
export function audit(e: AuditInput): Promise<unknown> {
  const run = chain.then(async () => {
    const pb = await db();
    let prev = '';
    try {
      const last = await pb.collection('events').getList(1, 1, { filter: pb.filter('firm = {:f}', { f: e.firm }), sort: '-created,-id', fields: 'hash' });
      prev = (last.items[0] as any)?.hash || '';
    } catch { /* first */ }
    const body = {
      firm: e.firm,
      matter: e.matter || '',
      actor_type: e.actorType || 'lisa',
      actor: e.actor || '',
      actor_label: e.actorLabel || (e.actorType === 'system' ? 'System' : 'Nyaya Setu'),
      type: e.type,
      summary: e.summary,
      detail: { ...(e.detail || {}), at: new Date().toISOString() },
      resource_type: e.resourceType || '',
      resource_id: e.resourceId || '',
      policy: e.policy || null,
      model: e.model || '',
      cost_usd: e.costUsd || 0,
      tokens_in: e.tokensIn || 0,
      tokens_out: e.tokensOut || 0,
      request_hash: e.requestHash || '',
      result_hash: e.resultHash || '',
      region: e.region || COUNTRY.code,
    };
    return pb.collection('events').create({ ...body, prev_hash: prev, hash: chainHash(prev, body) });
  });
  chain = run.catch((err) => console.error('[audit]', err?.message || err));
  return run;
}
