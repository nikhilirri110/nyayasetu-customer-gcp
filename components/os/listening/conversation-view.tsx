'use client';
// One conversation from listening mode, through its life: the live transcript
// while recording, Nyaya Setu reading it (a progress bar at the top), then "Nyaya Setu is
// done" with the summary and "Add to <matter>" or a pre-filled new matter, and
// once filed what is still missing. The next action is always in the frosted
// bar pinned to the bottom, with "What did I miss?" next to it.
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, ChevronLeft, Loader2, RotateCcw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveRecord, useNow } from '@/lib/os/hooks';
import { STUCK_TEXT, stuckState } from '@/lib/os/conversation-stuck';
import { dateTime, dedash } from '@/lib/os/format';
import type { MatterRecord } from '@/lib/os/types';
import { MATCH_THRESHOLD, type ConversationExtraction } from '@/lib/os/types-pilot';
import { EmptyState, LisaMark, Panel, Pill, SectionTitle } from '@/components/os/ui';
import { LisaMarkdown } from '@/components/os/lisa-markdown';
import { Btn } from '@/components/os/matter/bits';
import { discardConversation, processConversation, restoreConversation } from './api';
import { useListening } from './listening-provider';
import { Transcript } from './transcript';
import { Candidates, MatchCard, NewMatterFromConversation, matterTitle, type PrimaryAction } from './file-conversation';
import { GapsPanel } from './gaps-panel';
import { ConsentBanner, RecordingControls, UploadNote } from './recording-bar';
import { ProgressTop } from './progress-top';
import { Dock, MissButton } from './dock';
import { MissedSheet } from './missed-sheet';
import { DiscardConfirm } from './stop-dialog';
import { isRestorable, restoreHoursLeft, restoreLabel } from './restore';
import type { ListeningConversation } from './types';
import { terms } from '@/lib/os/country';

export const STATUS_TEXT: Record<ListeningConversation['status'], { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' }> = {
  recording: { label: 'Listening', tone: 'blocked' },
  processing: { label: 'Nyaya Setu is working', tone: 'run' },
  ready: { label: 'Ready to file', tone: 'judgment' },
  filed: { label: 'Filed', tone: 'ok' },
  failed: { label: 'Failed', tone: 'blocked' },
  discarded: { label: 'Discarded', tone: 'muted' },
};

export const DONE_TITLE = 'Nyaya Setu is done';
export const doneBody = (matterName?: string | null) => (matterName ? `Review what it found, then add it to ${matterName}.` : `Review what it found, then open the ${terms().matter}.`);

function Skeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
      <div className="h-4 w-full animate-pulse rounded bg-muted" />
      <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
    </div>
  );
}

function Banner({ title, body, tone = 'ok' }: { title: React.ReactNode; body?: React.ReactNode; tone?: 'ok' | 'blocked' }) {
  return (
    <div role="status" className={tone === 'ok' ? 'mt-6 rounded-2xl border border-ok/25 bg-ok/[0.06] px-4 py-3.5' : 'mt-6 rounded-2xl border border-blocked/25 bg-blocked-soft px-4 py-3.5'}>
      <p className="flex items-center gap-2 text-[15px] font-medium">
        {tone === 'ok' ? <Check className="size-4 text-ok" aria-hidden /> : <LisaMark className="size-4" />}{title}
      </p>
      {body && <div className="mt-0.5 pl-6 text-[13.5px] text-muted-foreground">{body}</div>}
    </div>
  );
}

export function ConversationView({ id }: { id: string }) {
  const { record: c, loading, error } = useLiveRecord<ListeningConversation>('conversations', id);
  const listening = useListening();
  const router = useRouter();
  const [rejected, setRejected] = React.useState(false);
  const [filedTo, setFiledTo] = React.useState<string | null>(null);
  const [retrying, setRetrying] = React.useState(false);
  const [action, setAction] = React.useState<PrimaryAction | null>(null);
  const [missOpen, setMissOpen] = React.useState(false);
  const [discardAsk, setDiscardAsk] = React.useState(false);
  const [busy, setBusy] = React.useState<null | 'discard' | 'restore'>(null);
  const [consent, setConsent] = React.useState(true);
  const now = useNow(15_000);

  const ex = (c?.extraction || null) as ConversationExtraction | null;
  const match = c?.match && c.match.score >= MATCH_THRESHOLD ? c.match : null;
  // Started inside a matter: that matter is the proposal; otherwise Nyaya Setu's match, if strong enough.
  const proposal = !c || rejected ? null : c.matter ? { matter: c.matter, score: 1, reasons: [] } : match;
  const status = c ? (filedTo && c.status !== 'filed' ? 'filed' : c.status) : null;
  const matterId = filedTo || c?.matter || '';
  const { record: proposed } = useLiveRecord<MatterRecord>('matters', status === 'ready' ? proposal?.matter || null : null);
  const { record: filedMatter } = useLiveRecord<MatterRecord>('matters', status === 'filed' ? matterId || null : null);

  const here = !!listening && listening.conversationId === id;
  const phase = here ? listening!.phase : 'idle';
  const recordingHere = here && phase !== 'idle';
  // The controls live in this page's bottom bar while it is on screen.
  const setDocked = listening?.setDocked;
  const dockable = here && !!c;
  React.useEffect(() => {
    if (!dockable || !setDocked) return;
    setDocked(true);
    return () => setDocked(false);
  }, [dockable, setDocked]);

  if (loading) return <Page><Skeleton /></Page>;
  if (!c || error || !status) return <Page><EmptyState title="This conversation is not available" body={`It may belong to a ${terms().matter} you are not on.`} /></Page>;

  const st = STATUS_TEXT[status] || STATUS_TEXT.processing;
  const retry = async () => {
    setRetrying(true);
    try { await processConversation(id); } catch (e: any) { toast.error(e?.message || 'Nyaya Setu could not start'); } finally { setRetrying(false); }
  };
  const discard = async () => {
    setBusy('discard');
    try { await discardConversation(id); setDiscardAsk(false); toast('Moved to Recently discarded'); }
    catch (e: any) { toast.error('The recording was not discarded', { description: e?.message }); }
    finally { setBusy(null); }
  };
  const restore = async () => {
    setBusy('restore');
    try { await restoreConversation(id); toast.success('Recording restored'); }
    catch (e: any) { toast.error(e?.message || 'The recording was not restored'); }
    finally { setBusy(null); }
  };
  const notNow = () => { if (window.history.length > 1) router.back(); else router.push('/conversations'); };

  // Recording on this browser (or paused here) is never "stuck": the recorder owns it.
  const stuck = recordingHere ? null : stuckState(c, now);
  // A recording that was discarded and restored comes back as `recording`, waiting for Send to Nyaya Setu.
  const restoredRecording = status === 'recording' && !recordingHere && !!(c.discarded_at || c.prev_status);
  const sendingHere = here && phase === 'saving';
  const local = sendingHere && listening!.ending === 'send' ? listening!.queue : null;
  const canDiscard = status === 'ready' || status === 'failed';
  const canMiss = status === 'recording' || status === 'ready';

  let dock: React.ReactNode = null;
  if (recordingHere && !sendingHere) {
    dock = (
      <Dock>
        {consent && <ConsentBanner onDismiss={() => setConsent(false)} />}
        <div className="flex items-center px-0.5">
          <RecordingControls phase={phase} seconds={listening!.seconds} level={listening!.level}
            onPause={listening!.pause} onResume={listening!.resume} onStop={listening!.requestStop} />
        </div>
        <UploadNote queue={listening!.queue} className="pl-[22px]" />
        <MissButton onClick={() => setMissOpen(true)} className="w-full border border-foreground/[0.08]" />
      </Dock>
    );
  } else if (sendingHere && listening!.ending === 'discard') {
    dock = <Dock><p role="status" className="flex items-center gap-2 px-1 py-1 text-sm"><Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />Moving to Recently discarded</p></Dock>;
  } else if (status === 'recording' && !sendingHere) {
    dock = (
      <Dock className="flex items-center gap-2 space-y-0">
        <MissButton onClick={() => setMissOpen(true)} />
        {restoredRecording && (
          <Btn variant="primary" className="ml-auto h-9 px-4" onClick={retry} disabled={retrying}>{retrying ? <Loader2 className="animate-spin" /> : <Send />}Send to Nyaya Setu</Btn>
        )}
      </Dock>
    );
  } else if (status === 'ready') {
    dock = (
      <Dock className="flex flex-wrap items-center gap-2 space-y-0">
        <MissButton onClick={() => setMissOpen(true)} className="max-sm:px-2" />
        <span className="ml-auto flex items-center gap-1.5">
          <Btn variant="ghost" className="h-9" onClick={notNow}>Not now</Btn>
          <Btn variant="primary" className="h-9 max-w-[16rem] px-4" onClick={() => action?.run()} disabled={!action || action.busy}>
            {action?.busy ? <Loader2 className="animate-spin" /> : <Check />}<span className="truncate">{action?.label || `Open ${terms().matter}`}</span>
          </Btn>
        </span>
      </Dock>
    );
  } else if (status === 'filed' && matterId) {
    dock = (
      <Dock className="flex items-center justify-end gap-2 space-y-0">
        <Link href={`/matters/${matterId}`} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[13px] font-medium text-primary-foreground hover:bg-primary/90">
          Open {terms().matter}<ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </Dock>
    );
  } else if (status === 'failed') {
    dock = (
      <Dock className="flex items-center justify-end gap-2 space-y-0">
        <Btn variant="primary" className="h-9 px-4" onClick={retry} disabled={retrying}>{retrying ? <Loader2 className="animate-spin" /> : <RotateCcw />}Try again</Btn>
      </Dock>
    );
  }

  return (
    <Page dock={dock}>
      <ProgressTop conversation={{ status, progress: c.progress }} local={local} />
      <header>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <span>{dateTime(c.created)}</span>
          {c.languages?.length ? <><span aria-hidden>·</span><span>{c.languages.join(', ')}</span></> : null}
          <Pill tone={st.tone === 'muted' ? 'muted' : st.tone}>{st.label}</Pill>
          {canDiscard && (
            <button type="button" onClick={() => setDiscardAsk(true)} className="ml-auto rounded-md px-2 py-1 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground">Discard</button>
          )}
        </div>
        <h1 className="mt-2 font-serif text-[28px] leading-[1.15] tracking-[-0.015em] sm:text-[32px]">Conversation</h1>
        {matterId && status !== 'filed' && <MatterLine id={matterId} />}
      </header>

      {status === 'ready' && <Banner title={DONE_TITLE} body={doneBody(proposal ? proposed?.name || proposal.name : null)} />}
      {status === 'filed' && (
        <Banner title={<>Filed to {filedMatter ? matterTitle(filedMatter) : `the ${terms().matter}`}</>} body="What is still missing is below. Nyaya Setu can call the client for it." />
      )}

      {stuck && status === c.status && (
        <Panel className="mt-6 p-5">
          <p role="status" className="text-sm font-medium">{STUCK_TEXT[stuck].title}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{STUCK_TEXT[stuck].body}</p>
          <Btn className="mt-3" variant="primary" onClick={retry} disabled={retrying}>{retrying && <Loader2 className="animate-spin" />}Stop and process</Btn>
        </Panel>
      )}

      {status === 'recording' && !stuck && !sendingHere && (
        <p className="mt-6 flex items-center gap-2 text-[13px] text-muted-foreground">
          <LisaMark className="size-4" />
          {recordingHere ? 'Nyaya Setu is listening and will not speak. Tap Stop when the conversation ends.'
            : restoredRecording ? 'This recording was stopped before it was sent. Send it to Nyaya Setu to read it.'
              : 'This conversation is being recorded on another device.'}
        </p>
      )}

      {status === 'processing' && !stuck && <div className="mt-6"><Skeleton /></div>}

      {status === 'failed' && (
        <Banner tone="blocked" title="Nyaya Setu could not finish reading this conversation"
          body={<>{c.error && <span className="block">{dedash(c.error)}</span>}<span className="block">The recording and transcript are kept. Try again to have Nyaya Setu read it.</span></>} />
      )}

      {(status === 'ready' || status === 'filed') && c.summary && (
        <section className="mt-8">
          <SectionTitle>Summary</SectionTitle>
          <div className="text-[14.5px] leading-relaxed"><LisaMarkdown content={dedash(c.summary)} /></div>
          {!!ex?.facts?.length && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-[14px] leading-relaxed">
              {ex.facts.slice(0, 8).map((f) => <li key={f}>{dedash(f)}</li>)}
            </ul>
          )}
        </section>
      )}

      {status === 'discarded' && (
        <Panel className="mt-6 p-5">
          <p className="text-sm font-medium">You discarded this recording</p>
          {isRestorable(c.discarded_at, now) ? (
            <>
              <p className="mt-1 text-[13px] text-muted-foreground">It is in Recently discarded. {restoreLabel(restoreHoursLeft(c.discarded_at, now))}.</p>
              <Btn className="mt-3" onClick={restore} disabled={busy === 'restore'}>{busy === 'restore' ? <Loader2 className="animate-spin" /> : <RotateCcw />}Restore</Btn>
            </>
          ) : (
            <p className="mt-1 text-[13px] text-muted-foreground">The recording and transcript are kept.</p>
          )}
        </Panel>
      )}

      {status === 'ready' && (
        <div className="mt-8 space-y-4">
          {proposal ? (
            <MatchCard conversationId={id} match={proposal} started={!!c.matter} onFiled={setFiledTo} onReject={() => setRejected(true)} bindAction={setAction} />
          ) : (
            <>
              {!rejected && !!ex?.candidates?.length && <Candidates conversationId={id} candidates={ex.candidates} onFiled={setFiledTo} />}
              <NewMatterFromConversation conversationId={id} extraction={ex} onFiled={setFiledTo} bindAction={setAction} />
            </>
          )}
        </div>
      )}

      {status === 'filed' && matterId && (
        <div className="mt-8">
          {c.gaps ? <GapsPanel conversationId={id} gaps={c.gaps} matterId={matterId} defaultPhone={ex?.client_phone} /> : <Skeleton />}
        </div>
      )}

      <section className="mt-10">
        <SectionTitle>{status === 'recording' ? 'Live transcript' : 'Transcript'}</SectionTitle>
        <Transcript conversation={c} live={status === 'recording'} editable={status !== 'discarded'} />
      </section>

      {canMiss && <MissedSheet conversationId={id} stored={c.suggestions} open={missOpen} onOpenChange={setMissOpen} />}
      {canDiscard && <DiscardConfirm open={discardAsk} busy={busy === 'discard'} onCancel={() => setDiscardAsk(false)} onDiscard={() => void discard()} />}
    </Page>
  );
}

function MatterLine({ id }: { id: string }) {
  const { record: m } = useLiveRecord<MatterRecord>('matters', id);
  if (!m) return null;
  return (
    <p className="mt-2 text-[14px] text-muted-foreground">
      For{' '}
      <Link href={`/matters/${id}`} className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">{matterTitle(m)}</Link>
    </p>
  );
}

function Page({ children, dock }: { children: React.ReactNode; dock?: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-[860px] flex-col px-5 pt-8 pb-4 md:min-h-dvh md:px-10 md:pt-12">
      <div>
        <Link href="/conversations" className="-ml-1 mb-3 inline-flex h-8 items-center gap-1 rounded-md px-1 text-[13px] text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden />Recordings</Link>
        {children}
      </div>
      {dock ?? <div className="pb-24" />}
    </div>
  );
}
