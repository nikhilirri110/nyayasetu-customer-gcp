'use client';
// Browser: the lawyer's own browser for web work outside a matter, and every
// browser task they or their matter teams have going. Each matter has its own
// browser on its Browser tab, with its own saved session.
import * as React from 'react';
import Link from 'next/link';
import { Globe } from 'lucide-react';
import { useLiveList } from '@/lib/os/hooks';
import { useShellData } from '@/components/os/shell/shell-data';
import { useBrowserOn, useFeatures } from '@/components/os/features';
import { BrowserWorkspace, LIVE, STATUS, type BrowserTask } from '@/components/os/browser/workspace';
import { EmptyState, PageHeader } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

export default function BrowserPage() {
  return <React.Suspense fallback={null}><BrowserHome /></React.Suspense>;
}

function BrowserHome() {
  const { browser } = useFeatures();
  const on = useBrowserOn();
  const { matterById } = useShellData();
  const { items } = useLiveList<BrowserTask>('browser_tasks', { filter: 'matter != "" && (status = "queued" || status = "running" || status = "waiting")', sort: '-created', limit: 20, enabled: on });

  if (!browser || !on) {
    return <div className="mx-auto max-w-xl px-5 pt-16"><EmptyState icon={<Globe />} title="Nyaya Setu's browser is off" body={browser ? 'An admin can turn it on in Admin, Model governance.' : 'It runs on sites set up for it.'} /></div>;
  }

  return (
    <div className="px-5 pt-8 pb-10 md:pt-12 lg:px-8">
      <PageHeader title="Browser" meta={`Your own browser for web work outside a ${terms().matter}. Each ${terms().matter} has its own on its Browser tab.`} className="pb-5" />
      {items.length > 0 && (
        <section aria-label={`${terms().Matter} browsers at work`} className="mb-6">
          <h2 className="mb-2 text-[12px] font-medium tracking-wide text-muted-foreground uppercase">In your {terms().matters}</h2>
          <ul className="flex flex-wrap gap-2">
            {items.filter((t) => LIVE.has(t.status)).map((t) => (
              <li key={t.id}>
                <Link href={`/matters/${t.matter}?tab=browser&task=${t.id}`} className={cn('inline-flex max-w-[420px] items-center gap-2 rounded-lg border border-line px-3 py-2 text-[12.5px] hover:bg-muted/50', t.status === 'waiting' && 'border-judgment/40 bg-judgment-soft')}>
                  <span className={cn('font-medium', t.status === 'waiting' ? 'text-judgment' : 'text-muted-foreground')}>{STATUS[t.status]}</span>
                  <span className="truncate">{matterById(t.matter)?.name || terms().Matter}: {t.goal}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <BrowserWorkspace />
    </div>
  );
}
