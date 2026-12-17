'use client';
// URL state for the library: ?tab=playbooks|clauses|templates|memory|search &pb= &clause= &doc= &q=
import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export type LibTab = 'playbooks' | 'clauses' | 'templates' | 'memory' | 'search';
export const TABS: { id: LibTab; label: string; short?: string }[] = [
  { id: 'playbooks', label: 'Playbooks' },
  { id: 'clauses', label: 'Clauses' },
  { id: 'templates', label: 'Templates & precedents', short: 'Templates' },
  { id: 'memory', label: 'Firm memory', short: 'Memory' },
  { id: 'search', label: 'Search' },
];

export function useLibParams() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = (TABS.find((t) => t.id === sp.get('tab'))?.id || 'playbooks') as LibTab;
  const set = React.useCallback((patch: Record<string, string | null>, opts: { push?: boolean } = {}) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    const qs = next.toString();
    const url = `/library${qs ? `?${qs}` : ''}`;
    if (opts.push) router.push(url, { scroll: false }); else router.replace(url, { scroll: false });
  }, [sp, router]);
  return { tab, pb: sp.get('pb'), clause: sp.get('clause'), doc: sp.get('doc'), q: sp.get('q') || '', set };
}
