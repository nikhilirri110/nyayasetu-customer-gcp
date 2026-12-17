'use client';
// Matter, Court tab, closing (spec section 8): record the result, track the
// certified copy, and what follows. Lost or partly lost: the remedies that fit,
// each with a safe date and an outer date (Nyaya Setu's calculation until the
// advocate confirms each), client advice drafted for approval, and the
// client's instruction ("do not appeal" needs an acknowledgement before the
// reminders stop). Won: the follow-ups worth setting up. The administrative
// close (the existing checklist) stays below this.
import * as React from 'react';
import Link from 'next/link';
import { Check, Gavel, Loader2, Pencil, Plus, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { useNow, useUser } from '@/lib/os/hooks';
import { localDate } from '@/lib/os/schedule-time';
import type { AckPayload, ClientInstruction, ClosingMatter, FollowupKind, ResultKind, Round2Deadline } from '@/components/os/round2-types';
import { NATIVE_SELECT, Panel, Pill, SectionTitle, Segmented, FIELD_WIDTH } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useMatter } from '@/components/os/matter/data';
import { osCall, callError } from '@/components/os/round2-api';
import { AckSheet } from '@/components/os/acks/ack-sheet';
import { COURT_LABEL } from '@/lib/os/types-pilot';
import {
  CALC_NOTE, DISPOSALS, DISPOSAL_LABEL, FOLLOWUP_LABEL, OUR_SIDES, OUR_SIDE_LABEL, RESULTS, RESULT_LABEL, daysLeft, lostOrPartly, outcomeBody, outcomeReady,
  liveRemedies, remedyDates, remedyFrom, suggestedFollowups, type Remedy,
} from './closing';
import { terms } from '@/lib/os/country';

const fmt = (d?: string) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

export function ClosingFlow({ focus }: { focus?: boolean }) {
  const { matter: m0, deadlines } = useMatter();
  const matter = m0 as ClosingMatter | null;
  const ref = React.useRef<HTMLElement>(null);
  const [editing, setEditing] = React.useState(false);
  const [remedies, setRemedies] = React.useState<Remedy[]>([]);
  const [followupKinds, setFollowupKinds] = React.useState<FollowupKind[]>([]);
  React.useEffect(() => {
    if (!focus) return;
    const t = window.setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    return () => window.clearTimeout(t);
  }, [focus]);
  // After a reload the remedies (safe and outer dates, each with its deadline) come from GET /outcome.
  const decided = (m0 as ClosingMatter | null)?.outcome?.decided_on || '';
  const copyKey = JSON.stringify((m0 as ClosingMatter | null)?.certified_copy || {});
  React.useEffect(() => {
    if (!m0?.id || !decided) return;
    let gone = false;
    void osCall<{ remedies?: any[]; followups?: any[] }>(`/matters/${m0.id}/outcome`).then((r) => {
      if (gone || !r.ok) return;
      if (Array.isArray(r.data?.remedies)) setRemedies(r.data.remedies.map(remedyFrom));
      if (Array.isArray(r.data?.followups)) setFollowupKinds(r.data.followups.map((f: any) => (typeof f === 'string' ? f : f?.kind)).filter(Boolean));
    });
    return () => { gone = true; };
  }, [m0?.id, decided, copyKey]);
  if (!matter) return null;
  const outcome = matter.outcome || null;
  // The server's remedies, their confirmation followed live on the deadlines.
  const shownRemedies = liveRemedies(remedies, deadlines as Round2Deadline[]);
  const onRecorded = (data: any) => {
    setEditing(false);
    if (Array.isArray(data?.remedies)) setRemedies(data.remedies.map(remedyFrom));
    if (Array.isArray(data?.followups)) setFollowupKinds(data.followups.map((f: any) => (typeof f === 'string' ? f : f?.kind)).filter(Boolean));
  };

  return (
    <section id="closing" ref={ref} className="scroll-mt-32">
      <SectionTitle><span className="inline-flex items-center gap-2"><Gavel className="size-3.5" />Result and what follows</span></SectionTitle>
      <div className="space-y-4">
        {!outcome || editing ? <OutcomeForm matter={matter} onDone={onRecorded} onCancel={outcome ? () => setEditing(false) : undefined} /> : (
          <Panel className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[14px] font-medium">
                  {matter.status === 'closed' && matter.closed_at ? `Closed on ${fmt(matter.closed_at)}: ` : `Decided on ${fmt(outcome.decided_on)}: `}
                  <span className={cn(outcome.result === 'won' ? 'text-ok' : outcome.result === 'lost' ? 'text-blocked' : 'text-judgment')}>{RESULT_LABEL[outcome.result] || outcome.result}</span>
                </p>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">{[DISPOSAL_LABEL[outcome.disposal] || outcome.disposal, outcome.court, outcome.bench, outcome.our_side ? `for the ${(OUR_SIDE_LABEL[outcome.our_side] || outcome.our_side.replace(/_/g, ' ')).toLowerCase()}` : ''].filter(Boolean).join(' · ')}</p>
                {outcome.summary && <p className="mt-1.5 text-[13px]">{outcome.summary}</p>}
                {outcome.judgment_source && <Link href={`/matters/${matter.id}?tab=documents&doc=${outcome.judgment_source}`} className="mt-1 inline-block text-[12.5px] text-primary hover:underline">The order or judgment</Link>}
              </div>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><Pencil />Edit</Button>
            </div>
          </Panel>
        )}
        {outcome && !editing && (
          <>
            <CertifiedCopy matter={matter} onRemedies={(rs) => setRemedies(rs)} />
            {(lostOrPartly(outcome.result) || outcome.disposal === 'conviction') && <Remedies matterId={matter.id} remedies={shownRemedies} />}
            {lostOrPartly(outcome.result) && <ClientAdvice matter={matter} remedies={shownRemedies} />}
            <Followups matter={matter} kinds={[...new Set([...followupKinds, ...suggestedFollowups(outcome.result, outcome.disposal)])]} />
          </>
        )}
      </div>
    </section>
  );
}

function OutcomeForm({ matter, onDone, onCancel }: { matter: ClosingMatter; onDone: (data: any) => void; onCancel?: () => void }) {
  const { sources } = useMatter();
  const o = matter.outcome;
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const [v, setV] = React.useState({
    disposal: o?.disposal || '', result: (o?.result || '') as ResultKind | '', decided_on: o?.decided_on ? String(o.decided_on).slice(0, 10) : today,
    court: o?.court || (matter.court_code && matter.court_code !== 'other' ? COURT_LABEL[matter.court_code] : ''), bench: o?.bench || '', our_side: o?.our_side || '',
    summary: o?.summary || '', judgment_source: o?.judgment_source || '',
  });
  const [busy, setBusy] = React.useState(false);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const save = async () => {
    setBusy(true);
    const r = await osCall(`/matters/${matter.id}/outcome`, { json: outcomeBody(v) });
    setBusy(false);
    if (!r.ok) { toast.error(callError(r)); return; }
    toast.success('Result recorded', { description: lostOrPartly(v.result || undefined) ? 'Nyaya Setu listed the remedies and their dates for you to check.' : undefined });
    onDone(r.data);
  };
  return (
    <Panel className="space-y-3 p-4">
      <p className="text-[13.5px] font-medium">Record the result</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="How it was disposed of" value={v.disposal} onChange={(e) => set({ disposal: e.target.value })} className={NATIVE_SELECT}>
          <option value="">How it was disposed of</option>
          {DISPOSALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <Input type="date" aria-label="Date of the judgment or order" value={v.decided_on} onChange={(e) => set({ decided_on: e.target.value })} className={cn('h-9', FIELD_WIDTH.date)} />
        <select aria-label="Our side" value={v.our_side} onChange={(e) => set({ our_side: e.target.value })} className={NATIVE_SELECT}>
          <option value="">Our side</option>
          {OUR_SIDES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div>
        <p className="mb-1.5 text-[12.5px] text-muted-foreground">For the client</p>
        <Segmented label="Result for the client" value={(v.result || '') as ResultKind} onChange={(r) => set({ result: r })} options={RESULTS} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input aria-label="Court" placeholder="Court" value={v.court} onChange={(e) => set({ court: e.target.value })} className="h-9" />
        <Input aria-label="Judge or bench" placeholder="Judge or bench" value={v.bench} onChange={(e) => set({ bench: e.target.value })} className="h-9" />
      </div>
      <Textarea aria-label="Key reasons" placeholder="The key reasons, in two lines" value={v.summary} onChange={(e) => set({ summary: e.target.value })} rows={2} maxLength={600} className="text-[13.5px]" />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="The order or judgment" value={v.judgment_source} onChange={(e) => set({ judgment_source: e.target.value })} className={cn(NATIVE_SELECT, 'max-w-[320px]')}>
          <option value="">The order or judgment (pick from Documents)</option>
          {sources.filter((s) => !sources.some((x) => x.supersedes === s.id)).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
        <Link href={`/matters/${matter.id}?tab=documents`} className="text-[12.5px] text-primary hover:underline">Upload it in Documents</Link>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={busy || !outcomeReady(v)}>{busy && <Loader2 className="animate-spin" />}Save the result</Button>
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </Panel>
  );
}

function CertifiedCopy({ matter, onRemedies }: { matter: ClosingMatter; onRemedies: (r: Remedy[]) => void }) {
  const c = matter.certified_copy || {};
  const [v, setV] = React.useState({ applied_on: String(c.applied_on || '').slice(0, 10), ready_on: String(c.ready_on || '').slice(0, 10), received_on: String(c.received_on || '').slice(0, 10) });
  const [busy, setBusy] = React.useState(false);
  const dirty = v.applied_on !== String(c.applied_on || '').slice(0, 10) || v.ready_on !== String(c.ready_on || '').slice(0, 10) || v.received_on !== String(c.received_on || '').slice(0, 10);
  const save = async () => {
    setBusy(true);
    const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x));
    const r = await osCall<{ remedies?: any[] }>(`/matters/${matter.id}/certified-copy`, { json: body });
    setBusy(false);
    if (!r.ok) { toast.error(callError(r)); return; }
    if (Array.isArray(r.data?.remedies)) onRemedies(r.data.remedies.map(remedyFrom));
    toast.success('Saved', { description: 'Nyaya Setu worked out the outer dates again.' });
  };
  const field = (k: keyof typeof v, label: string) => (
    <label className="grid gap-1 text-[12.5px] text-muted-foreground">{label}<Input type="date" value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} className={cn('h-9', FIELD_WIDTH.date)} /></label>
  );
  return (
    <Panel className="p-4">
      <p className="text-[13.5px] font-medium">Certified copy</p>
      <p className="text-[12.5px] text-muted-foreground">The time the copy takes is left out of the limitation period, so these dates move the outer dates.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {field('applied_on', 'Applied on')}
        {field('ready_on', 'Ready on')}
        {field('received_on', 'Received on')}
        <Button size="sm" variant="outline" onClick={save} disabled={busy || !dirty}>{busy && <Loader2 className="animate-spin" />}Save</Button>
      </div>
    </Panel>
  );
}

function Remedies({ matterId, remedies }: { matterId: string; remedies: Remedy[] }) {
  const now = useNow(60_000);
  const user = useUser();
  const today = localDate(new Date(now), user?.timezone || 'Asia/Kolkata');
  const [busy, setBusy] = React.useState('');
  const [done, setDone] = React.useState<Record<string, boolean>>({});
  const confirm = async (r: Remedy) => {
    if (!r.deadlines.length) { toast.error(`Nyaya Setu has not set this date on the ${terms().matter} yet.`); return; }
    setBusy(r.key);
    for (const d of r.deadlines) {
      const res = await osCall(`/matters/${matterId}/deadlines/${d}`, { json: { action: 'confirm' } });
      if (!res.ok) { setBusy(''); toast.error(callError(res)); return; }
    }
    setBusy('');
    setDone((x) => ({ ...x, [r.key]: true }));
    toast.success('Confirmed', { description: `The dates are on the ${terms().matter} and the reminders run.` });
  };
  return (
    <Panel className="p-4">
      <p className="text-[13.5px] font-medium">Remedies</p>
      {!remedies.length ? <p className="mt-1 text-[13px] text-muted-foreground">Nyaya Setu lists the remedies that fit once the result is recorded.</p> : (
        <ul className="mt-2 divide-y divide-line">
          {remedies.map((r) => {
            const ok = r.confirmed || done[r.key];
            const left = daysLeft(r.safe, today);
            return (
              <li key={r.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium">{r.name}{r.days ? <span className="ml-2 text-[12.5px] font-normal text-muted-foreground">{r.days} days</span> : null}</p>
                  <p className="text-[13px] nums">{remedyDates(r)}</p>
                  {left !== null && <p className={cn('text-[12.5px]', left < 0 ? 'text-blocked' : left <= 7 ? 'text-judgment' : 'text-muted-foreground')}>{left < 0 ? `The safe date passed ${-left} days ago` : left === 0 ? 'The safe date is today' : `${left} days to the safe date`}</p>}
                  {!ok && <p className="mt-0.5 text-[12.5px] text-judgment">{CALC_NOTE}</p>}
                  {r.source && <p className="text-[12px] text-muted-foreground">{r.source}</p>}
                </div>
                {ok ? <Pill tone="ok" icon={<Check className="size-3" />}>Confirmed</Pill>
                  : <Button size="sm" variant="outline" onClick={() => confirm(r)} disabled={!!busy}>{busy === r.key ? <Loader2 className="animate-spin" /> : <Check />}Confirm</Button>}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

const DECISIONS: [ClientInstruction['decision'], string][] = [['appeal', 'Appeal'], ['no_appeal', 'Do not appeal'], ['undecided', 'Undecided']];

function ClientAdvice({ matter, remedies }: { matter: ClosingMatter; remedies: Remedy[] }) {
  const ci = matter.client_instruction || null;
  const [decision, setDecision] = React.useState<ClientInstruction['decision'] | ''>(ci?.decision || '');
  const [note, setNote] = React.useState(ci?.note || '');
  const [busy, setBusy] = React.useState('');
  const [ack, setAck] = React.useState<{ payload: AckPayload } | null>(null);
  const draft = async () => {
    setBusy('draft');
    try {
      const options = remedies.map((r) => `${r.name} (${remedyDates(r)})`).join('; ');
      await osApi(`/matters/${matter.id}/objective`, { method: 'POST', json: { objective: `Draft a short note to the client on the options after the ${DISPOSAL_LABEL[matter.outcome?.disposal || ''] || 'final order'} and what each needs from them${options ? `: ${options}` : ''}. Hold it for my approval before anything is sent.` } });
      toast.success('Nyaya Setu is drafting the advice', { description: 'You approve the plan, then the note, before anything is sent.' });
    } catch (e: any) { toast.error(e?.message || 'Could not ask Nyaya Setu'); } finally { setBusy(''); }
  };
  const save = async (ackId?: string) => {
    if (!decision) return;
    setBusy('save');
    const r = await osCall<{ payload?: AckPayload; ack?: { payload?: AckPayload } }>(`/matters/${matter.id}/client-instruction`, { json: { decision, note: note.trim(), ...(ackId ? { ack: ackId } : {}) } });
    setBusy('');
    if (r.status === 428) {
      // "Do not appeal" stops the remedy reminders: acknowledge first.
      const payload = r.data?.payload || r.data?.ack?.payload || { action: 'Record the client\'s instruction not to appeal and stop the appeal reminders', fields: { decision: 'Do not appeal', note: note.trim() || '(none)', remedies: remedies.map((x) => x.name).join(', ') } };
      setAck({ payload });
      return;
    }
    if (!r.ok) { toast.error(callError(r)); return; }
    toast.success('Instruction recorded');
  };
  return (
    <Panel className="space-y-3 p-4">
      <div>
        <p className="text-[13.5px] font-medium">Advice to the client</p>
        <p className="text-[12.5px] text-muted-foreground">Nyaya Setu drafts a short note on the options. Nothing is sent without your approval.</p>
        <Button size="sm" variant="outline" className="mt-2" onClick={draft} disabled={!!busy}>{busy === 'draft' ? <Loader2 className="animate-spin" /> : <Sparkles />}Draft the advice</Button>
      </div>
      <div className="border-t border-line pt-3">
        <p className="text-[13.5px] font-medium">The client&apos;s instruction</p>
        {ci?.decision && <p className="text-[12.5px] text-muted-foreground">Recorded: {DECISIONS.find((d) => d[0] === ci.decision)?.[1]}{ci.on ? ` on ${fmt(ci.on)}` : ''}{ci.ack ? ', acknowledged' : ''}</p>}
        <div className="mt-2"><Segmented label="The client's instruction" value={decision as ClientInstruction['decision']} onChange={setDecision} options={DECISIONS} /></div>
        <Textarea aria-label="Note" placeholder="What the client said (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="mt-2 text-[13.5px]" />
        {decision === 'no_appeal' && <p className="mt-1 text-[12.5px] text-judgment">The appeal reminders stop only after you acknowledge this.</p>}
        <Button size="sm" className="mt-2" onClick={() => save()} disabled={!!busy || !decision}>{busy === 'save' && <Loader2 className="animate-spin" />}Save the instruction</Button>
      </div>
      {ack && (
        <AckSheet open onOpenChange={(o) => { if (!o) setAck(null); }} kind="no_appeal" payload={ack.payload} matter={matter.id}
          onGiven={async (a) => { setAck(null); await save(a.id); }} onCancel={() => setAck(null)} />
      )}
    </Panel>
  );
}

function Followups({ matter, kinds }: { matter: ClosingMatter; kinds: FollowupKind[] }) {
  const existing = matter.followups || [];
  const [busy, setBusy] = React.useState('');
  const call = async (kind: FollowupKind, action: 'open' | 'done' | 'drop') => {
    setBusy(`${kind}:${action}`);
    const r = await osCall(`/matters/${matter.id}/followups`, { json: { kind, action } });
    setBusy('');
    if (!r.ok) { toast.error(callError(r)); return; }
    toast.success(action === 'open' ? 'Set up. Nyaya Setu reminds you.' : action === 'done' ? 'Marked done' : 'Dropped');
  };
  const all = [...new Set([...existing.map((f) => f.kind), ...kinds])].filter((k) => FOLLOWUP_LABEL[k]);
  if (!all.length) return null;
  return (
    <Panel className="p-4">
      <p className="text-[13.5px] font-medium">Follow-ups</p>
      <p className="text-[12.5px] text-muted-foreground">Each keeps its own reminders, even after the {terms().matter} is closed.</p>
      <ul className="mt-2 divide-y divide-line">
        {all.map((k) => {
          const f = existing.find((x) => x.kind === k);
          return (
            <li key={k} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[13.5px]">{FOLLOWUP_LABEL[k].title}{f && <span className="ml-2"><Pill tone={f.status === 'done' ? 'ok' : f.status === 'dropped' ? 'muted' : 'primary'}>{f.status === 'open' ? 'Open' : f.status === 'done' ? 'Done' : 'Dropped'}</Pill></span>}</p>
                <p className="text-[12px] text-muted-foreground">{FOLLOWUP_LABEL[k].detail}{f?.due ? ` Due ${fmt(f.due)}.` : ''}</p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                {!f || f.status === 'dropped' ? <Button size="sm" variant="outline" onClick={() => call(k, 'open')} disabled={!!busy}>{busy === `${k}:open` ? <Loader2 className="animate-spin" /> : <Plus />}Set up</Button> : f.status === 'open' ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => call(k, 'done')} disabled={!!busy}><Check />Done</Button>
                    <Button size="sm" variant="ghost" onClick={() => call(k, 'drop')} disabled={!!busy}><X />Drop</Button>
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
