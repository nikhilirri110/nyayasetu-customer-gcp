'use client';
// Shell-wide live data: the matters the lawyer can see and the pending approval
// queue. Read once here so the sidebar, the Nyaya Setu command palette and pages share
// a single realtime subscription instead of each opening their own.
// Archived matters are loaded (so archiving and restoring arrive live) but kept
// out of `matters`; `archivedIds` lets pages drop their approvals, deadlines
// and work from cross-matter views.
import * as React from 'react';
import { useLiveList } from '@/lib/os/hooks';
import { isArchived } from '@/lib/os/matter-archive';
import type { ApprovalRecord, MatterRecord } from '@/lib/os/types';

interface ShellData {
  matters: MatterRecord[];
  mattersLoading: boolean;
  archivedIds: Set<string>;
  pending: ApprovalRecord[];
  pendingLoading: boolean;
  matterById: (id?: string) => MatterRecord | undefined;
}

const Ctx = React.createContext<ShellData>({
  matters: [], mattersLoading: true, archivedIds: new Set(), pending: [], pendingLoading: true, matterById: () => undefined,
});

export function ShellDataProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const m = useLiveList<MatterRecord>('matters', { filter: 'status != "closed"', sort: '-last_activity', expand: 'client', enabled });
  const a = useLiveList<ApprovalRecord>('approvals', { filter: 'status = "pending"', sort: '-created', enabled });
  const live = React.useMemo(() => m.items.filter((x) => !isArchived(x)), [m.items]);
  const archivedIds = React.useMemo(() => new Set(m.items.filter(isArchived).map((x) => x.id)), [m.items]);
  const pending = React.useMemo(() => a.items.filter((x) => !archivedIds.has(x.matter)), [a.items, archivedIds]);
  const matterById = React.useCallback((id?: string) => m.items.find((x) => x.id === id), [m.items]);
  const value = React.useMemo<ShellData>(() => ({
    matters: live, mattersLoading: m.loading, archivedIds, pending, pendingLoading: a.loading, matterById,
  }), [live, m.loading, archivedIds, pending, a.loading, matterById]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useShellData = () => React.useContext(Ctx);

/** Nyaya Setu-state → status dot tone. */
export function lisaTone(state?: MatterRecord['lisa_state']): { tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted'; pulse: boolean; label: string } {
  switch (state) {
    case 'running': return { tone: 'run', pulse: true, label: 'Nyaya Setu is working' };
    case 'planning': return { tone: 'run', pulse: true, label: 'Nyaya Setu is planning' };
    case 'waiting': return { tone: 'judgment', pulse: false, label: 'Waiting on a lawyer' };
    case 'blocked': return { tone: 'blocked', pulse: false, label: 'Blocked by policy' };
    default: return { tone: 'muted', pulse: false, label: 'Idle' };
  }
}

export const DEMO_USERS = [
  { email: 'j.smith@ashfordkeane.com', name: 'Jordan Smith', initials: 'JS', label: 'Partner', note: 'Corporate / M&A · approves external actions' },
  { email: 'a.rao@ashfordkeane.com', name: 'Anika Rao', initials: 'AR', label: 'Senior Associate', note: 'Runs the diligence day-to-day' },
  { email: 'm.chen@ashfordkeane.com', name: 'Maya Chen', initials: 'MC', label: 'Innovation / Admin', note: 'Firm policy, models, audit' },
  { email: 'd.cho@ashfordkeane.com', name: 'Daniel Cho', initials: 'DC', label: 'Associate · walled off', note: 'Ethical wall: screened from the live matters' },
] as const;
export const DEMO_PASSWORD = 'councilgpt-demo';
