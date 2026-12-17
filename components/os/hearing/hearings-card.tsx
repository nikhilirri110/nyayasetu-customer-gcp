'use client';
// Today: hearings from today and yesterday with nothing recorded yet ("How did
// it go?"). The evening push lands here when there were several
// (/today?hearings=1); each row opens that matter's hearing update.
import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, NotebookPen } from 'lucide-react';
import { useLiveList, useUser } from '@/lib/os/hooks';
import { localDate } from '@/lib/os/schedule-time';
import { hallLabel } from '@/lib/os/causelist';
import type { Round2Deadline } from '@/components/os/round2-types';
import { useShellData } from '@/components/os/shell/shell-data';
import { Section } from '@/components/os/today/sections';
import { cn } from '@/lib/utils';
import { hearingsToUpdate } from './outcomes';

export function HearingsCard({ now }: { now: number }) {
  const user = useUser();
  const { matterById } = useShellData();
  const tz = user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  const today = localDate(new Date(now), tz);
  const [win] = React.useState(() => {
    const t = Date.now();
    return { from: new Date(t - 2 * 86400_000).toISOString().replace('T', ' '), to: new Date(t + 86400_000).toISOString().replace('T', ' ') };
  });
  const list = useLiveList<Round2Deadline>('deadlines', { filter: `kind = "hearing" && due >= "${win.from}" && due <= "${win.to}"`, sort: '-due', enabled: !!user });
  const ref = React.useRef<HTMLDivElement>(null);
  const [focus, setFocus] = React.useState(false);
  React.useEffect(() => {
    if (new URLSearchParams(window.location.search).get('hearings') !== '1') return;
    setFocus(true);
    const t = window.setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    return () => window.clearTimeout(t);
  }, []);
  const items = hearingsToUpdate(list.items.filter((d) => matterById(d.matter) && matterById(d.matter)?.status !== 'archived'), today, null, 1);
  if (list.loading || !items.length) return null;
  return (
    <div ref={ref} className={cn('scroll-mt-24 rounded-2xl transition-shadow', focus && 'ring-2 ring-primary/30 ring-offset-4 ring-offset-background')}>
      <Section id="today-hearings" title={items.length === 1 ? 'How did the hearing go?' : `${items.length} hearings: add what happened`} count={items.length} icon={<NotebookPen className="size-3.5 text-primary" />}>
        <ul className="divide-y divide-line rounded-xl border bg-card">
          {items.map((d) => {
            const m = matterById(d.matter);
            const day = String(d.due).slice(0, 10) === today ? 'Today' : 'Yesterday';
            return (
              <li key={d.id}>
                <Link href={`/matters/${d.matter}/hearing-update?h=${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
                  <div className="min-w-0 flex-1 text-[13.5px] leading-5">
                    <div className="truncate font-medium">{m?.name || d.title}</div>
                    <div className="truncate text-[12.5px] text-muted-foreground">{[day, d.court_hall ? hallLabel(d.court_hall) : '', d.item_no ? `item ${d.item_no}` : '', d.title].filter(Boolean).join(' · ')}</div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-primary">Add the outcome<ArrowRight className="size-3.5" /></span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}
