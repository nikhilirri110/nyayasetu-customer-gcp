'use client';
// "Tell Nyaya Setu about it" (India pilot 2.2): the lawyer types or dictates the case
// in a paragraph and Nyaya Setu fills the whole form in one go, with the words each
// value came from. A value the lawyer already typed is never overwritten.
import * as React from 'react';
import Link from 'next/link';
import { Loader2, Mic, Square } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useLiveRecord } from '@/lib/os/hooks';
import { pb } from '@/lib/os/pb';
import type { MatterRecord } from '@/lib/os/types';
import { MATCH_THRESHOLD, type NarrativeResult } from '@/lib/os/types-pilot';
import { narrativeIntake } from '@/components/os/listening/api';
import { matterTitle } from '@/components/os/listening/file-conversation';
import { heardPatch, type Draft } from './draft';
import type { IntakeMark } from './fields';
import { FIELD_META, applyIntake, currentValue, type Applied, type Directory, type IntakeField } from './intake';
import { useLiveRecorder } from './use-live-recorder';

const SOURCE = 'your description';

async function transcribe(wav: Blob, seq: number): Promise<string> {
  const fd = new FormData();
  fd.append('audio', wav, `dictation-${seq}.wav`);
  fd.append('live', '1');
  fd.append('hint', 'A lawyer describing a new case in a few sentences.');
  const res = await fetch('/api/os/intake/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return String(data.text || '');
}

export function NarrativeBox({ d, setD, dir, onMarks, disabled }: {
  d: Draft; setD: React.Dispatch<React.SetStateAction<Draft>>; dir: Directory;
  onMarks: (marks: Record<string, IntakeMark>, steps: number[]) => void; disabled?: boolean;
}) {
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<NarrativeResult | null>(null);
  const [applied, setApplied] = React.useState<Applied[]>([]);
  const owned = React.useRef<Partial<Record<IntakeField, string>>>({});
  const dRef = React.useRef(d);
  dRef.current = d;

  // Dictation: each piece is transcribed and added to the description, in order.
  const pieces = React.useRef<string[]>([]);
  const base = React.useRef('');
  const rec = useLiveRecorder({
    maxSeconds: 10 * 60,
    onChunk: (wav, seq) => {
      transcribe(wav, seq)
        .then((t) => { pieces.current[seq] = t.trim(); setText([base.current, ...pieces.current.filter(Boolean)].filter(Boolean).join(' ')); })
        .catch((e) => toast.error('Part of the dictation was not transcribed', { description: e.message }));
    },
  });
  React.useEffect(() => { if (rec.error) toast.error(rec.error); }, [rec.error]);
  const dictating = rec.state === 'recording' || rec.state === 'starting' || rec.state === 'paused';
  const dictate = async () => {
    if (dictating) { await rec.stop(); return; }
    base.current = text.trim();
    pieces.current = [];
    await rec.start();
  };

  const fill = async () => {
    const t = text.trim();
    if (!t || busy) return;
    if (dictating) await rec.stop();
    setBusy(true);
    try {
      const r = await narrativeIntake(t);
      const a = applyIntake(dRef.current, { ...r, fields: r.fields.map((f) => ({ ...f, source_name: f.source_name || SOURCE })) }, dir, owned.current);
      owned.current = a.owned;
      setD({ ...a.draft, ...heardPatch(a.draft, r) });
      setResult(r);
      setApplied((prev) => [...prev.filter((x) => !a.applied.some((y) => y.field === x.field)), ...a.applied]);
      if (!a.applied.length) toast.message('Nyaya Setu did not find anything new to fill in');
    } catch (e: any) {
      toast.error('Nyaya Setu could not read that', { description: e?.message });
    } finally { setBusy(false); }
  };

  // Marks on the form for values that still hold what Nyaya Setu entered.
  React.useEffect(() => {
    const marks: Record<string, IntakeMark> = {};
    const steps = new Set<number>();
    for (const a of applied) {
      const cur = currentValue(d, a.field, dir);
      if (!cur || owned.current[a.field] !== cur) continue;
      marks[FIELD_META[a.field].label] = { quote: a.quote, source: a.source || SOURCE, confidence: a.confidence };
      steps.add(a.step);
    }
    onMarks(marks, [...steps]);
  }, [applied, d, dir, onMarks]);

  const match = result?.match && result.match.score >= MATCH_THRESHOLD ? result.match : null;
  const extras = result ? [
    result.court && `Court: ${result.court}`,
    result.case_type && `Case type: ${result.case_type}`,
    result.case_numbers?.length && `Case numbers: ${result.case_numbers.join(', ')}`,
    result.client_phone && `Client’s phone: ${result.client_phone}`,
  ].filter(Boolean) as string[] : [];

  return (
    <section aria-label="Tell Nyaya Setu about it" className="mb-8 rounded-xl border bg-card p-4">
      <label htmlFor="narrative" className="block text-[14px] font-medium">Tell Nyaya Setu about it</label>
      <p className="mt-0.5 text-xs text-muted-foreground">Type or dictate the case in a few sentences. Nyaya Setu fills the whole form; you check it.</p>
      <textarea id="narrative" rows={3} value={text} onChange={(e) => setText(e.target.value)} disabled={disabled}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); void fill(); } }}
        placeholder="Ravi Kumar wants to challenge the Revenue Department's order of 12 September cancelling his land patta. Writ in the Telangana High Court."
        className="field-sizing-content mt-3 max-h-60 min-h-20 w-full resize-none rounded-lg border bg-background/40 px-3 py-2 text-[14px] leading-relaxed outline-none placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void fill()} disabled={!text.trim() || busy || disabled}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
          {busy && <Loader2 className="size-3.5 animate-spin" />}Fill the form
        </button>
        <button type="button" onClick={() => void dictate()} disabled={busy || disabled} aria-pressed={dictating}
          className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium disabled:opacity-40', dictating ? 'border-blocked/30 bg-blocked-soft text-blocked' : 'bg-card hover:bg-muted')}>
          {dictating ? <><Square className="size-3 fill-current" />Stop dictating</> : <><Mic className="size-3.5" />Dictate</>}
        </button>
      </div>

      {result && (
        <div className="mt-4 space-y-2 border-t pt-3 text-[13px]" aria-live="polite">
          {match && <MatchLine id={match.matter} />}
          <p>{applied.length ? `Nyaya Setu filled ${applied.length} ${applied.length === 1 ? 'field' : 'fields'}. Each is marked "From intake" with the words it came from.` : 'Nothing new to fill in.'}</p>
          {extras.length > 0 && <p className="text-muted-foreground">Also heard: {extras.join('; ')}. These are kept and shown for editing on the review step.</p>}
          {result.questions?.length > 0 && (
            <div>
              <p className="text-muted-foreground">Still needed:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {result.questions.slice(0, 5).map((q) => <li key={q.question}>{q.question}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function MatchLine({ id }: { id: string }) {
  const { record: m } = useLiveRecord<MatterRecord>('matters', id);
  if (!m) return null;
  return (
    <p className="rounded-lg bg-judgment-soft px-3 py-2">
      This sounds like <span className="font-serif italic">{matterTitle(m)}</span>, which is already open. <Link href={`/matters/${id}`} className="font-medium text-primary hover:underline">Go to it</Link>
    </p>
  );
}
