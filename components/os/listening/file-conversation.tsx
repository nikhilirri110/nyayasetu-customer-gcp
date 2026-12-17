'use client';
// Filing a conversation: either the matter Nyaya Setu matched ("This sounds like
// ... Add this conversation to it?") or a new matter, pre-filled with every
// value and the words it came from. Nothing is filed until the lawyer taps.
import * as React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useLiveRecord } from '@/lib/os/hooks';
import type { MatterRecord } from '@/lib/os/types';
import { COURT_LABEL, LANGUAGE_LABEL, type ConversationCandidate, type ConversationExtraction, type ConversationMatch } from '@/lib/os/types-pilot';
import { FIELD_META, SHORT_LABEL, type IntakeField } from '@/components/os/onboarding/intake';
import { NativeSelect, TextInput } from '@/components/os/onboarding/fields';
import { Btn } from '@/components/os/matter/bits';
import { fileAsNewMatter, fileToMatter, type NewMatterFields } from './api';
import { terms } from '@/lib/os/country';

export const matterTitle = (m: Pick<MatterRecord, 'name' | 'number'>) => (m.number ? `${m.name}, ${m.number}` : m.name);

/** The one next step, shown in the conversation's pinned bottom bar instead of inside the card. */
export interface PrimaryAction { label: string; run: () => void; busy: boolean }

/** Hands the card's primary action to the pinned bar while the card is on screen. */
function useBindAction(bind: ((a: PrimaryAction | null) => void) | undefined, label: string, busy: boolean, run: () => void) {
  const runRef = React.useRef(run);
  runRef.current = run;
  React.useEffect(() => {
    if (!bind) return;
    bind({ label, busy, run: () => runRef.current() });
    return () => bind(null);
  }, [bind, label, busy]);
}

export function MatchCard({ conversationId, match, started, onFiled, onReject, bindAction }: {
  conversationId: string; match: ConversationMatch; onFiled: (matter: string) => void; onReject: () => void;
  /** Listening was started from this matter. */
  started?: boolean;
  bindAction?: (a: PrimaryAction | null) => void;
}) {
  const { record: matter, loading } = useLiveRecord<MatterRecord>('matters', match.matter);
  const [busy, setBusy] = React.useState(false);
  const add = async () => {
    setBusy(true);
    try {
      const r = await fileToMatter(conversationId, match.matter);
      toast.success(`Added to ${matter?.name || `the ${terms().matter}`}`);
      onFiled(r?.matter || match.matter);
    } catch (e: any) {
      toast.error('The conversation was not added', { description: e?.message });
    } finally { setBusy(false); }
  };
  useBindAction(bindAction, `Add to ${matter?.name || match.name || `this ${terms().matter}`}`, busy || loading, () => { if (!busy && !loading) void add(); });
  return (
    <section aria-label={`Matching ${terms().matter}`} className="rounded-xl border bg-card p-5">
      {loading ? <div className="h-5 w-3/4 animate-pulse rounded bg-muted" /> : (
        <p className="text-[15px] leading-relaxed">
          {started ? 'Add this conversation to ' : 'This sounds like '}
          <span className="font-serif text-[16px] italic">{matter ? matterTitle(matter) : match.name ? matterTitle({ name: match.name, number: match.number || '' }) : `one of your ${terms().matters}`}</span>
          {started ? '?' : '. Add this conversation to it?'}
        </p>
      )}
      {match.reasons?.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[13px] text-muted-foreground">
          {match.reasons.slice(0, 4).map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {!bindAction && <Btn variant="primary" onClick={add} disabled={busy || loading}>{busy ? <Loader2 className="animate-spin" /> : <Check />}Add</Btn>}
        <Btn onClick={onReject} disabled={busy}>Not this {terms().matter}</Btn>
      </div>
    </section>
  );
}

/** Nyaya Setu was not sure (no match, or two matters too close to call): the near ones, each one tap to file to. */
export function Candidates({ conversationId, candidates, onFiled }: {
  conversationId: string; candidates: ConversationCandidate[]; onFiled: (matter: string) => void;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const add = async (c: ConversationCandidate) => {
    setBusy(c.matter);
    try {
      const r = await fileToMatter(conversationId, c.matter);
      toast.success(`Added to ${c.name || `the ${terms().matter}`}`);
      onFiled(r?.matter || c.matter);
    } catch (e: any) {
      toast.error('The conversation was not added', { description: e?.message });
    } finally { setBusy(null); }
  };
  return (
    <section aria-label={`Possible ${terms().matters}`} className="rounded-xl border bg-card p-5">
      <p className="text-[15px] font-medium">It could be one of these</p>
      <ul className="mt-3 divide-y">
        {candidates.slice(0, 3).map((c) => (
          <li key={c.matter} className="flex items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block text-[14px]">{matterTitle({ name: c.name || `A ${terms().matter}`, number: c.number || '' })}</span>
              {c.reasons?.length > 0 && <span className="block text-xs text-muted-foreground">{c.reasons.slice(0, 2).join('; ')}</span>}
            </span>
            <Btn className="h-8 shrink-0" onClick={() => add(c)} disabled={!!busy}>{busy === c.matter ? <Loader2 className="animate-spin" /> : <Check />}Add to this</Btn>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── New matter, pre-filled ────────────────────────────────────────────────
export interface FormRow { key: string; label: string; value: string; quote?: string; low?: boolean; required?: boolean; options?: [string, string][]; hint?: string; placeholder?: string }

// The keys the server's file-new takes (lib/os/conversation-server.ts newMatterInput):
// intake field names plus court_code, case_numbers, cnr, client_phone, client_language.
const EXTRA_LABEL: Record<string, string> = {
  court_code: 'Court', matter_type: 'Case type', case_numbers: 'Case numbers', cnr: 'CNR', client_phone: 'Client’s phone', client_language: 'Client’s language',
};
const OPTIONS: Record<string, [string, string][]> = {
  court_code: [['', 'Not known'], ...Object.entries(COURT_LABEL)],
  client_language: [['', 'Follow the client'], ...Object.entries(LANGUAGE_LABEL)],
  classification: [['privileged_confidential', 'Privileged and confidential'], ['confidential', 'Confidential'], ['internal', 'Internal']],
};
// Optional rows always shown, with what happens when they are left empty.
const OPTIONAL_HINT: Record<string, { hint: string; placeholder?: string }> = {
  matter_number: { get hint() { return `Optional. Leave it empty and the ${terms().matter} gets your firm’s next number.`; }, placeholder: 'Your firm’s next number' },
};
const FIRST: string[] = ['client_name', 'matter_name', 'matter_number', 'court_code', 'matter_type', 'case_numbers', 'cnr', 'client_phone', 'client_language'];
const REQUIRED = new Set(['client_name', 'matter_name']);
// The data region is the site's; Nyaya Setu never sets it from what was said.
const SKIP = new Set(['region']);

const labelOf = (k: string) => EXTRA_LABEL[k] || SHORT_LABEL[k as IntakeField] || FIELD_META[k as IntakeField]?.label || k.replace(/_/g, ' ');

/** One row per value Nyaya Setu found, with its quote; client and matter name are always asked. */
export function formRows(ex: ConversationExtraction | null | undefined): FormRow[] {
  const rows = new Map<string, FormRow>();
  for (const f of ex?.fields || []) {
    if (SKIP.has(f.field) || rows.has(f.field) || !String(f.value || '').trim()) continue;
    rows.set(f.field, { key: f.field, label: labelOf(f.field), value: String(f.value).trim(), quote: f.quote || undefined, low: f.confidence === 'low' });
  }
  const extra: Record<string, string | undefined> = {
    client_name: ex?.client_name, matter_name: ex?.matter_name,
    court_code: ex?.court_code || undefined, matter_type: ex?.case_type, case_numbers: ex?.case_numbers?.length ? ex.case_numbers.join(', ') : undefined,
    cnr: ex?.cnr, client_phone: ex?.client_phone, client_language: ex?.client_language || undefined,
  };
  const said = (k: string) => ex?.quotes?.[k === 'court_code' ? 'court' : k === 'matter_type' ? 'case_type' : k] || (k === 'court_code' ? ex?.court : '') || undefined;
  for (const [k, v] of Object.entries(extra)) if (v && !rows.has(k)) rows.set(k, { key: k, label: labelOf(k), value: v, quote: said(k) });
  for (const k of [...REQUIRED, 'matter_number', 'court_code', 'client_language']) if (!rows.has(k)) rows.set(k, { key: k, label: labelOf(k), value: '' });
  for (const r of rows.values()) {
    r.required = REQUIRED.has(r.key);
    if (OPTIONS[r.key]) r.options = OPTIONS[r.key];
    if (OPTIONAL_HINT[r.key]) Object.assign(r, OPTIONAL_HINT[r.key]);
  }
  const rank = (k: string) => { const i = FIRST.indexOf(k); return i >= 0 ? i : FIRST.length + Object.keys(FIELD_META).indexOf(k); };
  return [...rows.values()].sort((a, b) => rank(a.key) - rank(b.key));
}

/** The form's values as the API takes them: case numbers as a list, empty values left out. */
export function toFields(rows: FormRow[], values: Record<string, string>): NewMatterFields {
  const out: NewMatterFields = {};
  for (const r of rows) {
    const v = (values[r.key] ?? r.value).trim();
    if (!v) continue;
    out[r.key] = r.key === 'case_numbers' ? v.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean) : v;
  }
  return out;
}

export function NewMatterFromConversation({ conversationId, extraction, onFiled, bindAction }: {
  conversationId: string; extraction: ConversationExtraction | null | undefined; onFiled: (matter: string) => void;
  bindAction?: (a: PrimaryAction | null) => void;
}) {
  const rows = React.useMemo(() => formRows(extraction), [extraction]);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const val = (r: FormRow) => values[r.key] ?? r.value;

  const open = async () => {
    const missing = rows.filter((r) => r.required && val(r).trim().length < 2);
    if (missing.length) {
      setError(`Add the ${missing.map((r) => r.label.toLowerCase()).join(' and ')}.`);
      // The pinned button may be far from the form: take the lawyer to the first empty field.
      const el = document.getElementById(`nm-${missing[0].key}`);
      el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const r = await fileAsNewMatter(conversationId, toFields(rows, values));
      toast.success(`${val(rows.find((x) => x.key === 'matter_name')!) || `The ${terms().matter}`} is open`);
      onFiled(r.matter);
    } catch (e: any) {
      setError(e?.message || `The ${terms().matter} was not opened.`);
    } finally { setBusy(false); }
  };
  useBindAction(bindAction, `Open ${terms().matter}`, busy, () => { if (!busy) void open(); });

  return (
    <section aria-label={`New ${terms().matter}`} className="rounded-xl border bg-card p-5">
      <p className="text-[15px] font-medium">Open a new {terms().matter} with this?</p>
      <p className="mt-0.5 text-[13px] text-muted-foreground">Nyaya Setu filled these from the conversation. Change anything before you open it.</p>
      <dl className="mt-4 divide-y">
        {rows.map((r) => (
          <div key={r.key} className="grid gap-1.5 py-3 sm:grid-cols-[160px_1fr] sm:gap-4">
            <dt className="pt-2.5 text-[13px] text-muted-foreground">
              <label htmlFor={`nm-${r.key}`}>{r.label}{r.required && <span aria-hidden> *</span>}</label>
            </dt>
            <dd className="min-w-0">
              {r.options ? (
                <NativeSelect id={`nm-${r.key}`} value={val(r)} onChange={(e) => setValues((v) => ({ ...v, [r.key]: e.target.value }))}>
                  {r.options.map(([v, l]) => <option key={v || 'none'} value={v}>{l}</option>)}
                </NativeSelect>
              ) : (
                <TextInput id={`nm-${r.key}`} value={val(r)} onChange={(e) => setValues((v) => ({ ...v, [r.key]: e.target.value }))}
                  placeholder={r.placeholder} aria-invalid={!!error && r.required && val(r).trim().length < 2} />
              )}
              {r.hint && <p className="mt-1.5 text-xs text-muted-foreground">{r.hint}</p>}
              {r.quote && (
                <p className={cn('mt-1.5 text-xs leading-relaxed', r.low ? 'text-judgment' : 'text-muted-foreground')}>
                  {r.low && <span className="mr-1 font-medium">Check.</span>}
                  <q className="italic">{r.quote}</q>
                </p>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {error && <p role="alert" className="mt-3 text-[13px] text-blocked">{error}</p>}
      {!bindAction && (
        <div className="mt-4">
          <Btn variant="primary" onClick={open} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Check />}Open {terms().matter}</Btn>
        </div>
      )}
    </section>
  );
}
