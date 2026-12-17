'use client';
// Listening mode (India pilot 2.1). One tap starts a conversation record and the
// microphone; the recording keeps going while the lawyer moves around the app.
// Each piece is sent in order and transcribed with speakers on the server.
// Stop asks first: Send to Nyaya Setu sends the remaining pieces and asks Nyaya Setu to read
// the whole conversation; Discard moves it to Recently discarded (restorable
// for 24 hours, nothing deleted). Nyaya Setu does not respond while listening.
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useLiveRecorder } from '@/components/os/onboarding/use-live-recorder';
import { createConversation, discardConversation, processConversation, restoreConversation, uploadAudio } from './api';
import { RecordingBar } from './recording-bar';
import { StopDialog, type StopAsk } from './stop-dialog';
import type { UploadQueue } from './progress';

export type ListeningPhase = 'idle' | 'starting' | 'recording' | 'paused' | 'saving';

export interface ListeningApi {
  phase: ListeningPhase;
  /** After Stop: what the lawyer chose, while the last pieces go out. */
  ending: 'send' | 'discard' | null;
  /** The conversation being recorded, once created. */
  conversationId: string | null;
  matter: string | null;
  seconds: number;
  level: number;
  /** Pieces recorded and not yet sent. */
  pending: number;
  /** This browser's upload queue: pieces settled of all recorded, and whether it is online. */
  queue: UploadQueue;
  start: (opts?: { matter?: string }) => Promise<void>;
  pause: () => void;
  resume: () => void;
  /** Opens "Stop listening?" (Send to Nyaya Setu / Discard / Keep recording). */
  requestStop: () => void;
  /** Send to Nyaya Setu: the remaining pieces, then the final reading. */
  send: () => Promise<void>;
  /** Moves the recording to Recently discarded once its pieces are sent. */
  discard: () => Promise<void>;
  /** The conversation page shows the controls in its own bottom bar; the floating bar steps aside. */
  setDocked: (docked: boolean) => void;
}

const Ctx = React.createContext<ListeningApi | null>(null);

/** Null outside the provider (tests, pages outside the shell). */
export const useListening = () => React.useContext(Ctx);

const MAX_SECONDS = 3 * 60 * 60;
const RETRY_MS = [1000, 4000, 10000, 20000];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
const untilOnline = () => new Promise<void>((resolve) => {
  const on = () => { window.removeEventListener('online', on); resolve(); };
  window.addEventListener('online', on);
});

/** Offline time does not use up the retries: a piece waits for the connection, then tries again. */
async function sendWithRetry(id: string, audio: Blob, seq: number, final: boolean) {
  for (let attempt = 0; ; attempt++) {
    if (isOffline()) await untilOnline();
    try { return await uploadAudio(id, audio, seq, final); }
    catch (e) {
      if (attempt >= RETRY_MS.length) throw e;
      await wait(RETRY_MS[attempt]);
    }
  }
}

function useOnline() {
  const [online, setOnline] = React.useState(true);
  React.useEffect(() => {
    const read = () => setOnline(!isOffline());
    read();
    window.addEventListener('online', read);
    window.addEventListener('offline', read);
    return () => { window.removeEventListener('online', read); window.removeEventListener('offline', read); };
  }, []);
  return online;
}

export function ListeningProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [phase, setPhase] = React.useState<ListeningPhase>('idle');
  const [ending, setEnding] = React.useState<'send' | 'discard' | null>(null);
  const [conversationId, setConversationId] = React.useState<string | null>(null);
  const [matter, setMatter] = React.useState<string | null>(null);
  const [counts, setCounts] = React.useState({ total: 0, settled: 0 });
  const [ask, setAsk] = React.useState<StopAsk>(null);
  const [docked, setDocked] = React.useState(false);
  const online = useOnline();
  const idRef = React.useRef<string | null>(null);
  const phaseRef = React.useRef<ListeningPhase>('idle');
  phaseRef.current = phase;
  // Pieces go one after another so the transcript stays in speaking order.
  const chain = React.useRef<Promise<unknown>>(Promise.resolve());

  const rec = useLiveRecorder({
    maxSeconds: MAX_SECONDS,
    onChunk: (audio, seq, final) => {
      const id = idRef.current;
      if (!id) return;
      setCounts((c) => ({ ...c, total: c.total + 1 }));
      chain.current = chain.current
        .then(() => sendWithRetry(id, audio, seq, final))
        .catch((e: any) => {
          toast.error('Part of the conversation was not saved', { description: e?.message });
        })
        .finally(() => setCounts((c) => ({ ...c, settled: c.settled + 1 })));
    },
  });

  React.useEffect(() => {
    if (rec.state === 'recording') setPhase((p) => (p === 'starting' || p === 'paused' ? 'recording' : p));
    if (rec.state === 'paused') setPhase((p) => (p === 'recording' ? 'paused' : p));
  }, [rec.state]);

  const reset = () => {
    idRef.current = null;
    setConversationId(null);
    setMatter(null);
    setCounts({ total: 0, settled: 0 });
    setEnding(null);
    setAsk(null);
    setPhase('idle');
    chain.current = Promise.resolve();
  };

  const start = React.useCallback(async (opts: { matter?: string } = {}) => {
    if (idRef.current) { router.push(`/conversations/${idRef.current}`); return; }
    setPhase('starting');
    let id: string;
    try {
      ({ id } = await createConversation({ mode: 'listening', ...(opts.matter ? { matter: opts.matter } : {}) }));
    } catch (e: any) {
      setPhase('idle');
      toast.error('Could not start listening', { description: e?.message });
      return;
    }
    idRef.current = id;
    setConversationId(id);
    setMatter(opts.matter || null);
    if (!(await rec.start())) {
      // The microphone did not start: set the empty conversation aside (nothing is deleted).
      void discardConversation(id).catch(() => {});
      reset();
      return;
    }
    router.push(`/conversations/${id}`);
  }, [rec, router]);

  React.useEffect(() => { if (rec.error) toast.error(rec.error); }, [rec.error]);

  const requestStop = React.useCallback(() => {
    if (idRef.current && phaseRef.current !== 'saving' && phaseRef.current !== 'starting') setAsk('stop');
  }, []);

  const send = React.useCallback(async () => {
    const id = idRef.current;
    if (!id || phaseRef.current === 'saving') return;
    setAsk(null);
    setEnding('send');
    setPhase('saving');
    // The progress bar lives on the conversation: go there while the last pieces go out.
    router.push(`/conversations/${id}`);
    await rec.stop();
    await chain.current;
    try {
      await processConversation(id);
    } catch (e: any) {
      toast.error('Nyaya Setu could not start reading the conversation', { description: `${e?.message || 'Unknown error'}. Open it and try again.` });
    }
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec, router]);

  const discard = React.useCallback(async () => {
    const id = idRef.current;
    if (!id || phaseRef.current === 'saving') return;
    setAsk(null);
    setEnding('discard');
    setPhase('saving');
    // Every piece still reaches the server, so a restored recording can be sent whole.
    await rec.stop();
    await chain.current;
    try {
      await discardConversation(id);
      toast('Moved to Recently discarded', {
        action: {
          label: 'Undo',
          onClick: () => {
            restoreConversation(id).then(() => toast.success('Recording restored')).catch((e: any) => toast.error(e?.message || 'The recording was not restored'));
          },
        },
      });
    } catch (e: any) {
      toast.error('The recording was not discarded', { description: e?.message });
    }
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec]);

  // Leaving the page would cut the recording off, or lose pieces not sent yet.
  const active = phase !== 'idle';
  React.useEffect(() => {
    if (!active) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [active]);

  const pending = Math.max(0, counts.total - counts.settled);
  const queue = React.useMemo<UploadQueue>(() => ({ sent: counts.settled, total: counts.total, online }), [counts, online]);

  const api: ListeningApi = React.useMemo(() => ({
    phase, ending, conversationId, matter, seconds: rec.seconds, level: rec.level, pending, queue,
    start, requestStop, send, discard, setDocked,
    pause: () => { void rec.pause(); }, resume: () => { void rec.resume(); },
  }), [phase, ending, conversationId, matter, rec, pending, queue, start, requestStop, send, discard]);

  return (
    <Ctx.Provider value={api}>
      {children}
      {active && !docked && <RecordingBar phase={phase} ending={ending} seconds={rec.seconds} level={rec.level} queue={queue} conversationId={conversationId}
        onPause={api.pause} onResume={api.resume} onStop={requestStop} />}
      <StopDialog ask={ask} onAsk={setAsk} onSend={() => void send()} onDiscard={() => void discard()} />
    </Ctx.Provider>
  );
}
