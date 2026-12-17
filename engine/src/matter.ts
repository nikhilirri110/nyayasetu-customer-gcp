// Matter context helpers shared by capabilities.
import { db } from './pb.js';
import type { Segment } from './extract.js';
import { loadMemory, type MatterMemory } from './memory.js';
import { loadAdvocateNotes, type AdvocateNote } from './notes.js';

export interface Matter {
  id: string; firm: string; name: string; number: string; objective: string; region: string;
  target_date: string; team: string[]; responsible_partner: string; deal: any; playbook: string;
  execution_policy: any; client_ai_policy: any; client: string; practice: string; jurisdictions: string[];
  lisa_state: string; health: any; status?: string;
  /** Firm standards and matter memory, attached by loadMatter(). */
  memory?: MatterMemory;
  /** The advocate's own notes (round 2), attached by loadMatter() and rendered by dealBrief(). */
  notes?: AdvocateNote[];
}
export interface Source {
  id: string; matter: string; title: string; filename: string; folder: string; file: string; kind: string;
  doc_type: string; counterparty: string; parties: string[]; summary: string; status: string; version: string;
  version_no: number; supersedes: string; content_hash: string; origin: string; trust: string; meta: any; chars: number;
  injection_flags: any; created: string; received_at: string;
}
export interface Issue {
  id: string; matter: string; source: string; key: string; topic: string; title: string; description: string;
  severity: 'high' | 'medium' | 'low'; status: string; consent_required: string; counterparty: string; section: string;
  playbook_position: string; deviation: string; recommendation: string; action_required: string; readings: any;
  council: any; change: string; change_note: string; verified: boolean; resolution: string; created: string;
}

export async function loadMatter(id: string): Promise<Matter> {
  const pb = await db();
  const m = await pb.collection('matters').getOne<Matter>(id);
  [m.memory, m.notes] = await Promise.all([loadMemory(m.firm, m.id), loadAdvocateNotes(m.id)]);
  return m;
}

/**
 * Which of these matters are archived or deleted (soft delete, 30 days to restore). The runner starts no new work on them
 * (plans wait, new documents stay queued) until a partner restores the matter.
 */
export async function archivedMatters(ids: string[]): Promise<Set<string>> {
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) return new Set();
  const pb = await db();
  const out = new Set<string>();
  for (let i = 0; i < want.length; i += 50) {
    const chunk = want.slice(i, i + 50);
    const rows = await pb.collection('matters').getFullList<any>({ filter: `(status = "archived" || status = "deleted") && (${chunk.map((id) => pb.filter('id = {:i}', { i: id })).join(' || ')})`, fields: 'id' });
    for (const r of rows) out.add(r.id);
  }
  return out;
}

export async function loadFirm(id: string): Promise<any> {
  const pb = await db();
  return pb.collection('firms').getOne(id);
}

export async function loadSources(matterId: string, extraFilter = ''): Promise<Source[]> {
  const pb = await db();
  return pb.collection('sources').getFullList<Source>({
    filter: pb.filter('matter = {:m}' + (extraFilter ? ` && (${extraFilter})` : ''), { m: matterId }),
    sort: 'folder,title',
  });
}

const textCache = new Map<string, { text: string; segments: Segment[] }>();
export async function loadText(sourceId: string): Promise<{ text: string; segments: Segment[] }> {
  const hit = textCache.get(sourceId);
  if (hit) return hit;
  const pb = await db();
  const rec = await pb.collection('source_texts').getFirstListItem<any>(pb.filter('source = {:s}', { s: sourceId }));
  const val = { text: rec.text as string, segments: (rec.segments || []) as Segment[] };
  if (textCache.size > 200) textCache.clear();
  textCache.set(sourceId, val);
  return val;
}
export function forgetText(sourceId: string) { textCache.delete(sourceId); }

export async function loadIssues(matterId: string, extra = ''): Promise<Issue[]> {
  const pb = await db();
  return pb.collection('issues').getFullList<Issue>({
    filter: pb.filter('matter = {:m}' + (extra ? ` && (${extra})` : ''), { m: matterId }),
    sort: 'severity,created',
  });
}

export async function loadPlaybook(matter: Matter): Promise<any | null> {
  if (!matter.playbook) return null;
  const pb = await db();
  try { return await pb.collection('playbooks').getOne(matter.playbook); } catch { return null; }
}

export async function setStepProgress(stepId: string, progress: number, note: string) {
  const pb = await db();
  await pb.collection('plan_steps').update(stepId, { progress: Math.max(0, Math.min(100, Math.round(progress))), progress_note: note.slice(0, 480), heartbeat_at: new Date().toISOString() });
}

export async function setLisa(matterId: string, state: string, note: string) {
  const pb = await db();
  await pb.collection('matters').update(matterId, { lisa_state: state, lisa_note: note.slice(0, 480), last_activity: new Date().toISOString() });
}

const SEV_ORDER = { high: 0, medium: 1, low: 2 } as const;
export function bySeverity<T extends { severity: string }>(a: T, b: T) {
  return (SEV_ORDER as any)[a.severity] - (SEV_ORDER as any)[b.severity];
}

/** Recompute the matter's health snapshot (drives Today + Cockpit headers). */
export async function recomputeHealth(matterId: string) {
  const pb = await db();
  const [issues, approvals, sources, deadlines, plans] = await Promise.all([
    pb.collection('issues').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matterId }), fields: 'severity,status' }),
    pb.collection('approvals').getFullList<any>({ filter: pb.filter('matter = {:m} && status = "pending"', { m: matterId }), fields: 'id' }),
    pb.collection('sources').getFullList<any>({ filter: pb.filter('matter = {:m} && kind != "playbook" && kind != "correspondence"', { m: matterId }), fields: 'status' }),
    pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m} && status = "open"', { m: matterId }), sort: 'due', fields: 'title,due' }),
    pb.collection('plans').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matterId }), fields: 'cost_usd,created,updated,status' }),
  ]);
  const live = issues.filter((i) => !['dismissed', 'superseded'].includes(i.status));
  const reviewed = sources.filter((s) => s.status === 'reviewed').length;
  const now = Date.now();
  const next = deadlines.find((d) => d.due && Date.parse(d.due) >= now - 86400000) || deadlines[0] || null;
  const health = {
    high_issues: live.filter((i) => i.severity === 'high' && ['open', 'needs_judgment'].includes(i.status)).length,
    open_issues: live.filter((i) => ['open', 'needs_judgment'].includes(i.status)).length,
    judgments: live.filter((i) => i.status === 'needs_judgment').length,
    approvals_pending: approvals.length,
    sources_total: sources.length,
    sources_reviewed: reviewed,
    scope_processed_pct: sources.length ? Math.round((reviewed / sources.length) * 100) : 0,
    next_deadline: next ? { title: next.title, due: next.due } : null,
    cost_usd: Math.round(plans.reduce((a, p) => a + (p.cost_usd || 0), 0) * 100) / 100,
    lisa_minutes: 0,
  };
  await pb.collection('matters').update(matterId, { health });
  return health;
}
