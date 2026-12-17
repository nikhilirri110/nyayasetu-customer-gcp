'use client';
// Today on the India site, first: "Court today / tomorrow" from the Telangana
// and Andhra Pradesh High Court cause lists (engine/src/workflow/causelist.ts).
// Each listing shows court hall, item number, bench, matter and parties, in
// the order a lawyer walks the court. A listing that names the lawyer but no
// matter here offers to open one. When a court site asked for a captcha, the
// card says so and "Refresh cause list" opens the court's page.
import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ExternalLink, Gavel, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useLiveList, useUser } from '@/lib/os/hooks';
import { localDate } from '@/lib/os/schedule-time';
import { benchLabel, byCourtOrder, COURTS, dayLabel, hallLabel, isRemoved, type CauselistItemRecord, type CauselistRun, type CauselistRunRecord } from '@/lib/os/causelist';
import { useShellData } from '@/components/os/shell/shell-data';
import { Button } from '@/components/ui/button';
import { Section, Quiet, SkeletonRows } from './sections';
import { cn } from '@/lib/utils';
import { terms } from '@/lib/os/country';

const IST = 'Asia/Kolkata';

/** The latest read of each court; a captcha there means a person has to look. */
export function useCauselistRuns() {
  const [runs, setRuns] = React.useState<CauselistRunRecord[]>([]);
  // Dates read in the last few days (any court): a day with none is "not out yet".
  const [recent, setRecent] = React.useState<{ court_code: string; date: string }[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => osApi<{ runs: CauselistRunRecord[]; recent?: { court_code: string; date: string }[] }>('/causelist/refresh').then((r) => { setRuns(r.runs || []); setRecent(r.recent || []); }, () => { setRuns([]); setRecent(null); }), []);
  React.useEffect(() => { void load(); }, [load]);
  const refresh = async () => {
    setBusy(true);
    try {
      const r = await osApi<{ runs: CauselistRun[]; repeated?: boolean; next_at?: string }>('/causelist/refresh', { method: 'POST', json: {} });
      if (r.next_at) {
        toast('Nyaya Setu read the lists a few minutes ago', { description: `It can read them again after ${new Date(r.next_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.` });
        return;
      }
      const read = r.runs.filter((x) => x.status === 'ok');
      const blocked = r.runs.filter((x) => x.status === 'captcha');
      if (blocked.length) toast.error(`${blocked.map((x) => COURTS[x.court_code].short).join(' and ')} asked for a captcha`, { description: 'Open the court page to check the list yourself.' });
      else if (read.length) toast.success('Cause lists read', { description: read.map((x) => `${COURTS[x.court_code].short}: ${x.date}, ${x.matched || 0} for your firm`).join('. ') });
      else toast('No new list yet', { description: 'The courts usually publish the next day\'s list in the evening.' });
    } catch (e: any) { toast.error(e?.message || 'Could not read the cause lists'); }
    finally { setBusy(false); void load(); }
  };
  return { runs, recent, busy, refresh };
}

/** "Refresh cause list" for a court that asked for a captcha: the court's own page, in the lawyer's browser. */
export function CaptchaNotice({ runs, className }: { runs: CauselistRunRecord[]; className?: string }) {
  const blocked = runs.filter((r) => r.status === 'captcha');
  if (!blocked.length) return null;
  return (
    <div role="status" className={cn('rounded-xl border border-judgment/30 bg-judgment-soft px-4 py-3 text-[13px]', className)}>
      {blocked.map((r) => (
        <div key={r.court_code} className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5"><TriangleAlert className="size-3.5 text-judgment" />The {COURTS[r.court_code].short} site asked for a captcha, so Nyaya Setu could not read its list.</span>
          <Button size="sm" variant="outline" onClick={() => window.open(COURTS[r.court_code].site, '_blank', 'noopener,noreferrer')}><ExternalLink />Refresh cause list</Button>
        </div>
      ))}
    </div>
  );
}

export function CourtCard({ now }: { now: number }) {
  const user = useUser();
  const { matterById } = useShellData();
  const today = localDate(new Date(now), IST);
  const tomorrow = localDate(new Date(now + 86400_000), IST);
  const after = new Date(Date.parse(`${tomorrow}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  const list = useLiveList<CauselistItemRecord>('causelist_items', { filter: `date >= "${today} 00:00:00.000Z" && date < "${after} 00:00:00.000Z"`, sort: 'date', enabled: !!user });
  const { runs, recent, busy, refresh } = useCauselistRuns();
  if (!user) return null;
  // What PocketBase lets this lawyer see, narrowed to theirs: a matter they are on, or a listing that names them.
  const mine = list.items.filter((i) => (i.matter && matterById(i.matter)) || (i.users || []).includes(user.id)).sort(byCourtOrder);
  const days = [today, tomorrow].map((d) => ({ date: d, items: mine.filter((i) => String(i.date).slice(0, 10) === d) }));
  const count = mine.filter((i) => !isRemoved(i)).length;
  const noNames = !(user.causelist_names || []).length;

  return (
    <Section id="today-court" title="Court today and tomorrow" count={count} icon={<Gavel className="size-3.5 text-primary" />}
      action={<Button size="sm" variant="ghost" onClick={refresh} disabled={busy} title="Read the cause lists again now">{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}{busy ? 'Reading' : 'Refresh'}</Button>}>
      <CaptchaNotice runs={runs} className="mb-3" />
      {list.loading ? <SkeletonRows n={2} h="h-14" /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {days.map((d) => (
            <div key={d.date} className="min-w-0 rounded-xl border bg-card px-4 py-3">
              <div className="pb-1.5 text-[12.5px] font-medium text-muted-foreground">{dayLabel(d.date, today)}</div>
              {!d.items.length ? <Quiet>{recent && !recent.some((r) => r.date === d.date) ? 'The list for this day is not out yet.' : `None of your ${terms().matters} is listed.`}</Quiet> : (
                <ul className="divide-y divide-line">
                  {d.items.map((i) => <Listing key={i.id} item={i} matterName={matterById(i.matter)?.name} />)}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
      {noNames && !list.loading && (
        <Quiet className="mt-2">Add your name as the cause lists print it in <Link href="/settings#causelist" className="font-medium text-primary hover:underline">Settings</Link>, and case numbers on each {terms().matter}&apos;s Court tab, so Nyaya Setu can find your listings.</Quiet>
      )}
    </Section>
  );
}

function Listing({ item: i, matterName }: { item: CauselistItemRecord; matterName?: string }) {
  const removed = isRemoved(i);
  const parties = [i.petitioner, i.respondent].filter(Boolean).join(' v. ');
  return (
    <li className={cn('flex min-w-0 gap-3 py-2.5', removed && 'opacity-70')}>
      <div className="w-[4.5rem] shrink-0 text-[13px] leading-5">
        <div className="font-semibold nums">{hallLabel(i.court_hall)}</div>
        <div className="text-muted-foreground nums">Item {i.item_no}</div>
      </div>
      <div className="min-w-0 flex-1 text-[13px] leading-5">
        {i.matter && matterName
          ? <Link href={`/matters/${i.matter}?tab=court`} className="font-medium hover:underline">{matterName}</Link>
          : <span className="font-medium">Listed for you, not in Nyaya Setu yet</span>}
        <div className="truncate text-muted-foreground">{i.case_number}{parties ? ` · ${parties}` : ''}</div>
        <div className="truncate text-muted-foreground">{COURTS[i.court_code]?.short}{i.bench?.length ? ` · ${benchLabel(i.bench)}` : ''}</div>
        {removed && <div className="text-judgment">Not in the latest list. Check the court&apos;s list.</div>}
        {!i.matter && <Link href="/matters/new" className="text-[12.5px] font-medium text-primary hover:underline">Add as {terms().matter}</Link>}
      </div>
    </li>
  );
}
