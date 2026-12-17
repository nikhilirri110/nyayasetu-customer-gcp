'use client';
// Intake panel for the new-matter form. Record the client call, or drop
// recordings, emails and documents; Nyaya Setu fills in the form as it listens and
// lists what is still open. The form stays the one place a matter is opened.
import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, AudioLines, Check, ChevronRight, FileText, Loader2, Mic, Paperclip, Square, StickyNote, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { LisaMark } from '@/components/os/ui';
import { osApi, pb } from '@/lib/os/pb';
import { SOURCE_ACCEPT, isSourceFile } from '@/lib/os/file-types';
import type { Draft, DraftFile } from './draft';
import type { IntakeMark } from './fields';
import {
  FIELD_META, SHORT_LABEL, applyIntake, conflictHits, currentValue, intakeFiles, isDefault,
  type Applied, type Directory, type IntakeField, type IntakeItem, type IntakeResult, type Suggestion,
} from './intake';
import { useLiveRecorder } from './use-live-recorder';
import { terms } from '@/lib/os/country';

type Status = 'live' | 'transcribing' | 'reading' | 'ready' | 'failed';
type Item = IntakeItem & { status: Status; error?: string; chunks?: string[]; pending?: number };
type Msg = { role: 'lawyer' | 'lisa'; text: string };

const AUDIO_EXT = /\.(webm|weba|wav|mp3|m4a|mp4|m4v|mov|aac|ogg|oga|opus|flac|amr|3gp|wma|mkv|avi)$/i;
const isAudio = (f: File) => /^(audio|video)\//.test(f.type) || AUDIO_EXT.test(f.name);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const LIVE_REFRESH_CHARS = 450;

async function postForm<T>(path: string, fd: FormData): Promise<T> {
  const res = await fetch(`/api/os${path}`, { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

export function IntakePanel({ open, onClose, d, setD, dir, onJump, onMarks, incoming, onRead }: {
  open: boolean; onClose: () => void; d: Draft; setD: React.Dispatch<React.SetStateAction<Draft>>; dir: Directory;
  onJump: (step: number) => void; onMarks: (m: Record<string, IntakeMark>, steps: number[]) => void;
  /** Files handed over by the Nyaya Setu voice pet. */
  incoming?: { files: File[]; n: number } | null;
  /** Called after Nyaya Setu reads the sources, with a short spoken-style summary. */
  onRead?: (summary: string) => void;
}) {
  const [items, setItems] = React.useState<Item[]>([]);
  const [msgs, setMsgs] = React.useState<Msg[]>([]);
  const [result, setResult] = React.useState<IntakeResult | null>(null);
  const [applied, setApplied] = React.useState<Partial<Record<IntakeField, Applied>>>({});
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [running, setRunning] = React.useState(false);
  const [text, setText] = React.useState('');
  const [answering, setAnswering] = React.useState<string | null>(null);
  const [over, setOver] = React.useState(false);
  const owned = React.useRef<Partial<Record<IntakeField, string>>>({});
  const dRef = React.useRef(d);
  dRef.current = d;
  const lastRun = React.useRef({ sig: '', chars: 0 });
  const liveId = React.useRef<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const onReadRef = React.useRef(onRead);
  onReadRef.current = onRead;
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const endRef = React.useRef<HTMLDivElement>(null);

  const upd = (id: string, p: Partial<Item> | ((i: Item) => Partial<Item>)) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...(typeof p === 'function' ? p(i) : p) } : i)));

  // Names Whisper should spell the way the firm does.
  const hint = () => {
    const names = [currentValue(dRef.current, 'client_name', dir), dRef.current.name, ...(result?.parties.map((p) => p.name) || [])].filter(Boolean);
    return `Legal intake call with a law firm client.${names.length ? ` Names: ${[...new Set(names)].slice(0, 12).join(', ')}.` : ''}`;
  };

  // ── Live recording ───────────────────────────────────────────────────────
  const rec = useLiveRecorder({
    onChunk: (wav, seq, final) => {
      const id = liveId.current;
      if (!id) return;
      if (final) liveId.current = null;
      upd(id, (i) => ({ pending: (i.pending || 0) + 1, status: final ? 'transcribing' : i.status }));
      const fd = new FormData();
      fd.append('audio', wav, `chunk-${seq}.wav`);
      fd.append('live', '1');
      fd.append('hint', hint());
      postForm<{ text: string }>('/intake/transcribe', fd)
        .then((t) => upd(id, (i) => {
          const chunks = [...(i.chunks || [])];
          chunks[seq] = t.text;
          return { chunks, text: chunks.filter(Boolean).join(' ') };
        }))
        .catch((e) => { toast.error('Part of the recording was not transcribed', { description: e.message }); })
        .finally(() => upd(id, (i) => {
          const pending = (i.pending || 1) - 1;
          return { pending, status: pending === 0 && i.status === 'transcribing' ? 'ready' : i.status };
        }));
    },
  });
  React.useEffect(() => { if (rec.error) toast.error(rec.error); }, [rec.error]);

  const startRecording = async () => {
    const id = `rec-${Date.now()}`;
    liveId.current = id;
    const at = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    setItems((p) => [...p, { id, kind: 'recording', name: `Call recording, ${at}`, text: '', status: 'live', chunks: [], pending: 0 }]);
    await rec.start();
  };
  const stopRecording = async () => {
    const id = liveId.current;
    await rec.stop();
    liveId.current = null;
    if (id) upd(id, (i) => ({ seconds: rec.seconds, status: (i.pending || 0) > 0 ? 'transcribing' : 'ready' }));
  };
  // Recording failed to start: drop its empty row.
  React.useEffect(() => {
    if (rec.state === 'idle' && rec.error && liveId.current) {
      const id = liveId.current;
      liveId.current = null;
      setItems((p) => p.filter((i) => i.id !== id));
    }
  }, [rec.state, rec.error]);

  // ── Files ────────────────────────────────────────────────────────────────
  const addFiles = (files: File[]) => {
    const docs: DraftFile[] = [];
    for (const f of files) {
      const id = `f-${f.name}-${f.size}-${f.lastModified}`;
      if (items.some((i) => i.id === id)) continue;
      if (isAudio(f)) {
        setItems((p) => [...p, { id, kind: 'audio', name: f.name, text: '', status: 'transcribing', file: f }]);
        const fd = new FormData();
        fd.append('audio', f, f.name);
        fd.append('hint', hint());
        postForm<{ text: string; duration?: number }>('/intake/transcribe', fd)
          .then((t) => upd(id, { text: t.text, seconds: t.duration, status: 'ready' }))
          .catch((e) => upd(id, { status: 'failed', error: e.message }));
      } else if (isSourceFile(f.name) && f.size <= 50 * 1024 * 1024) {
        setItems((p) => [...p, { id, kind: 'document', name: f.name, text: '', status: 'reading', file: f }]);
        const fd = new FormData();
        fd.append('file', f, f.name);
        postForm<{ text: string }>('/intake/read', fd)
          .then((t) => upd(id, { text: t.text, status: 'ready' }))
          .catch((e) => upd(id, { status: 'failed', error: e.message }));
        // The document itself joins the matter record when it opens.
        docs.push({ key: `intake-doc:${f.name}:${f.size}:${f.lastModified}`, file: f, path: f.name, folder: /\.(eml|msg)$/i.test(f.name) ? 'correspondence' : 'uploads' });
      } else {
        toast.error(`${f.name} was not added`, { description: 'Use a recording, or a PDF, Word, email, text or image file up to 50 MB.' });
      }
    }
    if (docs.length) setD((p) => ({ ...p, files: [...p.files, ...docs.filter((x) => !p.files.some((y) => y.key === x.key))] }));
  };
  const addRef = React.useRef(addFiles);
  addRef.current = addFiles;
  React.useEffect(() => { if (incoming?.files.length) addRef.current(incoming.files); }, [incoming?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = (it: Item) => {
    setItems((p) => p.filter((i) => i.id !== it.id));
    if (it.file && it.kind === 'document') setD((p) => ({ ...p, files: p.files.filter((f) => f.file !== it.file) }));
  };

  // ── Nyaya Setu reads everything ────────────────────────────────────────────────
  const run = React.useCallback(async (conversation: Msg[], asked: boolean) => {
    const usable = items.filter((i) => (i.status === 'ready' || i.status === 'live') && i.text.trim());
    const chars = usable.reduce((n, i) => n + i.text.length, 0);
    lastRun.current = { sig: usable.map((i) => `${i.id}:${i.text.length}`).join('|'), chars };
    setRunning(true);
    try {
      const cur = dRef.current;
      // Only what someone actually entered: starting values are not facts about this case.
      const draft = Object.fromEntries((Object.keys(FIELD_META) as IntakeField[]).filter((f) => !isDefault(cur, f, dir)).map((f) => [f, currentValue(cur, f, dir)]));
      const r = await osApi<IntakeResult>('/intake', {
        method: 'POST',
        json: {
          sources: usable.map((i) => ({ kind: i.kind === 'recording' || i.kind === 'audio' ? 'Call or recording transcript' : 'Document', name: i.name, text: i.text })),
          messages: conversation, draft, client_id: cur.clientMode === 'existing' && cur.clientId ? cur.clientId : undefined,
        },
      });
      const a = applyIntake(dRef.current, r, dir, owned.current);
      owned.current = a.owned;
      setD(a.draft);
      if (onReadRef.current && (a.applied.length || r.questions.length)) {
        const filled = a.applied.map((x) => `${FIELD_META[x.field]?.label || x.field} = ${x.shown}`).join('; ');
        const qs = r.questions.slice(0, 2).map((q) => q.question).join(' ');
        onReadRef.current(`Nyaya Setu read the intake sources.${filled ? ` Filled ${filled}.` : ''}${qs ? ` Open questions: ${qs}` : ''}`);
      }
      setResult(r);
      setApplied((prev) => ({ ...prev, ...Object.fromEntries(a.applied.map((x) => [x.field, x])) }));
      setSuggestions(a.suggestions);
      if (asked && r.reply) setMsgs((m) => [...m, { role: 'lisa', text: r.reply }]);
    } catch (e: any) {
      toast.error('Nyaya Setu could not read the intake', { description: e.message });
      if (asked) setMsgs((m) => [...m, { role: 'lisa', text: 'I could not read that just now. Try again in a moment.' }]);
    } finally {
      setRunning(false);
    }
  }, [items, dir, setD]);

  // Read again when something new is ready, and every few sentences during a call.
  React.useEffect(() => {
    if (running) return;
    const busy = items.some((i) => i.status === 'transcribing' || i.status === 'reading');
    const live = items.find((i) => i.status === 'live');
    const usable = items.filter((i) => (i.status === 'ready' || i.status === 'live') && i.text.trim());
    const sig = usable.map((i) => `${i.id}:${i.text.length}`).join('|');
    const chars = usable.reduce((n, i) => n + i.text.length, 0);
    if (!usable.length || sig === lastRun.current.sig) return;
    if (busy && !live) return;
    if (live && chars - lastRun.current.chars < LIVE_REFRESH_CHARS) return;
    const t = setTimeout(() => void run(msgs, false), 900);
    return () => clearTimeout(t);
  }, [items, running, run, msgs]);

  const send = () => {
    const t = text.trim();
    if (!t || running) return;
    const m: Msg = { role: 'lawyer', text: answering ? `${answering} ${t}` : t };
    const next = [...msgs, m];
    setMsgs(next);
    setText('');
    setAnswering(null);
    void run(next, true);
  };

  // The transcript and Nyaya Setu's summary go into the matter record with the documents.
  const notes = msgs.filter((m) => m.role === 'lawyer').map((m) => m.text);
  const readyText = items.filter((i) => i.status === 'ready').map((i) => `${i.id}:${i.text.length}`).join('|');
  React.useEffect(() => {
    const files = intakeFiles(items.filter((i) => i.status === 'ready'), result, notes, new Date());
    setD((p) => ({ ...p, files: [...p.files.filter((f) => f.origin !== 'intake'), ...files] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyText, result, notes.length]);

  // Markers on the form for fields that still hold what Nyaya Setu entered.
  React.useEffect(() => {
    const marks: Record<string, IntakeMark> = {};
    const steps = new Set<number>();
    for (const a of Object.values(applied)) {
      if (!a || owned.current[a.field] !== currentValue(d, a.field, dir) || !currentValue(d, a.field, dir)) continue;
      marks[FIELD_META[a.field].label] = { quote: a.quote, source: a.source, confidence: a.confidence };
      steps.add(a.step);
    }
    onMarks(marks, [...steps]);
  }, [applied, d, dir, onMarks]);

  React.useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [msgs.length]);

  const filled = (Object.values(applied).filter(Boolean) as Applied[])
    .filter((a) => owned.current[a.field] === currentValue(d, a.field, dir) && currentValue(d, a.field, dir))
    .sort((a, b) => a.step - b.step);
  const conflicts = conflictHits(result, dir, d.clientMode === 'existing' ? d.clientId : '');
  const live = items.find((i) => i.status === 'live');
  const empty = !items.length && !msgs.length;

  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setOver(false); addFiles(Array.from(e.dataTransfer.files)); };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ x: 24, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 24, opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }}
          aria-label="Intake" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={onDrop}
          className="elev-3 fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l bg-card sm:w-[400px]">
          {/* Header */}
          <div className="flex items-center gap-2.5 border-b px-4 py-3">
            <LisaMark state={running ? 'running' : undefined} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-5">Intake</p>
              <p className="truncate text-xs text-muted-foreground">{running ? 'Nyaya Setu is reading…' : 'Nyaya Setu fills in the form. You confirm it.'}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close intake" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" /></button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {/* Capture */}
            <section className="space-y-3 px-4 pt-4">
              {rec.state === 'recording' || rec.state === 'starting' ? (
                <div className="rounded-xl border bg-card p-3">
                  <div className="flex items-center gap-3">
                    <span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-blocked/60" /><span className="relative inline-flex size-2.5 rounded-full bg-blocked" /></span>
                    <span className="text-sm font-medium">{rec.state === 'starting' ? 'Starting…' : 'Recording'}</span>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">{clock(rec.seconds)}</span>
                    <Level level={rec.level} />
                    <button type="button" onClick={stopRecording} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-[13px] font-medium hover:bg-muted">
                      <Square className="size-3 fill-current" />Stop
                    </button>
                  </div>
                  <p className="mt-3 line-clamp-4 min-h-10 text-[13px] leading-relaxed text-muted-foreground">
                    {live?.text ? `…${live.text.slice(-320)}` : <span className="italic">Listening. Text appears after each pause.</span>}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={startRecording} className="flex h-20 flex-col items-center justify-center gap-1.5 rounded-xl border bg-card text-sm font-medium transition-colors hover:border-primary/40 hover:bg-primary/[0.03]">
                    <Mic className="size-5 text-primary" />Record a call
                  </button>
                  <button type="button" onClick={() => fileRef.current?.click()} className="flex h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed bg-card text-sm font-medium transition-colors hover:border-primary/40 hover:bg-primary/[0.03]">
                    <Paperclip className="size-5 text-muted-foreground" />Add files
                  </button>
                </div>
              )}
              <input ref={fileRef} type="file" multiple hidden accept={`audio/*,video/*,${SOURCE_ACCEPT}`} onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
              {rec.state === 'idle' && empty && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Recordings, voicemails, emails, engagement letters, complaints or notes. Audio is transcribed on this machine and not kept. Tell everyone on a call that it is being recorded.
                </p>
              )}

              {items.length > 0 && (
                <ul className="divide-y rounded-xl border bg-card">
                  {items.map((i) => (
                    <li key={i.id} className="flex items-center gap-2.5 px-3 py-2">
                      {i.kind === 'document' ? <FileText className="size-4 shrink-0 text-muted-foreground" /> : i.kind === 'note' ? <StickyNote className="size-4 shrink-0 text-muted-foreground" /> : <AudioLines className="size-4 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px]">{i.name}</span>
                        <span className={cn('block truncate text-xs', i.status === 'failed' ? 'text-blocked' : 'text-muted-foreground')}>
                          {i.status === 'live' ? 'Recording' : i.status === 'transcribing' ? (i.kind === 'audio' ? 'Transcribing. Long recordings take a few minutes.' : 'Finishing the transcript') : i.status === 'reading' ? 'Reading' : i.status === 'failed' ? i.error : i.kind === 'document' ? `Read. Added to the ${terms().matter} documents` : `${i.seconds ? `${clock(Math.round(i.seconds))} · ` : ''}${i.text ? `${i.text.split(/\s+/).length} words` : 'No speech found'}`}
                        </span>
                      </span>
                      {i.status === 'ready' ? <Check className="size-3.5 shrink-0 text-ok" /> : i.status === 'failed' ? <TriangleAlert className="size-3.5 shrink-0 text-blocked" /> : i.status !== 'live' ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" /> : null}
                      {i.status !== 'live' && <button type="button" onClick={() => remove(i)} aria-label={`Remove ${i.name}`} className="rounded p-0.5 text-muted-foreground/70 hover:bg-muted hover:text-foreground"><X className="size-3.5" /></button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* What Nyaya Setu found */}
            {result && (
              <section className="space-y-5 px-4 pt-5">
                {result.summary && <p className="text-[13px] leading-relaxed">{result.summary}</p>}

                {conflicts.map((c) => (
                  <div key={c.party.name} className="flex gap-2 rounded-lg bg-judgment-soft px-3 py-2 text-xs leading-relaxed text-foreground">
                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-judgment" />
                    <span><span className="font-medium">Run a conflict check.</span> {c.party.name} ({c.party.role}) matches {c.client.name}, an existing client.</span>
                  </div>
                ))}

                {filled.length > 0 && (
                  <div>
                    <Heading>Filled in the form</Heading>
                    <ul className="mt-1.5">
                      {filled.map((a) => (
                        <li key={a.field}>
                          <button type="button" onClick={() => onJump(a.step)} title={a.quote ? `“${a.quote}”${a.source ? `  ${a.source}` : ''}` : undefined}
                            className="group grid w-full grid-cols-[112px_1fr_auto] items-baseline gap-2 rounded-md px-1.5 py-1 text-left text-[13px] hover:bg-muted/60">
                            <span className="truncate text-xs text-muted-foreground">{SHORT_LABEL[a.field] || FIELD_META[a.field].label}</span>
                            <span className="truncate">{a.shown}</span>
                            {a.confidence === 'low' ? <span className="text-xs text-judgment">check</span> : <ChevronRight className="size-3 text-muted-foreground/0 group-hover:text-muted-foreground" />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {suggestions.length > 0 && (
                  <div>
                    <Heading>You entered something different</Heading>
                    <ul className="mt-1.5 space-y-1.5">
                      {suggestions.map((s) => (
                        <li key={s.field} className="flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs">
                          <span className="min-w-0 flex-1"><span className="text-muted-foreground">{SHORT_LABEL[s.field] || FIELD_META[s.field].label}: </span>Nyaya Setu heard <span className="font-medium">{s.shown}</span></span>
                          <button type="button" className="shrink-0 rounded-md border px-2 py-1 font-medium hover:bg-muted"
                            onClick={() => { setD((p) => ({ ...p, ...s.patch })); owned.current[s.field] = currentValue({ ...dRef.current, ...s.patch }, s.field, dir); setApplied((p) => ({ ...p, [s.field]: s })); setSuggestions((x) => x.filter((y) => y.field !== s.field)); }}>
                            Use
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.dates.length > 0 && (
                  <div>
                    <Heading>Dates</Heading>
                    <ul className="mt-1.5 space-y-1">
                      {result.dates.map((x, k) => (
                        <li key={k} className="flex items-baseline gap-2 text-[13px]">
                          <span className={cn('size-1.5 shrink-0 translate-y-[-1px] rounded-full', x.deadline ? 'bg-judgment' : 'bg-muted-foreground/40')} />
                          <span className="min-w-0 flex-1">{x.what}</span>
                          <span className={cn('shrink-0 text-xs', x.deadline ? 'font-medium text-judgment' : 'text-muted-foreground')}>{x.date}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.questions.length > 0 && (
                  <div>
                    <Heading>Still to ask</Heading>
                    <ul className="mt-1.5 space-y-1">
                      {result.questions.map((q) => (
                        <li key={q.question}>
                          <button type="button" onClick={() => { setAnswering(q.question); inputRef.current?.focus(); }}
                            className={cn('w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/60', answering === q.question && 'bg-muted/60')}>
                            <span className="block text-[13px] leading-snug">{q.question}</span>
                            <span className="block text-xs text-muted-foreground">{q.why}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {/* Conversation */}
            {msgs.length > 0 && (
              <section className="space-y-2.5 px-4 pt-5">
                {msgs.map((m, k) => (
                  <div key={k} className={cn('max-w-[88%] text-[13px] leading-relaxed', m.role === 'lawyer' ? 'ml-auto rounded-2xl rounded-br-md bg-muted px-3 py-2' : 'flex gap-2')}>
                    {m.role === 'lisa' && <LisaMark className="mt-0.5 size-4" />}
                    <span>{m.text}</span>
                  </div>
                ))}
              </section>
            )}
            <div ref={endRef} className="h-4" />
          </div>

          {/* Composer */}
          <div className="border-t p-3">
            {answering && (
              <div className="mb-2 flex items-start gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1 truncate">Answering: {answering}</span>
                <button type="button" onClick={() => setAnswering(null)} aria-label="Cancel" className="hover:text-foreground"><X className="size-3" /></button>
              </div>
            )}
            <div className="flex items-end gap-2 rounded-xl border bg-card px-3 py-2 focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10">
              <textarea ref={inputRef} rows={1} value={text} onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                placeholder={answering ? 'Type the answer' : 'Add a note or ask Nyaya Setu'}
                className="field-sizing-content max-h-32 min-h-6 flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground/70" />
              <button type="button" onClick={send} disabled={!text.trim() || running} aria-label="Send"
                className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition-opacity disabled:opacity-30">
                {running ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowUp className="size-4" />}
              </button>
            </div>
          </div>

          {over && (
            <div className="pointer-events-none absolute inset-2 grid place-items-center rounded-2xl border-2 border-dashed border-primary/50 bg-background/90 text-sm font-medium">
              Drop recordings or documents
            </div>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <p className="px-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{children}</p>;
}

function Level({ level }: { level: number }) {
  return (
    <span className="flex h-4 items-center gap-[3px]" aria-hidden>
      {[0.5, 0.8, 1, 0.8, 0.5].map((w, k) => (
        <span key={k} className="w-[3px] rounded-full bg-blocked/70 transition-[height] duration-100" style={{ height: `${Math.max(3, Math.min(16, level * 16 * w + 3))}px` }} />
      ))}
    </span>
  );
}

