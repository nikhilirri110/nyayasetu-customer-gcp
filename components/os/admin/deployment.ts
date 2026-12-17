'use client';
// What this deployment really runs, and where (GET /api/os/deployment).
import * as React from 'react';
import { osApi } from '@/lib/os/pb';

export type Region = 'US' | 'IN' | 'GLOBAL' | 'LOCAL';
export interface Deployment {
  country: 'US' | 'IN';
  claude: { provider: string; region: Region; where: string; retention: string; models: { id: string; roles: string[] }[] };
  reviewer: { model: string; running: boolean; region: Region };
  decisions: { model: string; running: boolean; region: Region };
  voice: { model: string; where: string; region: Region };
  transcription: { model: string; where: string; region: Region };
}

export function useDeployment() {
  const [d, setD] = React.useState<Deployment | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let live = true;
    osApi<Deployment>('/deployment').then((x) => { if (live) setD(x); }).catch((e) => { if (live) setError(e?.message || 'Could not read the deployment'); });
    return () => { live = false; };
  }, []);
  return { deployment: d, error };
}

/** Does this region keep data in the site's country? Local processing always does. */
export const inCountry = (r: Region, c: 'US' | 'IN') => r === 'LOCAL' || r === c;

export const REGION_NAME: Record<Region, string> = { US: 'United States', IN: 'India', GLOBAL: 'Global routing', LOCAL: 'On this server' };
