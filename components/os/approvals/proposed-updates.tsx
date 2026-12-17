'use client';
// Approvals, Proposed updates: every change Nyaya Setu suggests from email, hearing
// notes, the calendar or a closure, newest first. Pending on top, the last
// 30 days of decisions below.
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useLiveList } from '@/lib/os/hooks';
import type { ProposalRecord } from '@/lib/os/types';
import { useShellData } from '@/components/os/shell/shell-data';
import { EmptyState, PageHeader, Segmented } from '@/components/os/ui';
import { ProposalCard } from './proposals';

type Filter = 'pending' | 'decided';

export function ProposedUpdates() {
  const { matterById, archivedIds } = useShellData();
  const [since] = React.useState(() => new Date(Date.now() - 30 * 86400_000).toISOString().replace('T', ' '));
  const all = useLiveList<ProposalRecord>('proposals', { filter: `status = "pending" || decided_at >= "${since}"`, sort: '-created' });
  const items = all.items.filter((p) => !p.matter || !archivedIds.has(p.matter));
  const pending = items.filter((p) => p.status === 'pending');
  const decided = items.filter((p) => p.status !== 'pending');
  const [filter, setFilter] = React.useState<Filter>('pending');
  const list = filter === 'pending' ? pending : decided;

  return (
    <div className="mx-auto w-full max-w-[860px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <Link href="/approvals" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />Approvals</Link>
      <PageHeader title="Proposed updates" meta="Nyaya Setu suggests; nothing changes until you approve.">
        <Segmented label="Filter proposed updates" value={filter} onChange={setFilter}
          options={[['pending', <>Pending{pending.length ? <span key="n" className="nums text-judgment">{pending.length}</span> : null}</>], ['decided', 'Decided']]} />
      </PageHeader>
      <div className="mt-6 space-y-3">
        {all.loading ? [0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-muted/60" />)
          : !list.length ? <EmptyState icon={<Sparkles className="size-6" />} title={filter === 'pending' ? 'Nothing to review' : 'No decisions in the last 30 days'} body={filter === 'pending' ? 'Dates, tasks and links Nyaya Setu finds in email, hearing notes and your calendar wait here for you.' : undefined} />
          : list.map((p) => <ProposalCard key={p.id} proposal={p} matter={p.matter ? matterById(p.matter) : undefined} />)}
      </div>
    </div>
  );
}
