'use client';

import { useState } from 'react';
import { CalendarPlus, Check, LoaderCircle, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PRACTICES, REGIONS, TEAM_SIZES } from '@/lib/demo-slots';
import { SlotPicker, formatSlot, icsHref } from './slot-picker';


type Status = { kind: 'idle' } | { kind: 'sending' } | { kind: 'done'; slot: string | null } | { kind: 'error'; message: string };
type FieldErrors = Partial<Record<string, string>>;

const input =
  'block h-11 w-full rounded-lg border border-foreground/12 bg-card px-3.5 text-[15px] text-foreground shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-colors placeholder:text-muted-foreground/70 hover:border-foreground/20 focus-visible:border-primary/50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/10 aria-[invalid=true]:border-blocked/60';

function Field({ id, label, optional, error, hint, children }: { id: string; label: string; optional?: boolean; error?: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 flex items-baseline justify-between text-[13.5px] font-medium text-foreground">
        {label}
        {optional ? <span className="text-[12px] font-normal text-muted-foreground">Optional</span> : null}
      </label>
      {children}
      {hint && !error ? <div id={`${id}-hint`} className="mt-1.5 text-[12.5px] text-muted-foreground">{hint}</div> : null}
      {error ? <p id={`${id}-error`} className="mt-1.5 text-[12.5px] text-blocked">{error}</p> : null}
    </div>
  );
}

export function DemoForm({ defaultTopic }: { defaultTopic?: string }) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [slot, setSlot] = useState<string | null>(null);
  const [takenBump, setTakenBump] = useState(0);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;

    const next: FieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email || '')) next.email = 'Enter a valid work email.';
    if (!data.name?.trim()) next.name = 'Enter your name.';
    if (!data.organization?.trim()) next.organization = 'Enter your organization.';
    if (!data.role?.trim()) next.role = 'Enter your role.';
    if (!data.practice) next.practice = 'Choose a practice or use case.';
    if (!data.region) next.region = 'Choose a region.';
    setErrors(next);
    if (Object.keys(next).length) {
      form.querySelector<HTMLElement>(`[name="${Object.keys(next)[0]}"]`)?.focus();
      return;
    }

    setStatus({ kind: 'sending' });
    try {
      const res = await fetch('/api/os/demo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, slot_start: slot || undefined, slot_tz: Intl.DateTimeFormat().resolvedOptions().timeZone, source: defaultTopic ? `landing:${defaultTopic}` : 'landing' }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; fields?: FieldErrors; slot_start?: string | null };
      if (!res.ok) {
        if (json.fields) setErrors(json.fields);
        if (res.status === 409) { setSlot(null); setTakenBump((n) => n + 1); }
        setStatus({ kind: 'error', message: json.error || 'We could not send your request. Please try again.' });
        return;
      }
      setStatus({ kind: 'done', slot: json.slot_start || null });
    } catch {
      setStatus({ kind: 'error', message: 'Network error. Please check your connection and try again.' });
    }
  }

  if (status.kind === 'done') {
    return (
      <div role="status" className="rounded-2xl border border-foreground/[0.08] bg-card p-8">
        <span className="grid size-10 place-items-center rounded-full bg-ok text-white">
          <Check className="size-5" strokeWidth={2.5} aria-hidden />
        </span>
        <h2 className="mt-6 font-serif text-[30px] leading-tight">{status.slot ? 'Your demo is booked.' : 'Request received.'}</h2>
        {status.slot ? (
          <>
            <p className="mt-3 text-[17px] font-medium">{formatSlot(status.slot)}</p>
            <p className="mt-2 max-w-[48ch] text-[15.5px] leading-relaxed text-muted-foreground">
              We will email the meeting link and a short agenda. Please keep confidential client information out of email to us.
            </p>
            <a href={icsHref(status.slot)} download="councilgpt-demo.ics" className="mt-6 inline-flex h-11 items-center gap-2 rounded-full border border-foreground/15 px-5 text-[14px] font-medium transition-colors hover:border-foreground/30">
              <CalendarPlus className="size-4" aria-hidden /> Add to calendar
            </a>
          </>
        ) : (
          <p className="mt-3 max-w-[48ch] text-[15.5px] leading-relaxed text-muted-foreground">
            We will reply by email to find a time. Please keep confidential client information out of email to us.
          </p>
        )}
      </div>
    );
  }

  const err = (k: string) => errors[k];
  const describedBy = (k: string, hint?: boolean) => (err(k) ? `${k}-error` : hint ? `${k}-hint` : undefined);

  return (
    <form noValidate onSubmit={onSubmit} className="relative rounded-2xl border border-foreground/[0.08] bg-card p-6 shadow-[0_24px_60px_-30px_rgba(20,40,30,0.3)] sm:p-8" aria-describedby="demo-privacy">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id="email" label="Work email" error={err('email')}>
            <input id="email" name="email" type="email" autoComplete="email" required className={input} aria-invalid={!!err('email')} aria-describedby={describedBy('email')} placeholder="you@firm.com" />
          </Field>
        </div>
        <Field id="name" label="Name" error={err('name')}>
          <input id="name" name="name" autoComplete="name" required className={input} aria-invalid={!!err('name')} aria-describedby={describedBy('name')} />
        </Field>
        <Field id="organization" label="Organization" error={err('organization')}>
          <input id="organization" name="organization" autoComplete="organization" required className={input} aria-invalid={!!err('organization')} aria-describedby={describedBy('organization')} />
        </Field>
        <Field id="role" label="Role" error={err('role')}>
          <input id="role" name="role" autoComplete="organization-title" required className={input} aria-invalid={!!err('role')} aria-describedby={describedBy('role')} placeholder="Partner, associate, operations" />
        </Field>
        <Field id="practice" label="Main practice" error={err('practice')}>
          <select id="practice" name="practice" required defaultValue={defaultTopic === 'mna' ? 'Corporate and M&A' : ''} className={cn(input, 'appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-10')} style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23888%27 stroke-width=%272%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")' }} aria-invalid={!!err('practice')} aria-describedby={describedBy('practice')}>
            <option value="" disabled>Select</option>
            {PRACTICES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </Field>
        <Field id="team_size" label="Team size" optional>
          <select id="team_size" name="team_size" defaultValue="" className={cn(input, 'appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-10')} style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23888%27 stroke-width=%272%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")' }}>
            <option value="">Prefer not to say</option>
            {TEAM_SIZES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </Field>
        <fieldset className="sm:col-span-2" aria-describedby={describedBy('region')}>
          <legend className="mb-1.5 text-[13.5px] font-medium">Region</legend>
          <div className="flex flex-wrap gap-2">
            {REGIONS.map((r) => (
              <label key={r} className="relative">
                <input type="radio" name="region" value={r} className="peer sr-only" />
                <span className="inline-flex h-10 cursor-pointer items-center rounded-full border border-foreground/12 px-4 text-[14px] transition-colors hover:border-foreground/25 peer-checked:border-primary peer-checked:bg-primary/[0.06] peer-checked:text-primary peer-focus-visible:ring-4 peer-focus-visible:ring-primary/15">
                  {r}
                </span>
              </label>
            ))}
          </div>
          {err('region') ? <p id="region-error" className="mt-1.5 text-[12.5px] text-blocked">{err('region')}</p> : null}
        </fieldset>
        <div className="min-w-0 sm:col-span-2">
          <SlotPicker value={slot} onChange={(v) => { setSlot(v); setErrors((e) => ({ ...e, slot_start: undefined })); }} refresh={takenBump} error={err('slot_start')} />
        </div>
        <div className="sm:col-span-2">
          <Field
            id="message"
            label="What would you like Nyaya Setu to handle?"
            optional
            hint={<span>For example: diligence on a data room, first-pass contract review, intake for new claims.</span>}
          >
            <textarea id="message" name="message" rows={4} maxLength={2000} className={cn(input, 'h-auto resize-y py-3 leading-relaxed')} aria-describedby={describedBy('message', true)} />
          </Field>
        </div>
        {/* Honeypot: invisible to people, tempting to bots. */}
        <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="website">Website</label>
          <input id="website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
      </div>

      <p id="demo-privacy" className="mt-6 flex items-start gap-2 rounded-lg bg-judgment-soft/60 px-3.5 py-3 text-[13px] text-foreground/80">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-judgment" aria-hidden />
        Do not submit confidential client information in this form.
      </p>

      {status.kind === 'error' ? (
        <p role="alert" className="mt-4 text-[13.5px] text-blocked">{status.message}</p>
      ) : null}

      <button
        type="submit"
        disabled={status.kind === 'sending'}
        className="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-medium text-background transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-70 sm:w-auto"
      >
        {status.kind === 'sending' ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
        {status.kind === 'sending' ? 'Booking' : slot ? 'Book this time' : 'Request a demo'}
      </button>
    </form>
  );
}
