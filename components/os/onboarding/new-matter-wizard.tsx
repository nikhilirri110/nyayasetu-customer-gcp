'use client';
// New matter onboarding (plan §6.6): "the new-matter flow is where trust begins".
// Six calm steps with a progress rail, a review, then: open the matter →
// upload sources (per-file progress) → optional objective → the plan tab.
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, Loader2, Mic, ShieldAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Progress, Pill, LisaMark } from '@/components/os/ui';
import { useDirectory, useLiveList, useLiveRecord, useUser } from '@/lib/os/hooks';
import { osApi, pb } from '@/lib/os/pb';
import type { ClientRecord, FirmRecord, PlaybookRecord } from '@/lib/os/types';
import { ALL_STEPS, STEPS, emptyDraft, heardBody, heardErrors, validate, type Draft, type Errors, CLASSIFICATION_LABEL } from './draft';
import { ExecutionStep, IdentityStep, ObjectiveStep, PeopleStep, ReviewStep, SourcesStep, fmtBytes } from './steps';
import { IntakeMarks, type IntakeMark } from './fields';
import { IntakePanel } from './intake-panel';
import { NarrativeBox } from './narrative-box';
import { SimilarLessons, useLeadPrefill } from './lead';
import { FIELD_META, applyIntake, type IntakeField, type IntakeResult } from './intake';
import { useOptionalVoiceBridge } from '@/components/os/voice/voice-bridge';
import { useCountry } from '@/components/os/country';
import { causelistPrefill } from '@/components/os/causelist/confirm';
import { terms } from '@/lib/os/country';

const REVIEW = STEPS.length; // the review page, last in ALL_STEPS

type UploadState = { key: string; name: string; size: number; pct: number; status: 'waiting' | 'uploading' | 'done' | 'failed'; error?: string };
type Phase = 'idle' | 'creating' | 'uploading' | 'objective' | 'done' | 'error';
type SubmitOutcome =
  | { ok: true; id: string; objectiveError?: string }
  | { ok: false; stage: 'invalid' | 'create' | 'upload'; id?: string; error: string };

function uploadOne(matterId: string, file: File, folder: string, origin: string, onPct: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/os/matters/${matterId}/sources`);
    xhr.setRequestHeader('Authorization', `Bearer ${pb().authStore.token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Upload failed (${xhr.status})`;
      try { msg = JSON.parse(xhr.responseText)?.error || msg; } catch { /* keep default */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('Network error'));
    const fd = new FormData();
    fd.append('files', file, file.name);
    fd.append('folder', folder);
    fd.append('origin', origin);
    xhr.send(fd);
  });
}

const PHASE_SPOKEN: Record<Phase, string> = {
  idle: '', creating: 'The matter is being opened.', uploading: 'The matter is open; its documents are uploading.',
  objective: 'The matter is open; the objective is being sent to Nyaya Setu.', done: 'The matter is open.', error: 'Opening the matter hit a problem (shown on screen).',
};

/** What Nyaya Setu voice is told when opening the matter finishes. */
function spokenOutcome(o: SubmitOutcome, name: string): string {
  if (o.ok) {
    const obj = o.objectiveError ? ` The objective was not sent (${o.objectiveError}); it can be given again on the ${terms().matter}.` : '';
    return `${name} is open. The screen now shows its Plan tab.${obj} Tell the lawyer in one sentence. Do not call submit_new_matter again.`;
  }
  if (o.stage === 'upload') return `${name} is open, but some documents did not upload: ${o.error} The lawyer can retry on screen or add them from the ${terms().matter}.`;
  if (o.stage === 'invalid') return `The ${terms().matter} was not opened because something required is missing: ${o.error} Ask the lawyer for it.`;
  return `The ${terms().matter} was not opened: ${o.error} Tell the lawyer and offer to fix it (for example a different ${terms().matterNumber}). Do not retry until something changed.`;
}

export function NewMatterWizard() {
  const router = useRouter();
  const me = useUser();
  const { users, byId } = useDirectory();
  const { items: clients, loading: clientsLoading } = useLiveList<ClientRecord>('clients', { sort: 'name' });
  const { items: playbooks } = useLiveList<PlaybookRecord>('playbooks', { sort: 'name' });
  const { record: firm } = useLiveRecord<FirmRecord>('firms', me?.firm);
  const site = useCountry();

  const [d, setD] = React.useState<Draft>(emptyDraft);
  const [step, setStep] = React.useState(0);
  const [maxSeen, setMaxSeen] = React.useState(0);
  const [errors, setErrors] = React.useState<Errors>({});
  const [phase, setPhase] = React.useState<Phase>('idle');
  const [uploads, setUploads] = React.useState<UploadState[]>([]);
  const [matterId, setMatterId] = React.useState<string | null>(null);
  const [fatal, setFatal] = React.useState<string | null>(null);
  const topRef = React.useRef<HTMLDivElement>(null);
  const [intakeOpen, setIntakeOpen] = React.useState(false);
  const [marks, setMarks] = React.useState<{ fields: Record<string, IntakeMark>; steps: number[] }>({ fields: {}, steps: [] });
  const onMarks = React.useCallback((fields: Record<string, IntakeMark>, steps: number[]) => setMarks({ fields, steps }), []);
  // "Tell Nyaya Setu about it" marks its own values; the intake panel's win where both filled a field.
  const [told, setTold] = React.useState<{ fields: Record<string, IntakeMark>; steps: number[] }>({ fields: {}, steps: [] });
  const onToldMarks = React.useCallback((fields: Record<string, IntakeMark>, steps: number[]) => setTold({ fields, steps }), []);
  const allMarks = React.useMemo(() => ({ fields: { ...told.fields, ...marks.fields }, steps: [...new Set([...told.steps, ...marks.steps])] }), [told, marks]);
  const dir = React.useMemo(() => ({ clients, users, playbooks }), [clients, users, playbooks]);
  // /matters/new?intake=1 opens straight into intake.
  React.useEffect(() => { if (new URLSearchParams(window.location.search).get('intake')) setIntakeOpen(true); }, []);
  // From "This is my case" on a cause-list entry: case number, court and parties prefilled; the lawyer still opens it.
  React.useEffect(() => { const p = causelistPrefill(window.location.search); if (Object.keys(p).length) setD((x) => ({ ...x, ...p })); }, []);

  const set = React.useCallback((patch: Partial<Draft>) => { setD((p) => ({ ...p, ...patch })); }, []);

  // Sensible defaults once we know who is opening the matter.
  React.useEffect(() => {
    if (!me) return;
    setD((p) => ({
      ...p,
      responsiblePartner: p.responsiblePartner || (me.role === 'partner' ? me.id : ''),
      ai: { ...p.ai, responsible_attorney: p.ai.responsible_attorney || (me.role === 'partner' || me.role === 'associate' ? me.name : '') },
    }));
  }, [me]);

  const onPickClient = (c: ClientRecord | null) => {
    if (c?.ai_policy && Object.keys(c.ai_policy).length) {
      setD((p) => ({ ...p, ai: { ...p.ai, ...c.ai_policy, permitted_uses: c.ai_policy.permitted_uses || [], prohibited_uses: c.ai_policy.prohibited_uses || [] } }));
      toast.message(`Loaded ${c.name}’s data handling on file`);
    }
  };

  const go = (n: number) => {
    setStep(n);
    setMaxSeen((m) => Math.max(m, n));
    setErrors({});
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const next = () => {
    if (step < REVIEW) {
      const e = validate(step, d);
      if (Object.keys(e).length) { setErrors(e); return; }
      go(step + 1);
    }
  };
  const back = () => step > 0 && go(step - 1);
  const jump = (n: number) => {
    if (n <= maxSeen) {
      // Validate everything before the target so the review is never reached with gaps.
      for (let i = 0; i < n; i++) { const e = validate(i, d); if (Object.keys(e).length) { setStep(i); setErrors(e); return; } }
      go(n);
    }
  };

  const attorneys = users.filter((u) => u.role === 'partner' || u.role === 'associate');
  const clientLabel = d.clientMode === 'existing' ? clients.find((c) => c.id === d.clientId)?.name || '' : d.clientName;
  const canOpen = me && ['partner', 'associate', 'admin'].includes(me.role);

  /** Opens the matter; resolves with the outcome so Nyaya Setu voice can say what really happened. */
  const submit = async (): Promise<SubmitOutcome> => {
    for (let i = 0; i < REVIEW; i++) {
      const e = validate(i, d);
      if (Object.keys(e).length) { setStep(i); setErrors(e); return { ok: false, stage: 'invalid', error: `${STEPS[i].label}: ${Object.values(e).join('; ')}` }; }
    }
    const heard = heardErrors(d);
    if (Object.keys(heard).length) { setStep(REVIEW); setErrors(heard); return { ok: false, stage: 'invalid', error: `Court and client contact: ${Object.values(heard).join('; ')}` }; }
    setFatal(null);
    setPhase('creating');
    let id = matterId;
    try {
      if (!id) {
        const cc = d.deal.cc_name || d.deal.cc_firm || d.deal.cc_email ? { name: d.deal.cc_name, firm: d.deal.cc_firm, email: d.deal.cc_email } : undefined;
        const { cc_name, cc_firm, cc_email, ...dealRest } = d.deal;
        void cc_name; void cc_firm; void cc_email;
        const deal = Object.fromEntries(Object.entries({ ...dealRest, counterparty_counsel: cc }).filter(([, v]) => v));
        const res = await osApi<{ id: string }>('/matters', {
          method: 'POST',
          json: {
            ...(d.clientMode === 'existing' ? { client_id: d.clientId } : { client_name: d.clientName.trim() }),
            name: d.name.trim(), number: d.number.trim(), practice: d.practice, matter_type: d.matterType, jurisdictions: d.jurisdictions,
            region: d.region, classification: d.classification, team: d.team, walled_users: d.walled, responsible_partner: d.responsiblePartner || undefined,
            client_ai_policy: d.ai, execution_policy: d.exec, target_date: d.targetDate || undefined, deal, playbook: d.playbook || undefined,
            ...heardBody(d),
          },
        });
        id = res.id;
        setMatterId(id);
      }
    } catch (e: any) {
      const error = e?.message || `Could not open the ${terms().matter}`;
      setPhase('error'); setFatal(error); return { ok: false, stage: 'create', error };
    }

    // Sources: one request per file so each gets its own progress and failure.
    const pending = d.files.filter((f) => !uploads.some((u) => u.key === f.key && u.status === 'done'));
    if (d.files.length) {
      setPhase('uploading');
      setUploads((prev) => d.files.map((f) => prev.find((u) => u.key === f.key && u.status === 'done') || { key: f.key, name: f.path, size: f.file.size, pct: 0, status: 'waiting' }));
      let failed = 0;
      const queue = [...pending];
      const worker = async () => {
        while (queue.length) {
          const f = queue.shift()!;
          const upd = (p: Partial<UploadState>) => setUploads((prev) => prev.map((u) => (u.key === f.key ? { ...u, ...p } : u)));
          upd({ status: 'uploading', pct: 0, error: undefined });
          try { await uploadOne(id!, f.file, f.folder, f.origin || 'data_room', (pct) => upd({ pct })); upd({ status: 'done', pct: 100 }); }
          catch (e: any) { failed++; upd({ status: 'failed', error: e?.message }); }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      if (failed) {
        const error = `${failed} document${failed === 1 ? '' : 's'} could not be added. Retry, or continue and add them from the ${terms().matter}.`;
        setPhase('error'); setFatal(error); return { ok: false, stage: 'upload', id: id!, error };
      }
    }

    let objectiveError: string | undefined;
    if (d.objective.trim()) {
      setPhase('objective');
      try { await osApi(`/matters/${id}/objective`, { method: 'POST', json: { objective: d.objective.trim() } }); }
      catch (e: any) { objectiveError = e?.message || 'unknown error'; toast.error(`The ${terms().matter} is open, but the objective was not sent`, { description: objectiveError }); }
    }
    setPhase('done');
    if (bridge) bridge.lastOpened.current = { id: id!, name: d.name.trim() };
    await leadPrefill.converted(id!);
    toast.success(`${d.name} is open`, { description: d.objective.trim() && !objectiveError ? 'Nyaya Setu is compiling the plan.' : 'Add the objective when you’re ready.' });
    router.push(`/matters/${id}?tab=plan`);
    return { ok: true, id: id!, objectiveError };
  };

  const busy = phase === 'creating' || phase === 'uploading' || phase === 'objective' || phase === 'done';

  // ── Nyaya Setu voice: the pet fills and moves this form through the bridge ────
  const bridge = useOptionalVoiceBridge();
  const [incoming, setIncoming] = React.useState<{ files: File[]; n: number } | null>(null);
  // From an email lead (Inbox, Open new matter): the email goes to Nyaya Setu's intake panel.
  const leadPrefill = useLeadPrefill((file) => { setIncoming({ files: [file], n: Date.now() }); setIntakeOpen(true); });
  const voiceOwned = React.useRef<Partial<Record<IntakeField, string>>>({});
  const live = React.useRef({ d, step, dir, busy, go, next, submit, phase, uploads });
  live.current = { d, step, dir, busy, go, next, submit, phase, uploads };
  // Steps Nyaya Setu moves are expected; a step the lawyer moves means "your turn, Nyaya Setu".
  const voiceNav = React.useRef<number | null>(null);
  const firstStep = React.useRef(true);
  React.useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    if (voiceNav.current === step) { voiceNav.current = null; return; }
    const label = step === REVIEW ? 'the review page' : STEPS[step]?.label;
    const t = setTimeout(() => bridge?.notify(`The lawyer moved to ${label} themselves. Pick up the guidance from here.`), 1200);
    return () => clearTimeout(t);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const missing = (upTo = REVIEW) => {
    const out: string[] = [];
    for (let i = 0; i < upTo; i++) for (const msg of Object.values(validate(i, live.current.d))) out.push(`${STEPS[i].label}: ${msg}`);
    return out;
  };
  React.useEffect(() => {
    if (intakeOpen) document.body.setAttribute('data-intake-open', '');
    else document.body.removeAttribute('data-intake-open');
    return () => document.body.removeAttribute('data-intake-open');
  }, [intakeOpen]);
  React.useEffect(() => {
    if (!bridge) return;
    bridge.lastOpened.current = null; // a new form: "already open" no longer applies
    return bridge.registerForm({
      fill: (fields) => {
        const L = live.current;
        const known = fields.filter((f) => f.field in FIELD_META);
        const r: IntakeResult = {
          reply: '', summary: '', parties: [], facts: [], dates: [], questions: [],
          fields: known.map((f) => ({ field: f.field as IntakeField, value: f.value, confidence: 'high', source: 'voice', source_name: 'Voice', quote: f.value })),
        };
        const a = applyIntake(L.d, r, L.dir, voiceOwned.current);
        voiceOwned.current = a.owned;
        setD(a.draft);
        live.current.d = a.draft;
        const first = a.applied.reduce((m, x) => Math.min(m, x.step), 99);
        // Only jump back (to show a corrected field); never skip ahead past an unconfirmed step.
        if (first !== 99 && first < L.step && !L.busy) { voiceNav.current = first; L.go(first); }
        const label = (f: string) => FIELD_META[f as IntakeField]?.label || f;
        const parts: string[] = [];
        if (a.applied.length) parts.push(`Filled ${a.applied.map((x) => `${label(x.field)} = ${x.shown}`).join('; ')}.`);
        if (a.suggestions.length) parts.push(`Not changed because the lawyer typed a different value: ${a.suggestions.map((x) => label(x.field)).join(', ')}.`);
        const unknown = fields.filter((f) => !(f.field in FIELD_META) || (!a.applied.some((x) => x.field === f.field) && !a.suggestions.some((x) => x.field === f.field)));
        if (unknown.length) parts.push(`Could not use: ${unknown.map((f) => `${label(f.field)} "${f.value}"`).join(', ')} (no match, or already set).`);
        // Only a count here: the full list on every fill made the voice model nag.
        const gaps = missing();
        parts.push(gaps.length ? `${gaps.length} required item(s) remain; list them only if the lawyer asks (new_matter_step status).` : `Everything required is filled; the lawyer can review and open the ${terms().matter}.`);
        return parts.join(' ');
      },
      step: (action) => {
        const L = live.current;
        if (L.busy) return `${PHASE_SPOKEN[L.phase] || `The ${terms().matter} is being opened.`} The form cannot change now. Do not call submit_new_matter again.`;
        if (action === 'status') {
          const gaps = missing();
          return `On step ${Math.min(L.step, REVIEW) + 1} of ${REVIEW + 1} (${L.step === REVIEW ? 'Review' : STEPS[L.step].label}). ${gaps.length ? `Still required: ${gaps.slice(0, 5).join('; ')}.` : 'Everything required is filled.'}`;
        }
        if (action === 'back') { if (L.step > 0) { voiceNav.current = L.step - 1; L.go(L.step - 1); } return `Back to ${STEPS[Math.max(0, L.step - 1)].label}.`; }
        if (action === 'next') {
          if (L.step >= REVIEW) return 'Already on the review page.';
          const e = Object.values(validate(L.step, L.d));
          if (e.length) { L.next(); return `Cannot continue yet: ${e.join('; ')}.`; }
          voiceNav.current = L.step + 1;
          L.go(L.step + 1);
          return `Now on ${L.step + 1 >= REVIEW ? 'Review' : STEPS[L.step + 1].label}.`;
        }
        const gaps = missing();
        if (gaps.length) {
          const i = STEPS.findIndex((st) => gaps[0].startsWith(st.label));
          if (i >= 0) { voiceNav.current = i; L.go(i); }
          return `Not ready to review. Still required: ${gaps.slice(0, 5).join('; ')}.`;
        }
        voiceNav.current = REVIEW;
        L.go(REVIEW);
        return 'The review page is open.';
      },
      submit: async () => {
        const L = live.current;
        const gaps = missing();
        if (gaps.length) throw new Error(`Still required: ${gaps.slice(0, 5).join('; ')}.`);
        if (L.busy) return `${PHASE_SPOKEN[L.phase] || `Already opening the ${terms().matter}.`} Do not call submit_new_matter again; a note tells you when it is open.`;
        if (L.step !== REVIEW) { voiceNav.current = REVIEW; L.go(REVIEW); }
        const name = L.d.name.trim();
        const run = L.submit();
        // Wait for the real outcome (creating takes a second; uploads can take longer).
        // Never report "opening" as if it worked: a failure the model never hears about
        // makes it call submit again and again.
        const outcome = await Promise.race([run, new Promise<null>((r) => setTimeout(() => r(null), 25_000))]);
        if (!outcome) {
          void run.then((o) => bridge.notify(spokenOutcome(o, name)));
          return `${name} is being opened and its documents are still uploading. Tell the lawyer in one sentence and wait; a note tells you when it is open. Do not call submit_new_matter again.`;
        }
        if (!outcome.ok) throw new Error(spokenOutcome(outcome, name));
        return spokenOutcome(outcome, name);
      },
      snapshot: () => {
        const L = live.current;
        const d = L.d;
        const who = (id: string) => L.dir.users.find((u) => u.id === id)?.name || '';
        const client = d.clientMode === 'existing' ? L.dir.clients.find((c) => c.id === d.clientId)?.name || '' : d.clientName.trim();
        const filled = [
          client && `client ${client}${d.clientMode === 'new' ? ' (new client)' : ''}`,
          d.name.trim() && `${terms().matter} name ${d.name.trim()}`,
          d.number.trim() && `number ${d.number.trim()}`,
          `practice ${d.practice}`, d.matterType && `type ${d.matterType}`,
          d.jurisdictions.length && `jurisdictions ${d.jurisdictions.join(', ')}`,
          `region ${d.region}`,
          d.responsiblePartner && `responsible partner ${who(d.responsiblePartner)}`,
          d.team.length && `team ${d.team.map(who).filter(Boolean).join(', ')}`,
          d.walled.length && `${d.walled.length} screened`,
          `${d.files.length} document(s)`,
          d.objective.trim() ? `objective "${d.objective.trim().slice(0, 90)}"` : 'no objective yet',
          d.targetDate && `target ${d.targetDate}`,
        ].filter(Boolean).join('; ');
        const gaps = missing().map((g) => g.split(': ').slice(1).join(': ').split('.')[0]);
        const where = L.step === REVIEW ? 'Review page' : `${STEPS[L.step].label} (step ${L.step + 1} of ${ALL_STEPS.length})`;
        // No per-file counts: every change is sent to the voice model, and a steady stream of them made it keep talking.
        const status = L.phase !== 'idle' ? ` ${PHASE_SPOKEN[L.phase]}` : '';
        return `New ${terms().matter} form, ${where}. ${filled}.${gaps.length ? ` Missing: ${gaps.join('; ')}.` : ' Nothing required is missing.'}${status}`;
      },
      addFiles: (files) => {
        setIntakeOpen(true);
        setIncoming({ files, n: Date.now() });
        return 'Nyaya Setu is reading them and will fill the form from what it finds.';
      },
    });
  }, [bridge]);

  // Keyboard: ⌘/Ctrl + Enter continues.
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy) { e.preventDefault(); if (step === REVIEW) submit(); else next(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  if (me && !canOpen) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center">
        <ShieldAlert className="mx-auto size-6 text-muted-foreground" />
        <h1 className="mt-4 font-serif text-2xl">Only lawyers and administrators open {terms().matters}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ask the responsible partner to open the {terms().matter} and add you to the team.</p>
        <Button asChild variant="outline" size="sm" className="mt-6"><Link href="/matters">Back to {terms().matters}</Link></Button>
      </div>
    );
  }

  const pctDone = Math.round((Math.min(step, REVIEW) / REVIEW) * 100);

  return (
    <IntakeMarks.Provider value={allMarks.fields}>
    <div className={cn('transition-[padding] duration-200', intakeOpen && 'xl:pr-[400px]')}>
    <div ref={topRef} className="mx-auto flex w-full max-w-[1240px] flex-col gap-0 px-5 pt-8 pb-10 md:px-10 md:pt-12 lg:flex-row lg:gap-16">
      {/* Rail */}
      <aside className="lg:sticky lg:top-12 lg:w-64 lg:shrink-0 lg:self-start">
        <Link href="/matters" className="-ml-1 inline-flex h-8 items-center gap-1 rounded-md px-1 text-[13px] text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden />{terms().Matters}</Link>
        <h1 className="mt-3 font-serif text-[28px] leading-[1.15] tracking-[-0.015em] sm:text-[30px]">New {terms().matter}</h1>

        {/* Mobile: compact progress */}
        <div className="mt-5 lg:hidden">
          <div className="flex items-center justify-between text-xs"><span className="font-medium">{step === REVIEW ? 'Review' : STEPS[step].label}</span><span className="text-muted-foreground nums">Step {Math.min(step, REVIEW) + 1} of {ALL_STEPS.length}</span></div>
          <Progress value={step === REVIEW ? 100 : pctDone + 4} tone="ok" className="mt-2" />
        </div>

        <nav aria-label="Onboarding steps" className="mt-10 hidden lg:block">
          <ol className="relative space-y-1">
            {ALL_STEPS.map((s, i) => {
              const done = i < step && i <= maxSeen;
              const current = i === step;
              const reachable = i <= maxSeen && !busy;
              return (
                <li key={s.key}>
                  <button type="button" disabled={!reachable} onClick={() => jump(i)} aria-current={current ? 'step' : undefined}
                    className={cn('group flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors', reachable && !current && 'hover:bg-foreground/[0.04]', current && 'bg-card ring-1 ring-border')}>
                    <span className={cn('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold tabular-nums transition-colors',
                      done ? 'border-ok bg-ok text-white' : current ? 'border-primary text-primary' : 'text-muted-foreground')}>
                      {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className={cn('flex items-center gap-1.5 text-[13px] leading-5', current ? 'font-medium text-foreground' : done ? 'text-foreground' : 'text-muted-foreground')}>
                        {s.label}
                        {allMarks.steps.includes(i) && <span title="Filled in from intake" className="size-1.5 rounded-full bg-primary/70" />}
                      </span>
                      {current && <span className="mt-0.5 block text-xs text-muted-foreground">{s.short}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Live matter card */}
        <div className="mt-10 hidden rounded-xl border bg-card p-4 lg:block">
          <p className={cn('text-[14px] font-semibold leading-snug', !d.name && 'text-muted-foreground')}>{d.name || `Untitled ${terms().matter}`}</p>
          <p className="mt-1 truncate text-xs text-muted-foreground">{clientLabel || 'No client'}{d.number && <> · <span className="font-mono">{d.number}</span></>}</p>
          <div className="mt-3 flex flex-wrap gap-1">
            <Pill tone="muted">{CLASSIFICATION_LABEL[d.classification]}</Pill>
            {/* The site's own region goes without saying; only an exception earns a chip. */}
            {d.region !== site.code && <Pill tone="muted">{d.region === 'IN' ? 'India' : 'US'}</Pill>}
            {d.walled.length > 0 && <Pill tone="blocked">{d.walled.length} screened</Pill>}
            {d.files.length > 0 && <Pill tone="muted">{d.files.length} docs</Pill>}
            {d.ai.ai_permitted !== 'yes' && <Pill tone="judgment">AI {d.ai.ai_permitted === 'no' ? 'not permitted' : 'conditional'}</Pill>}
          </div>
        </div>
        {!intakeOpen && (
          <button type="button" onClick={() => setIntakeOpen(true)} disabled={busy}
            className="mt-5 flex w-full items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-left lg:mt-3 transition-colors hover:border-primary/40 hover:bg-primary/[0.03] disabled:opacity-50">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/[0.08]"><Mic className="size-3.5 text-primary" /></span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium leading-5 text-foreground">Start from a call</span>
              <span className="block text-xs text-muted-foreground">Or documents. Nyaya Setu fills the form.</span>
            </span>
          </button>
        )}
      </aside>

      {/* Step body: its title sits level with the page title in the rail. (A div: the shell already provides <main>.) */}
      <div className="min-w-0 flex-1 pt-10 lg:pt-11">
        {/* Kept mounted on every step so what Nyaya Setu filled stays marked; shown on the first. */}
        <div hidden={STEPS[step]?.key !== 'identity'}>
          <NarrativeBox d={d} setD={setD} dir={dir} onMarks={onToldMarks} disabled={busy} />
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
            {STEPS[step]?.key === 'identity' && <IdentityStep d={d} set={set} errors={errors} clients={clients} playbooks={playbooks} clientsLoading={clientsLoading} onPickClient={onPickClient} />}
            {STEPS[step]?.key === 'people' && <PeopleStep d={d} set={set} errors={errors} users={users} me={me} loading={!users.length} />}
            {STEPS[step]?.key === 'sources' && <SourcesStep d={d} set={set} errors={errors} />}
            {STEPS[step]?.key === 'execution' && <ExecutionStep d={d} set={set} errors={errors} />}
            {STEPS[step]?.key === 'objective' && <ObjectiveStep d={d} set={set} errors={errors} />}
            {(STEPS[step]?.key === 'identity' || step === REVIEW) && <SimilarLessons d={d} />}
            {step === REVIEW && (
              <ReviewStep d={d} set={set} firm={firm} clientLabel={clientLabel} onEdit={(n) => !busy && go(n)}
                userName={(id) => (id === me?.id ? `${me?.name} (you)` : byId(id)?.name || 'Unknown user')}
                playbookName={playbooks.find((p) => p.id === d.playbook)?.name} />
            )}
          </motion.div>
        </AnimatePresence>

        {/* Opening progress */}
        {phase !== 'idle' && (
          <section aria-live="polite" className="mt-10 rounded-xl border bg-card p-5">
            <div className="flex items-center gap-3">
              <LisaMark state={busy && phase !== 'done' ? 'running' : undefined} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {phase === 'creating' && `Opening the ${terms().matter} and recording the policies…`}
                  {phase === 'uploading' && `Adding sources: ${uploads.filter((u) => u.status === 'done').length} of ${uploads.length}`}
                  {phase === 'objective' && 'Giving Nyaya Setu the objective…'}
                  {phase === 'done' && `${terms().Matter} open. Taking you there…`}
                  {phase === 'error' && (matterId ? `The ${terms().matter} is open, with a problem` : `The ${terms().matter} was not opened`)}
                </p>
                {fatal && <p className="mt-0.5 text-xs text-blocked">{fatal}</p>}
              </div>
              {(busy && phase !== 'done') && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            </div>
            {uploads.length > 0 && (
              <ul className="mt-4 max-h-60 space-y-2 overflow-auto">
                {uploads.map((u) => (
                  <li key={u.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
                    <span className="flex min-w-0 items-center gap-1.5 truncate text-xs">
                      {u.status === 'done' ? <Check className="size-3 shrink-0 text-ok" /> : u.status === 'failed' ? <X className="size-3 shrink-0 text-blocked" /> : <span className="size-3 shrink-0" />}
                      <span className="truncate">{u.name}</span>
                    </span>
                    <span className={cn('font-mono text-xs tabular-nums', u.status === 'failed' ? 'text-blocked' : 'text-muted-foreground')}>{u.status === 'failed' ? 'failed' : u.status === 'waiting' ? fmtBytes(u.size) : `${u.pct}%`}</span>
                    {u.status !== 'waiting' && <Progress value={u.pct} tone={u.status === 'done' ? 'ok' : 'run'} className="col-span-2" />}
                    {u.error && <span className="col-span-2 text-xs text-blocked">{u.error}</span>}
                  </li>
                ))}
              </ul>
            )}
            {phase === 'error' && matterId && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" onClick={submit}>Retry</Button>
                <Button size="sm" variant="outline" onClick={() => router.push(`/matters/${matterId}?tab=plan`)}>Continue to the {terms().matter}</Button>
              </div>
            )}
          </section>
        )}
        {/* Footer actions: a floating glass toolbar over the form, inset so the Nyaya Setu orb's
            bottom corner (bottom-4 right-4, 48px) never sits on Continue; same height and baseline as the orb. */}
        <div className="glass-strong sticky bottom-4 z-20 mx-12 mt-12 rounded-2xl px-2.5 py-2 md:mx-8">
          <div className="flex items-center justify-between gap-3">
            <Button type="button" variant="ghost" size="sm" onClick={back} disabled={step === 0 || busy}><ArrowLeft />Back</Button>
            <span className="hidden text-xs text-muted-foreground sm:block">{step === REVIEW ? `Nothing is created until you open the ${terms().matter}` : <>Continue with <kbd className="rounded border bg-card/60 px-1 font-mono text-[10px]">Ctrl</kbd> <kbd className="rounded border bg-card/60 px-1 font-mono text-[10px]">↵</kbd></>}</span>
            {step < REVIEW ? (
              <Button type="button" size="sm" onClick={next}>{step === REVIEW - 1 ? 'Review' : 'Continue'}<ArrowRight /></Button>
            ) : (
              <Button type="button" size="sm" onClick={submit} disabled={busy || (phase === 'error' && !!matterId)}>
                {busy ? <Loader2 className="animate-spin" /> : <Check />}
                {d.objective.trim() ? `Open ${terms().matter} & brief Nyaya Setu` : `Open ${terms().matter}`}
              </Button>
            )}
          </div>
        </div>
      </div>

    </div>
    </div>
    <IntakePanel open={intakeOpen} onClose={() => setIntakeOpen(false)} d={d} setD={setD} dir={dir} onJump={(n) => !busy && go(n)} onMarks={onMarks} incoming={incoming} onRead={(summary) => bridge?.notify(summary)} />
    </IntakeMarks.Provider>
  );
}
