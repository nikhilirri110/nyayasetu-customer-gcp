'use client';
// /matters: every matter you're on, with Nyaya Setu's live state and matter health.
// Archived matters have their own filter and are left out of the others.
import * as React from 'react';
import Link from 'next/link';
import { MatterMenu } from '@/components/os/context-menus';
import { Plus, Search, CalendarClock, Briefcase } from 'lucide-react';
import { isArchived } from '@/lib/os/matter-archive';
import { useLiveList, useDirectory, useNow } from '@/lib/os/hooks';
import { shortDate, relTime, cleanRefs } from '@/lib/os/format';
import { Avatar, Dot, EmptyState, PageHeader, Pill, Segmented } from '@/components/os/ui';
import { useCountry } from '@/components/os/country';
import type { ClientRecord, MatterRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { LISA_STATE } from '@/components/os/matter/header';
import { Btn, Skel, daysUntil } from '@/components/os/matter/bits';
import { terms } from '@/lib/os/country';

type Filter = 'all' | 'active' | 'needs' | 'archived';

export default function MattersPage() {
  const { items, loading, error } = useLiveList<MatterRecord>('matters', { sort: '-last_activity,-updated' });
  const { items: clients } = useLiveList<ClientRecord>('clients', { sort: 'name' });
  const { byId } = useDirectory();
  const site = useCountry();
  const now = useNow(60_000);
  const [q, setQ] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('all');

  const clientName = (id: string) => clients.find((c) => c.id === id)?.name || '';
  const working = (m: MatterRecord) => ['running', 'planning'].includes(m.lisa_state);
  const needs = (m: MatterRecord) => (m.health?.judgments || 0) + (m.health?.approvals_pending || 0) > 0 || m.lisa_state === 'waiting';
  const live = items.filter((m) => !isArchived(m));
  const archivedCount = items.length - live.length;
  const workingCount = live.filter(working).length;
  const needsCount = live.filter(needs).length;
  const shown = (filter === 'archived' ? items.filter(isArchived) : live)
    .filter((m) => filter === 'all' || filter === 'archived' || (filter === 'active' ? working(m) : needs(m)))
    .filter((m) => !q || `${m.name} ${m.number} ${clientName(m.client)} ${m.practice}`.toLowerCase().includes(q.toLowerCase()));

  // An empty filter is hidden unless it is the one selected.
  const filters: [Filter, React.ReactNode][] = [['all', 'All']];
  if (workingCount || filter === 'active') filters.push(['active', <>Nyaya Setu working<Count n={workingCount} /></>]);
  if (needsCount || filter === 'needs') filters.push(['needs', <>Needs you<Count n={needsCount} className="text-judgment" /></>]);
  if (archivedCount || filter === 'archived') filters.push(['archived', <>Archived<Count n={archivedCount} /></>]);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <PageHeader
        title={terms().Matters}
        className="pb-8"
        meta={!loading && live.length ? `${live.length} ${live.length === 1 ? terms().matter : terms().matters}${archivedCount ? `, ${archivedCount} archived` : ''}` : undefined}
        actions={<Link href="/matters/new"><Btn variant="primary" className="h-9 px-4"><Plus /> New {terms().matter}</Btn></Link>}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border bg-card px-3 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20 sm:max-w-sm">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${terms().matters}, clients, numbers`} className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground" aria-label={`Search ${terms().matters}`} />
          </label>
          {filters.length > 1 && <Segmented label={`Filter ${terms().matters}`} value={filter} onChange={setFilter} className="self-start sm:self-auto" options={filters} />}
        </div>
      </PageHeader>

      {loading ? (
        <div aria-hidden className="divide-y divide-line overflow-hidden rounded-xl border bg-card">
          {[0, 1, 2].map((i) => (
            <div key={i} className="px-5 py-5 sm:px-6">
              <Skel className="h-4 w-56 max-w-full" />
              <Skel className="mt-3 h-3 w-40" />
              <Skel className="mt-3.5 h-3 w-32" />
            </div>
          ))}
        </div>
      ) : error ? (
        <EmptyState title={`Couldn’t load ${terms().matters}`} body={error} />
      ) : !shown.length ? (
        <EmptyState icon={<Briefcase className="size-6" />} title={filter === 'archived' ? `No archived ${terms().matters}` : items.length ? `No ${terms().matters} match` : `No ${terms().matters} yet`}
          body={filter === 'archived' ? `Archive a ${terms().matter} from its page to hide it from lists, Today and Nyaya Setu. Nothing is deleted.` : items.length ? undefined : 'Set the team, walls and sources, then give Nyaya Setu the objective.'}
          action={!items.length ? <Link href="/matters/new"><Btn variant="primary"><Plus /> New {terms().matter}</Btn></Link> : undefined} />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border bg-card">
          {shown.map((m) => {
            const st = LISA_STATE[m.lisa_state] || LISA_STATE.idle;
            const h = m.health || ({} as MatterRecord['health']);
            const days = daysUntil(m.target_date, now);
            const pct = h.sources_total ? Math.round(((h.sources_reviewed || 0) / h.sources_total) * 100) : null;
            const team = (m.team || []).map((id) => byId(id)).filter(Boolean);
            const client = clientName(m.client);
            const note = cleanRefs(m.lisa_note || '');
            // "Waiting for your approval" only repeats the state; keep notes that add something.
            const showNote = !!note && !(m.lisa_state === 'waiting' && /^waiting\b/i.test(note));
            return (
              <li key={m.id}>
                <MatterMenu matter={m}>
                <Link href={`/matters/${m.id}`} className="group block px-5 py-4 outline-none transition-colors duration-(--dur-1) hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.025] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60 sm:px-6 sm:py-5">
                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px_150px] lg:items-center lg:gap-10">
                    <div className="min-w-0">
                      <h2 className="truncate text-[16px] font-semibold leading-snug tracking-[-0.01em] decoration-foreground/25 underline-offset-4 group-hover:underline">{m.name}</h2>
                      <p className="mt-1 flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
                        <span className="shrink-0 font-mono text-[12px]">#{m.number}</span>
                        {client && <><span aria-hidden className="text-muted-foreground/40">·</span><span className="min-w-0 truncate text-foreground/75">{client}</span></>}
                        {/* Every matter on this site is in the site's region; only an exception earns a chip. */}
                        {m.region && m.region !== site.code && <Pill tone="muted" className="shrink-0">{m.region === 'IN' ? 'India' : 'US'}</Pill>}
                      </p>
                      <p className="mt-3 flex min-w-0 items-center gap-2 text-[13px]">
                        <Dot tone={st.tone} pulse={st.pulse} />
                        <span className="shrink-0 font-medium">Nyaya Setu · {st.label}</span>
                        {showNote && <span className="min-w-0 truncate text-muted-foreground" title={note}>{note}</span>}
                      </p>
                    </div>
                    <dl className="grid grid-cols-4 gap-3">
                      <Mini label="High" value={h.high_issues} tone="text-blocked" />
                      <Mini label="Judgment" value={h.judgments} tone="text-judgment" />
                      <Mini label="Approvals" value={h.approvals_pending} tone="text-judgment" />
                      <Mini label="Scope" value={pct === null ? null : `${pct}%`} />
                    </dl>
                    <div className="flex items-center justify-between gap-4 lg:flex-col lg:items-end lg:gap-2.5">
                      <div className="flex -space-x-1.5">{team.slice(0, 5).map((u) => <Avatar key={u!.id} name={u!.name} initials={u!.initials} className="ring-card" />)}</div>
                      <div className="flex flex-col items-end gap-1 text-[12px] text-muted-foreground">
                        {m.target_date && (
                          <span className="inline-flex items-center gap-1 nums">
                            <CalendarClock className="size-3.5" aria-hidden /> {shortDate(m.target_date)}
                            {days !== null && days >= 0 && <span>· {days}d</span>}
                          </span>
                        )}
                        {m.last_activity && <span className="hidden lg:block">Active {relTime(m.last_activity, now)}</span>}
                      </div>
                    </div>
                  </div>
                </Link>
                </MatterMenu>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A count inside a filter chip; nothing when zero. */
function Count({ n, className }: { n: number; className?: string }) {
  return n ? <span className={cn('nums text-muted-foreground', className)}>{n}</span> : null;
}

/** One health number. Zeros and gaps recede so the real numbers stand out. */
function Mini({ label, value, tone }: { label: string; value?: number | string | null; tone?: string }) {
  const empty = value === undefined || value === null || value === '';
  const quiet = empty || value === 0 || value === '0%';
  return (
    <div className="flex flex-col-reverse items-center gap-1.5 text-center">
      <dt className="text-[12px] leading-none text-muted-foreground">{label}</dt>
      <dd className={cn('text-[16px] leading-none nums', quiet ? 'text-muted-foreground/50' : cn('font-semibold', tone))}>
        {empty ? <><span aria-hidden>–</span><span className="sr-only">None</span></> : value}
      </dd>
    </div>
  );
}
