'use client';
// Site features read on the server at request time (one build serves every
// site): today, whether this site has Nyaya Setu's browser. useBrowserOn() adds the
// firm's own switch (Admin, Model governance), off unless turned on.
import * as React from 'react';
import { useLiveRecord, useUser } from '@/lib/os/hooks';
import type { FirmRecord } from '@/lib/os/types';
import { WORKFLOW_FLAGS, workflowOn, type WorkflowFlag } from '@/lib/os/workflow';

export interface Features { browser: boolean }

const Ctx = React.createContext<Features>({ browser: false });

export function FeaturesProvider({ value, children }: { value: Features; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useFeatures = () => React.useContext(Ctx);

/** Nyaya Setu's browser is on this site and the lawyer's firm has turned it on. */
export function useBrowserOn(): boolean {
  const { browser } = useFeatures();
  const me = useUser();
  const { record: firm } = useLiveRecord<FirmRecord>('firms', browser ? me?.firm : null);
  return browser && (firm?.settings as any)?.model_policy?.web_browser === true;
}

/** The lawyer workflow switches of the lawyer's firm (lib/os/workflow.ts), off unless an admin turned them on. */
export function useWorkflow(): Record<WorkflowFlag, boolean> & { loading: boolean } {
  const me = useUser();
  const { record: firm, loading } = useLiveRecord<FirmRecord>('firms', me?.firm);
  return React.useMemo(() => {
    const out = { loading } as Record<WorkflowFlag, boolean> & { loading: boolean };
    for (const k of WORKFLOW_FLAGS) out[k] = workflowOn(firm, k);
    return out;
  }, [firm, loading]);
}
