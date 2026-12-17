'use client';
// Approvals: one queue for every consequential action Nyaya Setu has stopped for.
// Pending first, then decided history. List left, the consequence card right.
import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Stamp } from 'lucide-react';
import { useLiveList, useUser } from '@/lib/os/hooks';
import type { ApprovalRecord } from '@/lib/os/types';
import { useShellData } from '@/components/os/shell/shell-data';
import { ApprovalDetail } from '@/components/os/approvals/approval-detail';
import { ApprovalSummary } from '@/components/os/approvals/approval-summary';
import { approvalReadiness } from '@/lib/os/approval-display';
import { ProposedUpdates } from '@/components/os/approvals/proposed-updates';
import { EmptyState, PageHeader, Segmented } from '@/components/os/ui';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'pending' | 'decided';

export default function ApprovalsPage() {
  return (
    <React.Suspense fallback={null}>
      <Approvals />
    </React.Suspense>
  );
}

function Approvals() {
  const params = useSearchParams();
  // Proposed updates (Nyaya Setu's suggestions from email, hearing notes, the calendar) have their own view.
  if (params.get('tab') === 'proposals') return <ProposedUpdates />;
  return <PlanApprovals />;
}

function PlanApprovals() {
  const router = useRouter();
  const params = useSearchParams();
  const selectedId = params.get('id');
  const { matterById, archivedIds } = useShellData();
  const user = useUser();
  const all = useLiveList<ApprovalRecord>('approvals', { sort: '-created' });
  const loading = all.loading;
  // Archived matters' approvals stay out of the queue until the matter is restored.
  const items = React.useMemo(() => all.items.filter((a) => !archivedIds.has(a.matter)), [all.items, archivedIds]);
  const [filter, setFilter] = React.useState<Filter>('all');

  const pending = items.filter((a) => a.status === 'pending');
  const decided = items.filter((a) => a.status !== 'pending').sort((a, b) => ((a.decided_at || a.updated) < (b.decided_at || b.updated) ? 1 : -1));
  const selected = items.find((a) => a.id === selectedId) || null;

  // On desktop, open the first pending approval by default.
  React.useEffect(() => {
    if (!selectedId && !loading && window.matchMedia('(min-width: 1024px)').matches) {
      const first = pending[0] || decided[0];
      if (first) router.replace(`/approvals?id=${first.id}`, { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, selectedId, items.length]);

  const incomplete = pending.filter((a) => approvalReadiness(a).state === 'needs_recipient').length;
  const item = (a: ApprovalRecord) => (
    <li key={a.id}>
      <ApprovalSummary approval={a} matterName={matterById(a.matter)?.name} userRole={user?.role} href={`/approvals?id=${a.id}`} active={a.id === selectedId} className="px-5" compact />
    </li>
  );

  // An empty filter is hidden unless it is the one selected.
  const filters: [Filter, React.ReactNode][] = [['all', 'All']];
  if (pending.length || filter === 'pending') filters.push(['pending', <>Pending{pending.length ? <span key="n" className="nums text-judgment">{pending.length}</span> : null}</>]);
  if (decided.length || filter === 'decided') filters.push(['decided', <>Decided{decided.length ? <span key="n" className="nums text-muted-foreground">{decided.length}</span> : null}</>]);

  const showPending = filter !== 'decided';
  const showDecided = filter !== 'pending';

  return (
    <div className="flex min-h-[calc(100dvh-3rem)] md:min-h-dvh">
      <aside className={cn('w-full shrink-0 lg:sticky lg:top-0 lg:block lg:h-dvh lg:w-[380px] lg:overflow-y-auto lg:border-r lg:border-line', selected ? 'hidden' : 'block')}>
        <PageHeader title="Approvals" className="px-5 pt-8 pb-6 md:pt-12">
          <ProposalsLink />
          {filters.length > 1 && <Segmented label="Filter approvals" value={filter} onChange={setFilter} options={filters} />}
        </PageHeader>
        {!loading && !items.length ? (
          <div className="px-5 lg:hidden"><EmptyState icon={<Stamp className="size-6" />} title="No approvals" body="Nyaya Setu stops here before anything leaves the firm." /></div>
        ) : loading ? (
          <div aria-hidden className="space-y-2 px-5">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-muted/60" />)}</div>
        ) : (
          <div className="pb-12">
            {showPending && (pending.length ? (
              <section aria-label="Pending approvals">
                <ListHeading>
                  <span>Pending <span className="nums text-muted-foreground/70">{pending.length}</span></span>
                  {incomplete > 0 && <span className="font-medium normal-case tracking-normal text-blocked">{incomplete} need{incomplete === 1 ? 's' : ''} a recipient</span>}
                </ListHeading>
                <ul className="divide-y divide-line border-y border-line">{pending.map((a) => item(a))}</ul>
              </section>
            ) : (
              <p className="px-5 pb-2 text-[13px] text-muted-foreground">Nothing waiting for approval.</p>
            ))}
            {showDecided && (decided.length ? (
              <section aria-label="Decided approvals" className={cn(showPending && 'mt-8')}>
                <ListHeading><span>Decided <span className="nums text-muted-foreground/70">{decided.length}</span></span></ListHeading>
                <ul className="divide-y divide-line border-y border-line">{decided.map((a) => item(a))}</ul>
              </section>
            ) : filter === 'decided' ? (
              <p className="px-5 text-[13px] text-muted-foreground">No decisions yet.</p>
            ) : null)}
          </div>
        )}
      </aside>
      <section className={cn('min-w-0 flex-1', selected ? 'block' : 'hidden lg:block')}>
        {selected ? (
          <ApprovalDetail key={selected.id} approval={selected} matter={matterById(selected.matter)} onBack={() => router.push('/approvals')} />
        ) : (
          <div className="grid h-full place-items-center p-8">
            <div className="w-full max-w-md">
              <EmptyState
                icon={<Stamp className="size-6" />}
                title={loading ? 'Loading approvals…' : items.length ? 'Select an approval' : 'No approvals'}
                body={loading || items.length ? undefined : 'Nyaya Setu stops here before anything leaves the firm.'}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function ListHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="flex items-baseline gap-2.5 px-5 pb-2.5 text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">{children}</h2>;
}

/** A way across to Proposed updates, shown only when there are some. */
function ProposalsLink() {
  const n = useLiveList<{ id: string }>('proposals', { filter: 'status = "pending"', limit: 100 }).items.length;
  if (!n) return null;
  return (
    <Link href="/approvals?tab=proposals" className="mb-3 inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-[13px] text-muted-foreground hover:text-foreground">
      Proposed updates <span className="font-semibold text-judgment nums">{n}</span>
    </Link>
  );
}
