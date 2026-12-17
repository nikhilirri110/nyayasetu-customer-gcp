'use client';
// URL-driven cockpit navigation: ?tab=… and ?issue=… (deep-linkable, back-button friendly).
import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { TABS, TAB_ALIASES, type Tab } from '@/lib/os/matter-tabs';

export { TABS, type Tab };

export function useCockpitNav() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const raw = params.get('tab') as Tab | null;
  const alias = raw ? TAB_ALIASES[raw] : undefined;
  const tab: Tab = alias ? alias.tab : raw && (TABS as readonly string[]).includes(raw) ? raw : 'overview';
  /** A section inside the tab to bring into view (?section=closing, or the alias's own). */
  const section = alias?.section || params.get('section');
  const issue = params.get('issue');
  const doc = params.get('doc');

  const go = React.useCallback((patch: Record<string, string | null>, push = true) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k); else next.set(k, v);
    }
    if (next.get('tab') === 'overview') next.delete('tab');
    const qs = next.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    if (push) router.push(url, { scroll: false }); else router.replace(url, { scroll: false });
  }, [params, pathname, router]);

  return {
    tab, issue, doc, params, section,
    setTab: (t: Tab, extra: Record<string, string | null> = {}) => go({ tab: t, ...extra }),
    openIssue: (id: string | null) => go({ issue: id }, !!id),
    openDoc: (id: string | null) => go({ doc: id }, !!id),
    go,
  };
}
