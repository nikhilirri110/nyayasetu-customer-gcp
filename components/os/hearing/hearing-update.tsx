'use client';
// What happened today (spec section 6): one hearing at a time, swipe or step
// to the next. Outcome chips, the next date (or "Not given yet"), what
// happened as a rich note with photos, files and dictation, and a separate
// "Ideas for the case" note. Save writes the journey, closes the hearing,
// sets the next one, and lets Nyaya Setu propose tasks (approval as usual). A
// disposed case continues into closing. POST /api/os/matters/:id/hearing-update.
import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Mic, Sparkles, Square } from 'lucide-react';
import { toast } from 'sonner';
import type { Editor } from '@tiptap/react';
import { osApi } from '@/lib/os/pb';
import { useNow, useUser } from '@/lib/os/hooks';
import { localDate } from '@/lib/os/schedule-time';
import { hallLabel } from '@/lib/os/causelist';
import type { Round2Deadline } from '@/components/os/round2-types';
import { FIELD_WIDTH } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { MatterDataProvider, useMatter } from '@/components/os/matter/data';
import { osCall, notThereYet, callError } from '@/components/os/round2-api';
import { NoteEditor, appendText, type PendingFile } from '@/components/os/notes/note-editor';
import { attachmentRefs, notePreview } from '@/components/os/notes/markdown';
import { OUTCOMES, hearingFormData, hearingFormProblems, hearingsToUpdate, isDisposed, outcomeLabel, toggleOutcome, wantsNextDate, type HearingForm } from './outcomes';
import { useDictation } from './dictation';
import { terms } from '@/lib/os/country';

type Draft = Omit<HearingForm, 'noteFiles' | 'ideaFiles' | 'audio'> & { notePending: PendingFile[]; ideaPending: PendingFile[]; saved?: boolean };

export function HearingUpdate({ id }: { id: string }) {
  return (
    <MatterDataProvider id={id}>
      <HearingUpdateInner />
    </MatterDataProvider>
  );
}

function HearingUpdateInner() {
  const { matter, matterLoading, deadlines } = useMatter();
  const params = useSearchParams();
  const user = useUser();
  const now = useNow(60_000);
  const today = localDate(new Date(now), user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata');
  const asked = params.get('h');
  // The list is fixed when the page opens, so saving one does not reshuffle the rest.
  const [list, setList] = React.useState<Round2Deadline[] | null>(null);
  React.useEffect(() => {
    if (!matter || list) return;
    setList(hearingsToUpdate(deadlines as Round2Deadline[], today, asked));
  }, [matter, deadlines, today, asked, list]);
  const [index, setIndex] = React.useState(0);
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>({});
  React.useEffect(() => { if (matter) document.title = `Hearing update · ${matter.name} · Nyaya Setu`; }, [matter]);

  if (matterLoading || !list) return <Page><div className="h-64 animate-pulse rounded-xl bg-muted" /></Page>;
  if (!matter) return <Page><p className="text-[14px] text-muted-foreground">This {terms().matter} is not open to you.</p></Page>;

  const slots: (Round2Deadline | null)[] = list.length ? list : [null];
  const cur = slots[Math.min(index, slots.length - 1)];
  const key = cur?.id || 'new';
  const draft: Draft = drafts[key] || { hearing: cur?.id, held_on: cur ? String(cur.due).slice(0, 10) : today, outcomes: [], note: '', idea: '', notePending: [], ideaPending: [] };
  // Functional, so two files pasted at once both land.
  const set = (patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => setDrafts((all) => {
    const base = all[key] || draft;
    return { ...all, [key]: { ...base, ...(typeof patch === 'function' ? patch(base) : patch) } };
  });
  const go = (i: number) => setIndex(Math.max(0, Math.min(slots.length - 1, i)));

  return (
    <Page>
      <Link href={`/matters/${matter.id}?tab=journey`} className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />{matter.name}</Link>
      <h1 className="mt-3 font-serif text-[28px] leading-tight tracking-[-0.015em]">What happened today</h1>
      {slots.length > 1 && (
        <div className="mt-4 flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous hearing"><ChevronLeft /></Button>
          <span className="text-[13px] text-muted-foreground nums">Hearing {index + 1} of {slots.length}</span>
          <Button size="sm" variant="ghost" onClick={() => go(index + 1)} disabled={index >= slots.length - 1} aria-label="Next hearing"><ChevronRight /></Button>
          <span className="ml-1 flex gap-1" aria-hidden>{slots.map((s, i) => <span key={s?.id || i} className={cn('size-1.5 rounded-full', i === index ? 'bg-primary' : drafts[s?.id || 'new']?.saved ? 'bg-ok' : 'bg-line')} />)}</span>
        </div>
      )}
      <Swipe onPrev={() => go(index - 1)} onNext={() => go(index + 1)}>
        <HearingCard key={key} hearing={cur} draft={draft} set={set} matterId={matter.id}
          onSaved={(disposed) => {
            set({ saved: true });
            const nextIdx = slots.findIndex((s, i) => i > index && !drafts[s?.id || 'new']?.saved);
            if (disposed) return;
            if (nextIdx >= 0) go(nextIdx);
          }} />
      </Swipe>
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-[760px] px-5 pt-8 pb-24 md:px-10 md:pt-12">{children}</div>;
}

function Swipe({ children, onPrev, onNext }: { children: React.ReactNode; onPrev: () => void; onNext: () => void }) {
  const start = React.useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      onTouchStart={(e) => { const t = e.touches[0]; start.current = { x: t.clientX, y: t.clientY }; }}
      onTouchEnd={(e) => {
        const s = start.current; start.current = null;
        if (!s) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        // A clear sideways swipe that did not start in an editor.
        if (Math.abs(dx) < 70 || Math.abs(dy) > 50 || (e.target as HTMLElement).closest('[contenteditable=true],input,textarea,select')) return;
        if (dx < 0) onNext(); else onPrev();
      }}
    >
      {children}
    </div>
  );
}

function HearingCard({ hearing, draft, set, matterId, onSaved }: { hearing: Round2Deadline | null; draft: Draft; set: (p: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => void; matterId: string; onSaved: (disposed: boolean) => void }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const noteEditor = React.useRef<Editor | null>(null);
  const ideaEditor = React.useRef<Editor | null>(null);
  const dictNote = useDictation((t) => appendText(noteEditor.current, t));
  const dictIdea = useDictation((t) => appendText(ideaEditor.current, t));
  const problems = hearingFormProblems(draft);
  const disposed = isDisposed(draft.outcomes);

  const save = async () => {
    if (problems.length) { toast.error(problems[0]); return; }
    setBusy(true);
    const noteRefs = attachmentRefs(draft.note), ideaRefs = attachmentRefs(draft.idea || '');
    const form: HearingForm = {
      ...draft,
      noteFiles: draft.notePending.filter((p) => noteRefs.includes(p.name)).map((p) => new File([p.file], p.name, { type: p.file.type })),
      ideaFiles: draft.ideaPending.filter((p) => ideaRefs.includes(p.name)).map((p) => new File([p.file], p.name, { type: p.file.type })),
      audio: [...dictNote.recordings, ...dictIdea.recordings],
    };
    let r = await osCall('/matters/' + matterId + '/hearing-update', { form: hearingFormData(form) });
    let fallback = false;
    if (notThereYet(r)) {
      // Before the hearing update lands: the earlier hearing notes (text only), which still propose next steps.
      fallback = true;
      const text = [
        `Outcome: ${draft.outcomes.map(outcomeLabel).join(', ')}.`,
        wantsNextDate(draft.outcomes) ? (draft.noNextDate ? 'Next date: not given yet.' : `Next date: ${draft.nextDate}${draft.courtHall ? `, court hall ${draft.courtHall}` : ''}${draft.itemNo ? `, item ${draft.itemNo}` : ''}.`) : '',
        notePreview(draft.note, 20000),
        draft.idea?.trim() ? `Ideas for the case: ${notePreview(draft.idea, 20000)}` : '',
      ].filter(Boolean).join('\n');
      r = await osCall(`/matters/${matterId}/hearing-notes`, { json: { text, held_on: draft.held_on, hearing: draft.hearing || '', origin: dictNote.recordings.length ? 'dictated' : 'typed' } });
    }
    setBusy(false);
    if (!r.ok) { toast.error(callError(r)); return; }
    toast.success('Saved', { description: fallback ? 'Saved as a hearing note; photos and files save once this site has the update.' : 'The journey is updated. Nyaya Setu proposes any next steps for your approval.' });
    onSaved(disposed);
    if (disposed) router.push(`/matters/${matterId}?tab=closing`);
  };

  const research = async () => {
    const idea = notePreview(draft.idea || '', 1500);
    if (idea.length < 8) { toast.error('Write the idea first.'); return; }
    setAsking(true);
    try {
      await osApi(`/matters/${matterId}/objective`, { method: 'POST', json: { objective: `Research this idea for the case and report back with authorities: ${idea}` } });
      toast.success('Nyaya Setu is drafting a research plan', { description: 'You approve it before anything runs.' });
    } catch (e: any) { toast.error(e?.message || 'Could not ask Nyaya Setu'); } finally { setAsking(false); }
  };

  return (
    <div className="mt-6 space-y-8">
      <div className="rounded-xl border bg-card px-4 py-3">
        {hearing ? (
          <>
            <p className="text-[14px] font-medium">{hearing.title || 'Hearing'}</p>
            <p className="text-[12.5px] text-muted-foreground">{new Date(`${String(hearing.due).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}{hearing.court ? ` · ${hearing.court}` : ''}{hearing.court_hall ? ` · ${hallLabel(hearing.court_hall)}` : ''}{hearing.item_no ? ` · item ${hearing.item_no}` : ''}</p>
            {!!hearing.outcome?.length && <p className="mt-1 text-[12.5px] text-muted-foreground">Recorded before: {hearing.outcome.map(outcomeLabel).join(', ')}</p>}
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13.5px] text-muted-foreground">No listed hearing waiting for an update. Record one held on</p>
            <Input type="date" aria-label="Hearing date" value={draft.held_on} onChange={(e) => set({ held_on: e.target.value })} className={cn('h-9', FIELD_WIDTH.date)} />
          </div>
        )}
        {draft.saved && <p className="mt-1 text-[12.5px] font-medium text-ok">Saved</p>}
      </div>

      <section aria-labelledby="hu-outcome">
        <h2 id="hu-outcome" className="text-[14px] font-medium">What happened</h2>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {OUTCOMES.map((o) => {
            const on = draft.outcomes.includes(o.id);
            return (
              <button key={o.id} type="button" aria-pressed={on} onClick={() => set({ outcomes: toggleOutcome(draft.outcomes, o.id) })}
                className={cn('inline-flex h-9 items-center rounded-full border px-3.5 text-[13px] transition-colors', on ? 'border-primary/40 bg-accent-soft font-medium text-foreground' : 'bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground')}>
                {o.label}
              </button>
            );
          })}
        </div>
        {disposed && <p className="mt-2 text-[12.5px] text-muted-foreground">After saving, you go on to record the result and what follows.</p>}
      </section>

      {wantsNextDate(draft.outcomes) && (
        <section aria-labelledby="hu-next">
          <h2 id="hu-next" className="text-[14px] font-medium">Next date</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="Next date" value={draft.nextDate || ''} onChange={(e) => set({ nextDate: e.target.value, noNextDate: false })} disabled={draft.noNextDate} className={cn('h-9', FIELD_WIDTH.date)} />
            <label className="inline-flex items-center gap-2 text-[13px]"><input type="checkbox" checked={!!draft.noNextDate} onChange={(e) => set({ noNextDate: e.target.checked, nextDate: e.target.checked ? '' : draft.nextDate })} />Not given yet</label>
          </div>
          {!draft.noNextDate && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Input aria-label="Court hall" placeholder="Court hall (if known)" value={draft.courtHall || ''} onChange={(e) => set({ courtHall: e.target.value })} maxLength={40} className="h-9 w-44" />
              <Input aria-label="Item number" placeholder="Item (if known)" value={draft.itemNo || ''} onChange={(e) => set({ itemNo: e.target.value })} maxLength={20} className="h-9 w-32" />
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="hu-note">
        <div className="flex items-center justify-between gap-2">
          <h2 id="hu-note" className="text-[14px] font-medium">Notes from court</h2>
          <DictateButton d={dictNote} />
        </div>
        <NoteEditor label="Notes from court" editorRef={noteEditor} className="mt-2" markdown={draft.note} takenNames={[...draft.notePending, ...draft.ideaPending].map((p) => p.name)}
          onChange={(md) => set({ note: md })} onAttach={(p) => set((d) => ({ notePending: [...d.notePending, p] }))}
          placeholder="The court's directions, what the other side said, who does what. Add photos or documents." />
      </section>

      <section aria-labelledby="hu-idea">
        <div className="flex items-center justify-between gap-2">
          <h2 id="hu-idea" className="text-[14px] font-medium">Ideas for the case</h2>
          <DictateButton d={dictIdea} />
        </div>
        <p className="text-[12.5px] text-muted-foreground">Your own thinking: law to use, evidence to collect, arguments. Kept as a research note Nyaya Setu can use later.</p>
        <NoteEditor label="Ideas for the case" editorRef={ideaEditor} className="mt-2" markdown={draft.idea || ''} takenNames={[...draft.notePending, ...draft.ideaPending].map((p) => p.name)}
          onChange={(md) => set({ idea: md })} onAttach={(p) => set((d) => ({ ideaPending: [...d.ideaPending, p] }))} minHeight="min-h-[120px]" />
        <Button size="sm" variant="outline" className="mt-2" onClick={research} disabled={asking || !(draft.idea || '').trim()}>{asking ? <Loader2 className="animate-spin" /> : <Sparkles />}Ask Nyaya Setu to research this</Button>
      </section>

      <div className="sticky bottom-0 -mx-5 flex flex-wrap items-center gap-3 border-t bg-background/90 px-5 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0">
        <Button onClick={save} disabled={busy || draft.saved}>{busy && <Loader2 className="animate-spin" />}{draft.saved ? 'Saved' : 'Save'}</Button>
        {problems.length > 0 && <p className="text-[12.5px] text-muted-foreground">{problems.join(' ')}</p>}
      </div>
    </div>
  );
}

function DictateButton({ d }: { d: ReturnType<typeof useDictation> }) {
  return (
    <Button size="sm" variant="ghost" onClick={d.state === 'recording' ? d.stop : d.start} disabled={d.state === 'transcribing'}>
      {d.state === 'recording' ? <><Square />Stop</> : d.state === 'transcribing' ? <><Loader2 className="animate-spin" />Writing it down</> : <><Mic />Dictate</>}
    </Button>
  );
}
