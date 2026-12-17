'use client';
// Inbox: the lawyer's own mailbox, sorted by Nyaya Setu into new leads, mail for
// matters, quarantine and everything else (LAWYER-WORKFLOW-PLAN.md Phase 1).
// List left, the email right; on phones the email replaces the list.
// Nothing is sent, opened as a matter or imported without the lawyer.
import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Inbox as InboxIcon, Mail, Plug } from 'lucide-react';
import { useLiveList, useUser } from '@/lib/os/hooks';
import type { ConnectorRecord, InboxItemRecord, LeadRecord, LisaJobRecord } from '@/lib/os/types';
import { useShellData } from '@/components/os/shell/shell-data';
import { useWorkflow } from '@/components/os/features';
import { EmptyState, PageHeader, Segmented } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { DONE, InboxRow, QUEUES, type Queue } from '@/components/os/inbox/inbox-list';
import { InboxDetail, inboxAction } from '@/components/os/inbox/inbox-detail';
import { relTime } from '@/lib/os/format';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

export default function InboxPage() {
  return (
    <React.Suspense fallback={null}>
      <Inbox />
    </React.Suspense>
  );
}

const byUrgency = (a: InboxItemRecord, b: InboxItemRecord) => (b.urgency || 0) - (a.urgency || 0) || String(b.received_at || b.created).localeCompare(String(a.received_at || a.created));

function Inbox() {
  const router = useRouter();
  const params = useSearchParams();
  const me = useUser();
  const wf = useWorkflow();
  const { matters, matterById } = useShellData();
  const on = wf.email_triage;
  const selectedId = params.get('id');
  const rawQueue = params.get('queue') as Queue | null;
  const [showDone, setShowDone] = React.useState(false);

  const conns = useLiveList<ConnectorRecord>('connectors', { enabled: on && !!me, sort: 'created' });
  const all = useLiveList<InboxItemRecord>('inbox_items', { enabled: on && !!me, filter: me ? `user = "${me.id}"` : '', sort: '-received_at', limit: 500 });
  const leads = useLiveList<LeadRecord>('leads', { enabled: on && !!me, filter: me ? `user = "${me.id}"` : '', sort: '-created', limit: 500 });
  const jobs = useLiveList<LisaJobRecord>('lisa_jobs', { enabled: on && !!me, filter: me ? `user = "${me.id}" && kind = "email_read"` : '', sort: '-created', limit: 100 });

  const mailConn = conns.items.find((c) => (c.features || []).includes('mail'));
  const live = conns.items.some((c) => (c.features || []).includes('mail') && c.status === 'active');
  const vendorLabel = mailConn?.vendor === 'microsoft' ? 'Outlook' : 'Gmail';

  const open = React.useMemo(() => all.items.filter((i) => !DONE.has(i.status)), [all.items]);
  const counts = React.useMemo(() => Object.fromEntries(QUEUES.map((q) => [q.key, open.filter((i) => (i.queue || 'other') === q.key).length])) as Record<Queue, number>, [open]);
  // Default queue: the first with something in it, leads first.
  const queue: Queue = rawQueue && QUEUES.some((q) => q.key === rawQueue) ? rawQueue : (QUEUES.find((q) => counts[q.key] > 0)?.key || 'leads');
  const list = React.useMemo(() => all.items
    .filter((i) => (i.queue || 'other') === queue && (showDone ? DONE.has(i.status) : !DONE.has(i.status)))
    .sort(byUrgency), [all.items, queue, showDone]);
  const selected = all.items.find((i) => i.id === selectedId) || null;
  const leadFor = (id: string) => leads.items.find((l) => l.inbox_item === id);
  const jobFor = (id: string) => jobs.items.find((j) => j.ref === id);

  const go = React.useCallback((patch: Record<string, string | null>, push = true) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    const qs = next.toString();
    if (push) router.push(qs ? `/inbox?${qs}` : '/inbox', { scroll: false }); else router.replace(qs ? `/inbox?${qs}` : '/inbox', { scroll: false });
  }, [params, router]);
  const href = (id: string) => { const n = new URLSearchParams(params.toString()); n.set('id', id); n.set('queue', queue); return `/inbox?${n}`; };

  // On desktop, open the first email of the queue by default.
  React.useEffect(() => {
    if (!selectedId && !all.loading && list[0] && window.matchMedia('(min-width: 1024px)').matches) go({ id: list[0].id, queue }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.loading, selectedId, queue, list.length]);

  // Keyboard: j/k move, e archive, # reject. Enter on a focused row opens it (rows are links).
  const rows = React.useRef(new Map<string, HTMLAnchorElement>());
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && (t.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"], [role="menu"]')))) return;
      const idx = list.findIndex((i) => i.id === selectedId);
      if (e.key === 'j' || e.key === 'k') {
        const n = list[Math.max(0, Math.min(list.length - 1, idx + (e.key === 'j' ? 1 : -1)))];
        if (n) { e.preventDefault(); go({ id: n.id, queue }, false); rows.current.get(n.id)?.scrollIntoView({ block: 'nearest' }); }
      } else if ((e.key === 'e' || e.key === '#') && selected && !DONE.has(selected.status)) {
        e.preventDefault();
        const action = e.key === 'e' ? 'archive' : 'reject';
        const next = list[idx + 1] || list[idx - 1];
        void inboxAction(selected.id, { action }).then(() => { toast.success(action === 'archive' ? 'Archived' : 'Rejected'); if (next) go({ id: next.id, queue }, false); }, (err) => toast.error('Not done', { description: err?.message }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, selectedId, selected, queue, go]);

  if (!wf.loading && !on) {
    return (
      <div className="mx-auto grid min-h-[60dvh] w-full max-w-md place-items-center px-5">
        <EmptyState icon={<InboxIcon />} title="Email triage is off" body={`An admin can turn it on in Admin, Model governance. Lawyers then connect their own mailbox and Nyaya Setu sorts new mail into leads, ${terms().matter} mail and quarantine.`} />
      </div>
    );
  }
  if (!conns.loading && on && !mailConn) {
    return (
      <div className="mx-auto grid min-h-[60dvh] w-full max-w-md place-items-center px-5">
        <EmptyState icon={<Mail />} title="Connect your mailbox" body="Nyaya Setu reads new mail, sorts it and suggests what to do. It drafts replies into your own mailbox and never sends anything." action={<Button asChild size="sm"><Link href="/settings#mail"><Plug />Connect your mailbox</Link></Button>} />
      </div>
    );
  }

  const loading = all.loading || conns.loading;
  const options: [Queue, React.ReactNode][] = QUEUES.filter((q) => q.key === queue || counts[q.key] > 0).map((q) => [q.key, <>{q.label}{counts[q.key] ? <span key="n" className={cn('nums', q.key === 'quarantine' ? 'text-blocked' : q.key === 'leads' ? 'text-primary' : 'text-muted-foreground')}>{counts[q.key]}</span> : null}</>]);
  const syncNote = mailConn && (mailConn.status !== 'active'
    ? <span className="text-blocked">{mailConn.status === 'needs_reconnect' ? 'Your mailbox needs you to connect again.' : mailConn.last_error || 'The mailbox connection has a problem.'} <Link href="/settings#mail" className="font-medium underline">Settings</Link></span>
    : <>{mailConn.account_email}{mailConn.last_mail_sync ? `, checked ${relTime(mailConn.last_mail_sync)}` : ', first check in a moment'}</>);

  return (
    <div className="flex min-h-[calc(100dvh-3rem)] md:min-h-dvh">
      <aside className={cn('w-full shrink-0 lg:sticky lg:top-0 lg:block lg:h-dvh lg:w-[400px] lg:overflow-y-auto lg:border-r lg:border-line', selected ? 'hidden' : 'block')}>
        <PageHeader title="Inbox" meta={syncNote} className="px-5 pt-8 pb-5 md:pt-12">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Queue" value={queue} onChange={(q) => go({ queue: q, id: null })} options={options} />
            <button type="button" aria-pressed={showDone} onClick={() => setShowDone((v) => !v)}
              className={cn('h-8 rounded-lg px-2.5 text-[12.5px] transition-colors', showDone ? 'bg-accent-soft font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>Done</button>
          </div>
        </PageHeader>
        {loading ? (
          <div aria-hidden className="space-y-2 px-5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-muted/60" />)}</div>
        ) : !list.length ? (
          <p className="px-5 text-[13px] text-muted-foreground">{showDone ? 'Nothing done here yet.' : live ? 'Nothing waiting here.' : 'Nothing here.'}</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line pb-12">
            {list.map((i) => (
              <li key={i.id}>
                <InboxRow item={i} href={href(i.id)} active={i.id === selectedId} matterName={matterById(i.matter)?.name}
                  rowRef={(el) => { if (el) rows.current.set(i.id, el); else rows.current.delete(i.id); }} />
              </li>
            ))}
          </ul>
        )}
        {!loading && !!list.length && <p className="hidden px-5 pb-8 text-[11.5px] text-muted-foreground lg:block">j and k to move, e to archive, # to reject</p>}
      </aside>
      <section className={cn('min-w-0 flex-1', selected ? 'block' : 'hidden lg:block')}>
        {selected ? (
          <InboxDetail key={selected.id} item={selected} lead={leadFor(selected.id)} job={jobFor(selected.id)} matters={matters} matterById={matterById} vendorLabel={vendorLabel} onBack={() => go({ id: null })} />
        ) : (
          <div className="grid h-full place-items-center p-8">
            <div className="w-full max-w-md"><EmptyState icon={<InboxIcon />} title={loading ? 'Loading your inbox' : list.length ? 'Select an email' : 'Nothing waiting'} /></div>
          </div>
        )}
      </section>
    </div>
  );
}
