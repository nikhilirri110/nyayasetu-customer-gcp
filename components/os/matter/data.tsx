'use client';
// Matter cockpit data: one live subscription per matter-scoped collection,
// shared by every tab through context so switching tabs is instant and the
// whole cockpit moves together while Nyaya Setu works.
import * as React from 'react';
import { pb } from '@/lib/os/pb';
import { useLiveList, useLiveRecord, useDirectory } from '@/lib/os/hooks';
import type {
  MatterRecord, PlanRecord, PlanStepRecord, IssueRecord, EvidenceRecord, SourceRecord,
  WorkProductRecord, ApprovalRecord, DeadlineRecord, ClientRecord, UserRecord,
} from '@/lib/os/types';

export interface MatterData {
  id: string;
  matter: MatterRecord | null;
  matterLoading: boolean;
  matterError: string | null;
  client: ClientRecord | null;
  plans: PlanRecord[];
  plan: PlanRecord | null;              // the current plan (latest not cancelled/superseded)
  steps: PlanStepRecord[];              // steps of all plans, seq order
  planSteps: PlanStepRecord[];          // steps of the current plan
  issues: IssueRecord[];
  issueRef: Map<string, string>;        // stable register reference, e.g. "R-07"
  evidence: EvidenceRecord[];
  evidenceByIssue: Map<string, EvidenceRecord[]>;
  sources: SourceRecord[];
  sourceById: Map<string, SourceRecord>;
  workProducts: WorkProductRecord[];
  approvals: ApprovalRecord[];
  deadlines: DeadlineRecord[];
  loading: boolean;
  userById: (id?: string) => UserRecord | undefined;
  users: UserRecord[];
}

const Ctx = React.createContext<MatterData | null>(null);

export function useMatter(): MatterData {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useMatter outside MatterDataProvider');
  return v;
}

const AUTH_ORDER: Record<string, number> = { client_document: 0, firm_precedent: 1, primary_authority: 2, persuasive_authority: 3, secondary_source: 4, model_inference: 5 };

export function MatterDataProvider({ id, children }: { id: string; children: React.ReactNode }) {
  const { record: matter, loading: matterLoading, error: matterError } = useLiveRecord<MatterRecord>('matters', id);
  const enabled = !!matter;
  const f = React.useMemo(() => pb().filter('matter = {:m}', { m: id }), [id]);
  const plansQ = useLiveList<PlanRecord>('plans', { filter: f, sort: '-created', enabled });
  const stepsQ = useLiveList<PlanStepRecord>('plan_steps', { filter: f, sort: 'seq', enabled });
  const issuesQ = useLiveList<IssueRecord>('issues', { filter: f, sort: '-created', enabled });
  const evQ = useLiveList<EvidenceRecord>('evidence', { filter: f, sort: 'created', enabled });
  const srcQ = useLiveList<SourceRecord>('sources', { filter: f, sort: 'folder,title', enabled });
  const wpQ = useLiveList<WorkProductRecord>('work_products', { filter: f, sort: '-created', enabled });
  const apQ = useLiveList<ApprovalRecord>('approvals', { filter: f, sort: '-created', enabled });
  const dlQ = useLiveList<DeadlineRecord>('deadlines', { filter: f, sort: 'due', enabled });
  const { record: client } = useLiveRecord<ClientRecord>('clients', matter?.client);
  const { users, byId } = useDirectory();

  const value = React.useMemo<MatterData>(() => {
    const plans = plansQ.items;
    const plan = plans.find((p) => p.status !== 'cancelled') || null;
    const planSteps = plan ? stepsQ.items.filter((s) => s.plan === plan.id) : [];
    const evidenceByIssue = new Map<string, EvidenceRecord[]>();
    for (const e of evQ.items) {
      if (!e.issue) continue;
      const arr = evidenceByIssue.get(e.issue) || [];
      arr.push(e);
      evidenceByIssue.set(e.issue, arr);
    }
    for (const arr of evidenceByIssue.values()) arr.sort((a, b) => (AUTH_ORDER[a.authority_type] ?? 9) - (AUTH_ORDER[b.authority_type] ?? 9));
    const issueRef = new Map<string, string>();
    [...issuesQ.items].sort((a, b) => (a.created < b.created ? -1 : a.created > b.created ? 1 : a.id < b.id ? -1 : 1))
      .forEach((i, n) => issueRef.set(i.id, `R-${String(n + 1).padStart(2, '0')}`));
    return {
      issueRef,
      id, matter, matterLoading, matterError, client,
      plans, plan, steps: stepsQ.items, planSteps,
      issues: issuesQ.items.filter((i) => i.status !== 'superseded'),
      evidence: evQ.items, evidenceByIssue,
      sources: srcQ.items, sourceById: new Map(srcQ.items.map((s) => [s.id, s])),
      workProducts: wpQ.items, approvals: apQ.items, deadlines: dlQ.items,
      loading: matterLoading || (enabled && (plansQ.loading || issuesQ.loading)),
      userById: byId, users,
    };
  }, [id, matter, matterLoading, matterError, client, plansQ.items, plansQ.loading, stepsQ.items, issuesQ.items, issuesQ.loading, evQ.items, srcQ.items, wpQ.items, apQ.items, dlQ.items, enabled, byId, users]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The first matter-document evidence for an issue (the clause behind it). */
export function primaryEvidence(list?: EvidenceRecord[]): EvidenceRecord | undefined {
  return list?.find((e) => e.authority_type === 'client_document') || list?.[0];
}

export const isOpen = (i: IssueRecord) => i.status === 'open' || i.status === 'needs_judgment';
