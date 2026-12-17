// Closing a matter (LAWYER-WORKFLOW-PLAN.md Phase 4): a checklist instead of a
// status switch. The automatic checks read the record; the manual ones are the
// lawyer's word. Pure apart from loading the counts.
import type { ClosureState } from '@/lib/os/types';

export interface ClosureCheck { key: string; label: string; auto: boolean; ok: boolean; detail?: string }

export const MANUAL_CHECKS: { key: string; label: string }[] = [
  { key: 'client_documents', label: 'Original client documents returned or their return arranged' },
  { key: 'billing', label: 'Billing reconciled and final invoice issued' },
  { key: 'closing_letter', label: 'Closing letter sent to the client' },
  { key: 'undertakings', label: 'No undertakings or court commitments left open' },
];

export interface ClosureCounts { openDeadlines: number; openTasks: number; pendingApprovals: number; pendingProposals: number; runningPlans: number }

export function closureChecks(counts: ClosureCounts, state: ClosureState | null | undefined): ClosureCheck[] {
  const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
  const ticked = state?.checks || {};
  return [
    { key: 'deadlines', label: 'No open hearings or deadlines', auto: true, ok: counts.openDeadlines === 0, detail: counts.openDeadlines ? `${n(counts.openDeadlines, 'date is', 'dates are')} still open: mark each met, missed or waived` : undefined },
    { key: 'tasks', label: 'No open tasks', auto: true, ok: counts.openTasks === 0, detail: counts.openTasks ? `${n(counts.openTasks, 'task is', 'tasks are')} open` : undefined },
    { key: 'approvals', label: 'Nothing waiting for approval', auto: true, ok: counts.pendingApprovals + counts.pendingProposals === 0, detail: counts.pendingApprovals + counts.pendingProposals ? `${counts.pendingApprovals + counts.pendingProposals} waiting in Approvals` : undefined },
    { key: 'lisa', label: 'Nyaya Setu has no work running', auto: true, ok: counts.runningPlans === 0, detail: counts.runningPlans ? 'A plan is still running or waiting' : undefined },
    ...MANUAL_CHECKS.map((c) => ({ ...c, auto: false, ok: !!ticked[c.key] })),
  ];
}

/** Every automatic check passes, or the partner waived them; every manual check is ticked. */
export function readyToClose(checks: ClosureCheck[], waiveAuto = false): boolean {
  return checks.every((c) => c.ok || (c.auto && waiveAuto));
}
