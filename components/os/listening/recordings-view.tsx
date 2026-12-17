'use client';
// Recordings: every conversation the lawyer started, newest first, so none is
// lost after processing; Recently discarded: the ones set aside in the last 24
// hours, each with Restore. Both read PocketBase as the user.
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AudioLines, ChevronLeft, ChevronRight, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveList, useNow, useUser } from '@/lib/os/hooks';
import { dateTime } from '@/lib/os/format';
import type { MatterRecord } from '@/lib/os/types';
import { EmptyState, Pill, SectionTitle } from '@/components/os/ui';
import { Btn } from '@/components/os/matter/bits';
import { restoreConversation } from './api';
import { ListenButton } from './listen-button';
import { RECORDINGS_TITLE, READY_TO_FILE_TEXT, TRASH_TITLE, readyFilter, recordingsFilter, rowTitle, statusChip } from './recordings';
import { isRestorable, lengthLabel, recordingSeconds, restoreHoursLeft, restoreLabel, firstLine, trashFilter } from './restore';
import type { ListeningConversation } from './types';

type Row = ListeningConversation & { expand?: { matter?: MatterRecord } };

function Shell({ back, title, action, children }: { back: { href: string; label: string }; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[860px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <Link href={back.href} className="-ml-1 mb-3 inline-flex h-8 items-center gap-1 rounded-md px-1 text-[13px] text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden />{back.label}</Link>
      <div className="flex items-start justify-between gap-4">
        <h1 className="font-serif text-[28px] leading-[1.15] tracking-[-0.015em] sm:text-[32px]">{title}</h1>
        {action}
      </div>
      {children}
    </div>
  );
}

function Loading() {
  return <ul className="mt-6 space-y-2" aria-hidden>{[0, 1, 2].map((k) => <li key={k} className="h-[68px] animate-pulse rounded-xl bg-muted/70" />)}</ul>;
}

export function RecordingsView() {
  const user = useUser();
  const [since] = React.useState(() => Date.now());
  const list = useLiveList<Row>('conversations', { filter: user ? recordingsFilter(user.id) : '', sort: '-created', expand: 'matter', enabled: !!user, limit: 200 });
  const trash = useLiveList<Row>('conversations', { filter: user ? trashFilter(user.id, since) : '', sort: '-discarded_at', enabled: !!user, limit: 1 });

  return (
    <Shell back={{ href: '/today', label: 'Today' }} title={RECORDINGS_TITLE} action={<ListenButton className="mt-1" />}>
      {trash.items.length > 0 && (
        <Link href="/conversations/trash" className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
          <Trash2 className="size-3.5" aria-hidden />{TRASH_TITLE}<ChevronRight className="size-3.5" aria-hidden />
        </Link>
      )}
      {!user || list.loading ? <Loading /> : list.items.length === 0 ? (
        <div className="mt-8"><EmptyState icon={<AudioLines className="size-5" />} title="No recordings yet" body="Tap Listen during a meeting with a client. Nyaya Setu keeps every recording here." /></div>
      ) : (
        <ul className="mt-6 divide-y rounded-xl border bg-card">
          {list.items.map((c) => {
            const chip = statusChip(c.status, c.expand?.matter?.name);
            return (
              <li key={c.id}>
                <Link href={`/conversations/${c.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium">{rowTitle(c)}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground nums">{dateTime(c.created)}<span aria-hidden className="mx-1.5">·</span>{lengthLabel(recordingSeconds(c))}</span>
                  </span>
                  <Pill tone={chip.tone} className="max-w-[45%] shrink-0 truncate">{chip.label}</Pill>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}

export function TrashView() {
  const user = useUser();
  const router = useRouter();
  const [since] = React.useState(() => Date.now());
  const now = useNow(60_000);
  const list = useLiveList<Row>('conversations', { filter: user ? trashFilter(user.id, since) : '', sort: '-discarded_at', enabled: !!user });
  const [gone, setGone] = React.useState<Set<string>>(() => new Set());
  const [busy, setBusy] = React.useState<string | null>(null);
  // The window closes while the page is open too: a row leaves when it can no longer be restored.
  const rows = list.items.filter((c) => !gone.has(c.id) && isRestorable(c.discarded_at, now));

  const restore = async (id: string) => {
    setBusy(id);
    try {
      await restoreConversation(id);
      setGone((g) => new Set(g).add(id));
      toast.success('Recording restored', { action: { label: 'Open', onClick: () => router.push(`/conversations/${id}`) } });
    } catch (e: any) {
      toast.error(e?.message || 'The recording was not restored');
    } finally { setBusy(null); }
  };

  return (
    <Shell back={{ href: '/conversations', label: RECORDINGS_TITLE }} title={TRASH_TITLE}>
      <p className="mt-2 text-[14px] text-muted-foreground">Recordings you discarded in the last 24 hours. Restore one to send it to Nyaya Setu or file it.</p>
      {!user || list.loading ? <Loading /> : rows.length === 0 ? (
        <div className="mt-8"><EmptyState icon={<Trash2 className="size-5" />} title="Nothing here" body="Recordings you discard stay here for 24 hours." /></div>
      ) : (
        <ul className="mt-6 divide-y rounded-xl border bg-card">
          {rows.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px]">{firstLine(c.segments)}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground nums">
                  {dateTime(c.created)}<span aria-hidden className="mx-1.5">·</span>{lengthLabel(recordingSeconds(c))}<span aria-hidden className="mx-1.5">·</span>{restoreLabel(restoreHoursLeft(c.discarded_at, now))}
                </span>
              </span>
              <Btn className="h-8 shrink-0" onClick={() => restore(c.id)} disabled={busy === c.id} aria-label={`Restore the recording from ${dateTime(c.created)}`}>
                {busy === c.id ? <Loader2 className="animate-spin" /> : <RotateCcw />}Restore
              </Btn>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

/** Next to Listen (Today) and in menus: Recordings, with how many are ready to file. */
export function RecordingsLink({ className }: { className?: string }) {
  const user = useUser();
  const ready = useLiveList<Row>('conversations', { filter: user ? readyFilter(user.id) : '', enabled: !!user, limit: 50 });
  const n = ready.items.length;
  return (
    <Link href="/conversations" aria-label={n ? `Recordings, ${n} ready to file` : 'Recordings'}
      className={className || 'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13.5px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground'}>
      Recordings
      {n > 0 && <span className="rounded-full bg-judgment-soft px-1.5 py-px text-[11px] font-semibold text-judgment nums">{n}</span>}
    </Link>
  );
}

/** Today "Needs you": each of my recordings that is ready to file. Nothing when there are none. */
export function ReadyRecordings() {
  const user = useUser();
  const ready = useLiveList<Row>('conversations', { filter: user ? readyFilter(user.id) : '', sort: '-created', enabled: !!user, limit: 20 });
  if (!ready.items.length) return null;
  return (
    <section aria-labelledby="today-needs-you" className="min-w-0">
      <SectionTitle className="pb-3"><span id="today-needs-you">Needs you</span></SectionTitle>
      <ul className="divide-y rounded-xl border bg-card">
        {ready.items.map((c) => (
          <li key={c.id}>
            <Link href={`/conversations/${c.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
              <AudioLines className="size-4 shrink-0 text-judgment" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium">{READY_TO_FILE_TEXT}</span>
                <span className="block truncate text-xs text-muted-foreground">{dateTime(c.created)}<span aria-hidden className="mx-1.5">·</span>{rowTitle(c)}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
