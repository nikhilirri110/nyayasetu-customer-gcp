'use client';
// "Is this you?" (spec section 4): a cause-list entry Nyaya Setu matched to the
// advocate by a fuzzy name match. The exact printed name, the court, hall,
// item and parties; Yes saves that printed name as certain, Not me is never
// asked again. A confirmed entry whose case number is on no matter offers
// "This is my case" (opens the new-matter flow prefilled) or "Add to matter".
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Gavel, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveList, useNow, useUser } from '@/lib/os/hooks';
import { localDate } from '@/lib/os/schedule-time';
import { benchLabel, COURTS, dayLabel, hallLabel } from '@/lib/os/causelist';
import type { IdentityUser, SuggestedItem } from '@/components/os/round2-types';
import { useShellData } from '@/components/os/shell/shell-data';
import { NATIVE_SELECT, Pill } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Section, Quiet, SkeletonRows } from '@/components/os/today/sections';
import { cn } from '@/lib/utils';
import { osCall, callError } from '@/components/os/round2-api';
import { matterForItem, newMatterHref, partiesLine, pendingSuggestions, scoreLabel, suggestionsTitle } from './confirm';
import { terms } from '@/lib/os/country';

const IST = 'Asia/Kolkata';

/** Recent and coming cause-list entries this advocate may answer for. */
export function useConfirmQueue(days = 7) {
  const user = useUser() as IdentityUser | null;
  const now = useNow(60_000);
  const [from] = React.useState(() => localDate(new Date(Date.now() - days * 86400_000), IST));
  const list = useLiveList<SuggestedItem>('causelist_items', { filter: `date >= "${from} 00:00:00.000Z"`, sort: 'date', enabled: !!user, limit: 400 });
  const { matters } = useShellData();
  const [answered, setAnswered] = React.useState<Record<string, string>>({});
  const suggestions = pendingSuggestions(list.items, user).filter((s) => !answered[s.item.id]);
  // Confirmed as mine (now or earlier) but on no matter yet: offer "This is my case" or "Add to matter".
  const unlinked = user ? list.items.filter((i) => {
    const mine = answered[i.id] === 'me' || i.confirm_state?.[user.id] === 'me';
    return mine && !i.matter && !matterForItem(i, matters) && answered[i.id] !== 'done';
  }) : [];
  return { user, now, loading: list.loading, suggestions, unlinked, matters, mark: (id: string, a: string) => setAnswered((x) => ({ ...x, [id]: a })) };
}

type Queue = ReturnType<typeof useConfirmQueue>;

export function ConfirmItem({ item, printed, score, q, compact }: { item: SuggestedItem; printed?: string; score?: number; q: Queue; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState('');
  const [target, setTarget] = React.useState('');
  const today = localDate(new Date(q.now), IST);
  const linkedMatter = matterForItem(item, q.matters);
  const answer = async (a: 'me' | 'not_me' | 'my_case' | 'add_to', matter?: string) => {
    setBusy(a);
    const r = await osCall<{ ok: boolean; matter?: string | Record<string, unknown>; prefill?: Record<string, unknown> }>('/causelist/confirm', { json: { item: item.id, answer: a, ...(matter ? { matter } : {}) } });
    setBusy('');
    if (!r.ok) { toast.error(callError(r)); return; }
    if (a === 'not_me') { q.mark(item.id, 'not_me'); toast('Got it. Nyaya Setu will not ask about this name again.'); return; }
    if (a === 'me') {
      q.mark(item.id, 'me');
      const m = linkedMatter;
      toast.success('Saved as your name', { description: m ? `Linked to ${m.name}.` : 'Entries printed this way are yours from now on.' });
      if (m) q.mark(item.id, 'done');
      return;
    }
    if (a === 'add_to') {
      q.mark(item.id, 'done');
      const to = q.matters.find((m) => m.id === target)?.name;
      // India calls a matter a case, so "added to the case" would be ambiguous: name it.
      toast.success(to ? `Case number added to ${to}` : `Case number added to the ${terms().matter}`);
      return;
    }
    // my_case: the new-matter flow, prefilled; the advocate checks and opens it.
    q.mark(item.id, 'done');
    const p = (r.data?.prefill || (typeof r.data?.matter === 'object' ? r.data.matter : null) || {}) as Record<string, any>;
    router.push(newMatterHref({
      case_number: String(p.case_numbers?.[0] || p.case_number || item.case_number),
      court_code: String(p.court_code || item.court_code),
      petitioner: String(p.petitioner || item.petitioner || ''),
      respondent: String(p.respondent || item.respondent || ''),
      item: item.id,
    }));
  };
  const confirmed = !printed;
  return (
    <li className={cn('rounded-xl border bg-card p-4', compact && 'p-3.5')}>
      {printed && (
        <p className="text-[12.5px] text-muted-foreground">
          Printed on the list as <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12.5px] text-foreground">{printed}</span>
          {score !== undefined && <span className="ml-2"><Pill tone="judgment">{scoreLabel(score)}</Pill></span>}
        </p>
      )}
      <div className="mt-2 flex gap-3 text-[13px] leading-5">
        <div className="w-[5.5rem] shrink-0">
          <div className="font-medium">{dayLabel(item.date, today)}</div>
          <div className="text-muted-foreground nums">{hallLabel(item.court_hall)}</div>
          <div className="text-muted-foreground nums">Item {item.item_no}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-medium nums">{item.case_number}</div>
          {partiesLine(item) && <div className="text-muted-foreground">{partiesLine(item)}</div>}
          <div className="text-muted-foreground">{COURTS[item.court_code]?.name || item.court_code}{item.bench?.length ? ` · ${benchLabel(item.bench)}` : ''}</div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!confirmed ? (
          <>
            <Button size="sm" onClick={() => answer('me')} disabled={!!busy}>{busy === 'me' ? <Loader2 className="animate-spin" /> : <Check />}Yes, it&apos;s me</Button>
            <Button size="sm" variant="outline" onClick={() => answer('not_me')} disabled={!!busy}>{busy === 'not_me' ? <Loader2 className="animate-spin" /> : <X />}Not me</Button>
          </>
        ) : (
          <>
            <Button size="sm" onClick={() => answer('my_case')} disabled={!!busy}>{busy === 'my_case' && <Loader2 className="animate-spin" />}This is my case</Button>
            {q.matters.length > 0 && (
              <>
                <select aria-label={`Add to a ${terms().matter}`} value={target} onChange={(e) => setTarget(e.target.value)} className={cn(NATIVE_SELECT, 'max-w-[240px]')}>
                  <option value="">Add to a {terms().matter}</option>
                  {q.matters.filter((m) => m.status !== 'archived' && m.status !== 'closed').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <Button size="sm" variant="outline" onClick={() => answer('add_to', target)} disabled={!!busy || !target}>{busy === 'add_to' && <Loader2 className="animate-spin" />}Add to {terms().matter}</Button>
              </>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** Today, India site: the suggestions waiting for an answer (the first few). */
export function ConfirmCard() {
  const q = useConfirmQueue();
  const n = q.suggestions.length + q.unlinked.length;
  if (q.loading || !n) return null;
  return (
    <Section id="today-causelist-confirm" title={q.suggestions.length ? suggestionsTitle(q.suggestions.length) : `Your listings without a ${terms().matter}`} count={n} icon={<Gavel className="size-3.5 text-judgment" />}
      action={<Link href="/causelist/confirm" className="text-[12.5px] text-muted-foreground hover:text-foreground">See all</Link>}>
      <ul className="grid gap-3 md:grid-cols-2">
        {q.suggestions.slice(0, 2).map((s) => <ConfirmItem key={s.item.id} item={s.item} printed={s.printed} score={s.score} q={q} compact />)}
        {!q.suggestions.length && q.unlinked.slice(0, 2).map((i) => <ConfirmItem key={i.id} item={i} q={q} compact />)}
      </ul>
    </Section>
  );
}

/** /causelist/confirm: every suggestion, then confirmed listings that are on no matter. */
export function ConfirmPage() {
  const q = useConfirmQueue(14);
  React.useEffect(() => { document.title = 'Is this you? · Nyaya Setu'; }, []);
  return (
    <div className="mx-auto w-full max-w-[860px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <h1 className="font-serif text-[28px] leading-tight tracking-[-0.015em]">Is this you?</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">Nyaya Setu found these names on the cause lists. They look like yours but are not an exact match. Your answer is remembered for every list after this.</p>
      <div className="mt-8 space-y-10">
        {q.loading ?<SkeletonRows n={2} h="h-32" /> : (
          <>
            <section aria-label="Suggestions">
              {q.suggestions.length
                ? <ul className="space-y-3">{q.suggestions.map((s) => <ConfirmItem key={s.item.id} item={s.item} printed={s.printed} score={s.score} q={q} />)}</ul>
                : <Quiet>Nothing to confirm. Nyaya Setu asks here when a name on a list looks like yours.</Quiet>}
            </section>
            {q.unlinked.length > 0 && (
              <section>
                <h2 className="mb-3 text-[15px] font-semibold tracking-tight">Your listings without a {terms().matter}</h2>
                <ul className="space-y-3">{q.unlinked.map((i) => <ConfirmItem key={i.id} item={i} q={q} />)}</ul>
              </section>
            )}
          </>
        )}
        <p className="text-[12.5px] text-muted-foreground">Names Nyaya Setu matches by case number or by a name you confirmed are certain and never asked about. Add more spellings in <Link href="/settings#causelist" className="text-primary hover:underline">Settings</Link>.</p>
      </div>
    </div>
  );
}
