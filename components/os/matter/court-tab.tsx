'use client';
// Court and tasks: the matter's hearings and dates (confirm what Nyaya Setu found,
// add to your own calendar, build the hearing bundle), hearing notes that
// become proposed updates, the matter's tasks, what Nyaya Setu proposes for this
// matter, the lawyer's linked calendar events, and closing the matter.
// Each part shows only when its firm switch is on (Admin, Model governance).
import * as React from 'react';
import Link from 'next/link';
import { CalendarPlus, Check, FileStack, Gavel, Loader2, Mic, Plus, Square, Sparkles, ListChecks, CalendarDays } from 'lucide-react';
import { toast } from 'sonner';
import { osApi, pb } from '@/lib/os/pb';
import { useLiveList, useNow, useUser, useDirectory } from '@/lib/os/hooks';
import { shortDate } from '@/lib/os/format';
import { FIELD_WIDTH, NATIVE_SELECT, Panel, Pill, SectionTitle } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useWorkflow } from '@/components/os/features';
import { ProposalCard } from '@/components/os/approvals/proposals';
import type { DeadlineRecord, HearingNoteRecord, LisaJobRecord, ProposalRecord, TaskRecord } from '@/lib/os/types';
import { dateUnconfirmed, hallAndItem, type CalItem } from '@/lib/os/calendar';
import { benchLabel, REMOVED_PREFIX } from '@/lib/os/causelist';
import { useCountry } from '@/components/os/country';
import { CauselistPanel } from './causelist-panel';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { ClosurePanel } from './closure';
import { useCockpitNav } from './nav';
import { ClosingFlow } from '@/components/os/closing/closing-flow';
import { PortalsPanel } from '@/components/os/portals/portals-panel';
import { terms } from '@/lib/os/country';

const KIND_LABEL: Record<string, string> = { hearing: 'Hearing', filing: 'Filing', signing: 'Signing', closing: 'Closing', internal: 'Internal', regulatory: 'Regulatory', contractual: 'Contractual', condition: 'Condition', other: 'Date' };
const isRemovedNote = (note?: string) => String(note || '').startsWith(REMOVED_PREFIX);
const when = (iso: string, allDay?: boolean) => {
  const d = new Date(String(iso).replace(' ', 'T'));
  return allDay ? d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

export function CourtTab() {
  const { matter, deadlines } = useMatter();
  const wf = useWorkflow();
  const me = useUser();
  const india = useCountry().code === 'IN';
  const nav = useCockpitNav();
  if (!matter) return null;
  const canClose = me?.role === 'partner' || me?.role === 'admin' || matter.responsible_partner === me?.id;
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-10">
        {india && <CauselistPanel />}
        <DatesSection deadlines={deadlines} />
        {wf.hearing_capture && <HearingNotes deadlines={deadlines} />}
        {india && <PortalsPanel />}
        {(india || wf.closure_workflow) && <ClosingFlow focus={nav.section === 'closing'} />}
      </div>
      <div className="min-w-0 space-y-10">
        <MatterProposals />
        <MatterTasks />
        {wf.calendar && <LinkedEvents />}
        {wf.closure_workflow && canClose && <ClosurePanel />}
      </div>
    </div>
  );
}

// ── Hearings and dates ─────────────────────────────────────────────────────

function DatesSection({ deadlines }: { deadlines: DeadlineRecord[] }) {
  const { matter } = useMatter();
  const wf = useWorkflow();
  const now = useNow(60_000);
  const [adding, setAdding] = React.useState(false);
  const [showPast, setShowPast] = React.useState(false);
  const jobs = useLiveList<LisaJobRecord>('lisa_jobs', { filter: matter ? `matter = "${matter.id}" && kind = "hearing_prep"` : '', enabled: !!matter, sort: '-created', limit: 20 });
  const sorted = [...deadlines].sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  const upcoming = sorted.filter((d) => d.status === 'open' && Date.parse(String(d.due).replace(' ', 'T')) >= now - 86400_000);
  const past = sorted.filter((d) => !upcoming.includes(d)).reverse();
  const act = async (d: DeadlineRecord, action: string) => {
    try { await osApi(`/deadlines/${d.id}`, { method: 'PATCH', json: { action } }); toast.success(action === 'confirm' ? 'Date confirmed' : 'Updated'); }
    catch (e: any) { toast.error(e?.message || 'Not changed'); }
  };
  const toCalendar = async (d: DeadlineRecord) => {
    try { const r = await osApi<{ url: string }>(`/deadlines/${d.id}/calendar`, { method: 'POST' }); toast.success('Added to your calendar', r.url ? { action: { label: 'Open', onClick: () => window.open(r.url, '_blank', 'noopener') } } : undefined); }
    catch (e: any) { toast.error(e?.message || 'Not added'); }
  };
  const prep = async (d: DeadlineRecord) => {
    try { await osApi(`/matters/${matter!.id}/hearing-prep`, { method: 'POST', json: { hearing: d.id } }); toast.success('Nyaya Setu is preparing the bundle', { description: 'It appears in Work product when ready.' }); }
    catch (e: any) { toast.error(e?.message || 'Could not start'); }
  };
  const row = (d: DeadlineRecord) => {
    const unconfirmed = dateUnconfirmed(d);
    const listing = hallAndItem(d);
    const job = jobs.items.find((j) => j.ref === d.id);
    return (
      <li key={d.id} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={d.kind === 'hearing' ? 'primary' : d.kind === 'filing' ? 'judgment' : 'muted'}>{KIND_LABEL[d.kind] || 'Date'}</Pill>
            {unconfirmed && <Pill tone="judgment">Unconfirmed</Pill>}
            {d.status !== 'open' && <Pill tone={d.status === 'met' ? 'ok' : 'muted'}>{d.status}</Pill>}
          </div>
          <p className={cn('mt-1.5 text-[14px] font-medium', unconfirmed && 'underline decoration-dotted underline-offset-4')}>{d.title}</p>
          <p className="text-[12.5px] text-muted-foreground">{when(d.due, d.all_day)}{d.court ? ` · ${d.court}` : ''}{listing && !String(d.court || '').includes(listing) ? ` · ${listing}` : ''}{d.due_text && unconfirmed ? ` · "${d.due_text}"` : ''}</p>
          {d.origin === 'causelist' && d.bench?.length ? <p className="text-[12.5px] text-muted-foreground">{benchLabel(d.bench)}</p> : null}
          {d.origin === 'causelist' && isRemovedNote(d.note) && <p className="text-[12.5px] text-judgment">Not in the latest cause list. Check the court&apos;s list.</p>}
          {job && (job.status === 'queued' || job.status === 'running') && <p className="mt-1 inline-flex items-center gap-1.5 text-[12.5px] text-run"><Loader2 className="size-3 animate-spin" />Preparing the bundle</p>}
          {job?.status === 'done' && job.output?.work_product && <Link href={`/matters/${matter!.id}?tab=work`} className="mt-1 inline-flex items-center gap-1.5 text-[12.5px] text-primary hover:underline"><FileStack className="size-3" />Bundle ready</Link>}
          {job?.status === 'failed' && <p className="mt-1 text-[12.5px] text-blocked">{job.error}</p>}
        </div>
        {d.status === 'open' && (
          <div className="flex shrink-0 flex-wrap gap-1.5">
            {unconfirmed && <Button size="sm" variant="outline" onClick={() => act(d, 'confirm')}><Check />Confirm</Button>}
            {d.kind === 'hearing' && <Button size="sm" variant="outline" onClick={() => prep(d)} disabled={job?.status === 'queued' || job?.status === 'running'}><FileStack />Bundle</Button>}
            {wf.calendar && <Button size="sm" variant="ghost" onClick={() => toCalendar(d)} title="Add to my Google or Outlook calendar"><CalendarPlus /></Button>}
            <Button size="sm" variant="ghost" onClick={() => act(d, 'met')} title="Mark done"><Check /></Button>
          </div>
        )}
      </li>
    );
  };
  return (
    <section>
      <SectionTitle action={<Button size="sm" variant="outline" onClick={() => setAdding((a) => !a)}><Plus />Add date</Button>}>
        <span className="inline-flex items-center gap-2"><Gavel className="size-3.5" />Hearings and dates</span>
      </SectionTitle>
      {adding && matter && <AddDate matter={matter.id} onDone={() => setAdding(false)} />}
      {upcoming.length ? <ul className="divide-y divide-line">{upcoming.map(row)}</ul> : <p className="text-[13px] text-muted-foreground">No upcoming hearings or dates.</p>}
      {past.length > 0 && (
        <div className="mt-3">
          <button type="button" onClick={() => setShowPast((s) => !s)} className="text-[12.5px] text-muted-foreground hover:text-foreground">{showPast ? 'Hide' : 'Show'} past and closed ({past.length})</button>
          {showPast && <ul className="mt-1 divide-y divide-line opacity-80">{past.map(row)}</ul>}
        </div>
      )}
    </section>
  );
}

function AddDate({ matter, onDone }: { matter: string; onDone: () => void }) {
  const [title, setTitle] = React.useState('');
  const [kind, setKind] = React.useState('hearing');
  const [due, setDue] = React.useState('');
  const [court, setCourt] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await osApi('/deadlines', { method: 'POST', json: { matter, title: title || KIND_LABEL[kind], kind, due: /T/.test(due) ? new Date(due).toISOString() : due, court } });
      toast.success('Added'); onDone();
    } catch (e: any) { toast.error(e?.message || 'Not added'); } finally { setBusy(false); }
  };
  return (
    <Panel className="mb-4 grid gap-2 p-4 sm:grid-cols-2">
      <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} className={NATIVE_SELECT}>
        {['hearing', 'filing', 'internal', 'regulatory', 'contractual', 'other'].map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
      </select>
      <Input aria-label="When" type={kind === 'hearing' ? 'datetime-local' : 'date'} value={due} onChange={(e) => setDue(e.target.value)} className="h-9" />
      <Input aria-label="Title" placeholder={kind === 'hearing' ? 'Purpose, e.g. Arguments on interim relief' : 'What is due'} value={title} onChange={(e) => setTitle(e.target.value)} className="h-9 sm:col-span-2" />
      {kind === 'hearing' && <Input aria-label="Court" placeholder="Court and room (optional)" value={court} onChange={(e) => setCourt(e.target.value)} className="h-9 sm:col-span-2" />}
      <div className="flex gap-2 sm:col-span-2">
        <Button size="sm" onClick={save} disabled={busy || !due}>{busy && <Loader2 className="animate-spin" />}Add</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </Panel>
  );
}

// ── Hearing notes ──────────────────────────────────────────────────────────

function useDictation(onText: (t: string) => void) {
  const [state, setState] = React.useState<'idle' | 'recording' | 'transcribing'>('idle');
  const rec = React.useRef<MediaRecorder | null>(null);
  const chunks = React.useRef<Blob[]>([]);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setState('transcribing');
        try {
          const fd = new FormData();
          fd.append('audio', new Blob(chunks.current, { type: r.mimeType || 'audio/webm' }), 'hearing-notes.webm');
          const res = await fetch('/api/os/intake/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
          const j = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(j?.error || 'Transcription failed');
          onText(String(j.text || ''));
        } catch (e: any) { toast.error(e?.message || 'Transcription failed'); } finally { setState('idle'); }
      };
      r.start();
      rec.current = r;
      setState('recording');
    } catch { toast.error('Microphone not available'); }
  };
  const stop = () => rec.current?.stop();
  return { state, start, stop };
}

function HearingNotes({ deadlines }: { deadlines: DeadlineRecord[] }) {
  const { matter } = useMatter();
  const notes = useLiveList<HearingNoteRecord>('hearing_notes', { filter: matter ? `matter = "${matter.id}"` : '', enabled: !!matter, sort: '-held_on' });
  const [text, setText] = React.useState('');
  // Today in the lawyer's own time zone, not UTC (an evening in the US, or before 05:30 in India).
  const [held, setHeld] = React.useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10));
  const [hearing, setHearing] = React.useState('');
  const [origin, setOrigin] = React.useState<'typed' | 'dictated'>('typed');
  const [busy, setBusy] = React.useState(false);
  const dict = useDictation((t) => { setText((x) => (x ? `${x}\n${t}` : t)); setOrigin('dictated'); });
  const hearings = deadlines.filter((d) => d.kind === 'hearing').sort((a, b) => (b.due || '').localeCompare(a.due || ''));
  const save = async () => {
    setBusy(true);
    try {
      await osApi(`/matters/${matter!.id}/hearing-notes`, { method: 'POST', json: { text, held_on: held, hearing, origin } });
      toast.success('Saved. Nyaya Setu is reading your notes', { description: 'Dates and tasks it finds appear under Proposed updates.' });
      setText(''); setHearing(''); setOrigin('typed');
    } catch (e: any) { toast.error(e?.message || 'Not saved'); } finally { setBusy(false); }
  };
  return (
    <section>
      <SectionTitle><span className="inline-flex items-center gap-2"><ListChecks className="size-3.5" />Hearing notes</span></SectionTitle>
      <Panel className="space-y-2 p-4">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="What happened: the outcome, the next date, the court's directions, who does what." className="text-[14px]" />
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" aria-label="Hearing date" value={held} onChange={(e) => setHeld(e.target.value)} className={cn('h-9 shrink-0', FIELD_WIDTH.date)} />
          {hearings.length > 0 && (
            <select aria-label="Which hearing" value={hearing} onChange={(e) => setHearing(e.target.value)} className={cn(NATIVE_SELECT, 'max-w-[240px]')}>
              <option value="">Not linked to a listed hearing</option>
              {hearings.map((h) => <option key={h.id} value={h.id}>{shortDate(h.due)}: {h.title}</option>)}
            </select>
          )}
          <Button size="sm" variant="outline" onClick={dict.state === 'recording' ? dict.stop : dict.start} disabled={dict.state === 'transcribing'}>
            {dict.state === 'recording' ? <><Square />Stop</> : dict.state === 'transcribing' ? <><Loader2 className="animate-spin" />Transcribing</> : <><Mic />Dictate</>}
          </Button>
          <Button size="sm" onClick={save} disabled={busy || text.trim().length < 10} className="ml-auto">{busy && <Loader2 className="animate-spin" />}Save and extract</Button>
        </div>
      </Panel>
      {notes.items.length > 0 && (
        <ul className="mt-4 space-y-3">
          {notes.items.map((n) => (
            <li key={n.id} className="rounded-xl border bg-card p-4">
              <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                <span>{shortDate(n.held_on || n.created)}</span>
                {n.status === 'extracting' && <span className="inline-flex items-center gap-1 text-run"><Loader2 className="size-3 animate-spin" />Nyaya Setu is reading</span>}
                {n.status === 'extracted' && <span>{n.extracted?.proposals || 0} proposed update{n.extracted?.proposals === 1 ? '' : 's'}</span>}
                {n.status === 'failed' && <span className="text-blocked">{n.error || 'Could not read'}</span>}
              </div>
              {n.extracted?.outcome && <p className="mt-1.5 text-[14px]">{n.extracted.outcome}</p>}
              {!!(n.extracted as any)?.directions?.length && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
                  {(n.extracted as any).directions.map((d: any, i: number) => <li key={i}>{d.text}</li>)}
                </ul>
              )}
              <details className="mt-2 text-[12.5px] text-muted-foreground"><summary className="cursor-pointer">Your notes</summary><p className="mt-1 whitespace-pre-wrap">{n.text}</p></details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Proposed updates for this matter ───────────────────────────────────────

function MatterProposals() {
  const { matter } = useMatter();
  const list = useLiveList<ProposalRecord>('proposals', { filter: matter ? `matter = "${matter.id}" && status = "pending"` : '', enabled: !!matter, sort: '-created' });
  if (!list.items.length) return null;
  return (
    <section>
      <SectionTitle><span className="inline-flex items-center gap-2"><Sparkles className="size-3.5 text-judgment" />Proposed updates <span className="nums text-judgment">{list.items.length}</span></span></SectionTitle>
      <div className="space-y-3">{list.items.map((p) => <ProposalCard key={p.id} proposal={p} matter={matter!} compact />)}</div>
    </section>
  );
}

// ── Tasks ──────────────────────────────────────────────────────────────────

function MatterTasks() {
  const { matter } = useMatter();
  const dir = useDirectory();
  const tasks = useLiveList<TaskRecord>('tasks', { filter: matter ? `matter = "${matter.id}" && status = "open"` : '', enabled: !!matter, sort: 'due' });
  const [title, setTitle] = React.useState('');
  const [assignee, setAssignee] = React.useState('');
  const [due, setDue] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (!matter) return null;
  const add = async () => {
    setBusy(true);
    try { await osApi('/tasks', { method: 'POST', json: { title, matter: matter.id, assignee, due } }); setTitle(''); setDue(''); }
    catch (e: any) { toast.error(e?.message || 'Not added'); } finally { setBusy(false); }
  };
  const done = async (t: TaskRecord) => {
    try { await osApi(`/tasks/${t.id}`, { method: 'PATCH', json: { status: 'done' } }); } catch (e: any) { toast.error(e?.message || 'Not changed'); }
  };
  return (
    <section>
      <SectionTitle><span className="inline-flex items-center gap-2"><ListChecks className="size-3.5" />Tasks{tasks.items.length ? <span className="nums text-muted-foreground">{tasks.items.length}</span> : null}</span></SectionTitle>
      {tasks.items.length > 0 && (
        <ul className="mb-3 divide-y divide-line">
          {tasks.items.map((t) => (
            <li key={t.id} className="flex items-start gap-3 py-2.5">
              <button type="button" onClick={() => done(t)} aria-label="Mark done" className="mt-0.5 grid size-4 shrink-0 place-items-center rounded border hover:border-primary hover:bg-accent-soft" />
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px]">{t.title}</p>
                <p className="text-[12px] text-muted-foreground">{[dir.byId(t.assignee)?.name, t.due ? `due ${shortDate(t.due)}` : '', t.origin && t.origin !== 'manual' ? `from ${t.origin.replace('_', ' ')}` : ''].filter(Boolean).join(' · ')}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Input placeholder="Add a task" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && title.trim().length > 1) add(); }} className="h-9 min-w-[180px] flex-1" />
        <select aria-label="Owner" value={assignee} onChange={(e) => setAssignee(e.target.value)} className={NATIVE_SELECT}>
          <option value="">Me</option>
          {(matter.team || []).map((id) => dir.byId(id)).filter(Boolean).map((u) => <option key={u!.id} value={u!.id}>{u!.name}</option>)}
        </select>
        <Input type="date" aria-label="Due" value={due} onChange={(e) => setDue(e.target.value)} className={cn('h-9 shrink-0', FIELD_WIDTH.date)} />
        <Button size="sm" onClick={add} disabled={busy || title.trim().length < 2}><Plus />Add</Button>
      </div>
    </section>
  );
}

// ── The lawyer's own calendar events linked to this matter ─────────────────

function LinkedEvents() {
  const { matter } = useMatter();
  const [items, setItems] = React.useState<CalItem[] | null>(null);
  React.useEffect(() => {
    if (!matter) return;
    const from = new Date(Date.now() - 30 * 86400_000).toISOString(), to = new Date(Date.now() + 120 * 86400_000).toISOString();
    osApi<{ items: CalItem[] }>(`/calendar?from=${from}&to=${to}&matter=${matter.id}`).then((r) => setItems(r.items.filter((i) => i.kind === 'event')), () => setItems([]));
  }, [matter]);
  if (!items?.length) return null;
  return (
    <section>
      <SectionTitle action={<Link href="/calendar" className="text-[12.5px] text-muted-foreground hover:text-foreground">Calendar</Link>}><span className="inline-flex items-center gap-2"><CalendarDays className="size-3.5" />Your meetings on this {terms().matter}</span></SectionTitle>
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="py-2.5 text-[13.5px]">
            <p>{i.title}</p>
            <p className="text-[12px] text-muted-foreground">{when(i.start, i.allDay)}{i.location ? ` · ${i.location}` : ''}{i.meetingUrl ? <> · <a href={i.meetingUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Join</a></> : null}</p>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11.5px] text-muted-foreground">Only you see your own events.</p>
    </section>
  );
}
