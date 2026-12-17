'use client';
// Nyaya Setu calls the client (India pilot 2.3). The lawyer's tap on "Call client" is
// the approval; the server records it in the audit trail, checks the number
// belongs to this matter's client and keeps calling hours. Here: the client's
// phone and language, the call button, and each call's status.
import * as React from 'react';
import { Loader2, Phone, PhoneCall } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useLiveList, useLiveRecord, useNow } from '@/lib/os/hooks';
import { dateTime, dedash, relTime } from '@/lib/os/format';
import { useCountry } from '@/components/os/country';
import { Dot } from '@/components/os/ui';
import { Btn } from '@/components/os/matter/bits';
import { NativeSelect, TextInput } from '@/components/os/onboarding/fields';
import type { ClientRecord, MatterRecord } from '@/lib/os/types';
import { LANGUAGE_LABEL, type ClientCallRecord, type ClientCallStatus, type ClientLanguage } from '@/lib/os/types-pilot';
import { clientCallAction, isPhone, normalisePhone, startClientCall, updateClient } from './api';

type PilotClient = ClientRecord;

const LANGS: [ClientLanguage, string][] = [['', 'Follow the client'], ['te', LANGUAGE_LABEL.te], ['hi', LANGUAGE_LABEL.hi], ['en', LANGUAGE_LABEL.en]];

export const CALL_STATUS: Record<ClientCallStatus, { label: string; tone: 'ok' | 'run' | 'judgment' | 'blocked' | 'muted' }> = {
  queued: { label: 'Waiting to call', tone: 'muted' },
  calling: { label: 'Nyaya Setu is on the call', tone: 'run' },
  completed: { label: 'Nyaya Setu spoke to the client', tone: 'ok' },
  no_answer: { label: 'No answer', tone: 'judgment' },
  rescheduled: { label: 'Client asked to be called later', tone: 'muted' },
  failed: { label: 'Could not call', tone: 'blocked' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
};

/** The phone and language fields, shared by the call form and the overview card. */
function PhoneFields({ phone, setPhone, language, setLanguage, idPrefix }: {
  phone: string; setPhone: (v: string) => void; language: ClientLanguage; setLanguage: (v: ClientLanguage) => void; idPrefix: string;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_170px]">
      <div>
        <label htmlFor={`${idPrefix}-phone`} className="mb-1 block text-xs text-muted-foreground">Client’s mobile</label>
        <TextInput id={`${idPrefix}-phone`} type="tel" inputMode="tel" autoComplete="off" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-lang`} className="mb-1 block text-xs text-muted-foreground">Language</label>
        <NativeSelect id={`${idPrefix}-lang`} value={language} onChange={(e) => setLanguage(e.target.value as ClientLanguage)}>
          {LANGS.map(([v, l]) => <option key={v || 'auto'} value={v}>{l}</option>)}
        </NativeSelect>
      </div>
    </div>
  );
}

export function ClientCallForm({ matterId, gapIds, conversationId, defaultPhone, onStarted }: {
  matterId: string; gapIds: string[]; conversationId?: string; defaultPhone?: string; onStarted?: (id: string) => void;
}) {
  const site = useCountry();
  const { record: matter } = useLiveRecord<MatterRecord>('matters', matterId);
  const { record: client } = useLiveRecord<PilotClient>('clients', matter?.client);
  const [phone, setPhone] = React.useState('');
  const [language, setLanguage] = React.useState<ClientLanguage>('');
  const [editing, setEditing] = React.useState(false);
  const [callMe, setCallMe] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Follows the client record until the lawyer changes something here.
  const touched = React.useRef(false);
  React.useEffect(() => {
    if (touched.current) return;
    setPhone(client?.phone || defaultPhone || '');
    setLanguage(client?.language || '');
    setEditing(!client?.phone);
  }, [client?.id, client?.phone, client?.language, defaultPhone]);
  const touch = <T,>(set: (v: T) => void) => (v: T) => { touched.current = true; set(v); };

  const call = async () => {
    const p = normalisePhone(phone, site.code);
    if (!isPhone(p)) { setError(`Enter the client’s mobile number${site.code === 'IN' ? ', for example +91 98765 43210' : ''}.`); return; }
    setError(null);
    setBusy(true);
    try {
      if (client && (p !== (client.phone || '') || language !== (client.language || ''))) await updateClient(client.id, { phone: p, language });
      const r = await startClientCall({ matter: matterId, gaps: gapIds, ...(conversationId ? { conversation: conversationId } : {}), client: client?.id, phone: p, ...(language ? { language } : {}), notify: callMe ? 'call' : 'push' });
      toast.success(`Nyaya Setu will call ${client?.name || 'the client'}`, { description: 'You will hear what the client said when the call ends.' });
      setEditing(false);
      onStarted?.(r.id);
    } catch (e: any) {
      setError(e?.message || 'The call was not started.');
    } finally { setBusy(false); }
  };

  const shown = normalisePhone(phone, site.code);
  return (
    <div className="space-y-3">
      {editing ? (
        <PhoneFields phone={phone} setPhone={touch(setPhone)} language={language} setLanguage={touch(setLanguage)} idPrefix="call" />
      ) : (
        <p className="flex flex-wrap items-center gap-x-2 text-[13px]">
          <Phone className="size-3.5 text-muted-foreground" aria-hidden />
          <span>{client?.name || 'Client'}</span>
          <span className="font-mono nums">{shown}</span>
          {language && <span className="text-muted-foreground">{LANGUAGE_LABEL[language as Exclude<ClientLanguage, ''>]}</span>}
          <button type="button" onClick={() => { touched.current = true; setEditing(true); }} className="text-xs font-medium text-primary hover:underline">Change</button>
        </p>
      )}
      <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <input type="checkbox" checked={callMe} onChange={(e) => setCallMe(e.target.checked)} className="size-3.5 accent-[var(--primary)]" />
        Call me with the result
      </label>
      {error && <p role="alert" className="text-[13px] text-blocked">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Btn variant="primary" onClick={call} disabled={busy || !gapIds.length}>{busy ? <Loader2 className="animate-spin" /> : <PhoneCall />}Call client</Btn>
        <span className="text-xs text-muted-foreground">Nyaya Setu introduces itself as your office’s assistant and asks only {gapIds.length === 1 ? 'this question' : `these ${gapIds.length} questions`}.</span>
      </div>
    </div>
  );
}

export function ClientCallList({ matterId, limit = 5, className }: { matterId: string; limit?: number; className?: string }) {
  const now = useNow(30_000);
  const { items, loading } = useLiveList<ClientCallRecord>('client_calls', { filter: `matter = "${matterId}"`, sort: '-created', limit });
  const [busy, setBusy] = React.useState<string | null>(null);
  if (loading || !items.length) return null;
  const act = async (c: ClientCallRecord, action: 'cancel' | 'retry') => {
    setBusy(c.id);
    try { await clientCallAction(c.id, action); toast.success(action === 'cancel' ? 'Call cancelled' : 'Nyaya Setu will try again'); }
    catch (e: any) { toast.error(e?.message || 'That did not work'); }
    finally { setBusy(null); }
  };
  return (
    <ul aria-label="Client calls" className={cn('divide-y rounded-xl border bg-card', className)}>
      {items.map((c) => {
        const st = CALL_STATUS[c.status] || CALL_STATUS.queued;
        const when = c.status === 'rescheduled' || (c.status === 'queued' && c.scheduled_for) ? c.scheduled_for : undefined;
        return (
          <li key={c.id} className="px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Dot tone={st.tone} pulse={c.status === 'calling'} />
              <span className="min-w-0 flex-1 text-[13.5px] font-medium">
                {st.label}
                {when && <span className="font-normal text-muted-foreground">, {c.status === 'queued' ? 'calling' : 'next call'} {dateTime(when)}</span>}
                {c.status === 'no_answer' && (c.attempts || 0) > 1 && <span className="font-normal text-muted-foreground">, tried {c.attempts} times</span>}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{relTime(c.created, now)}</span>
            </div>
            {c.summary && <p className="mt-1.5 pl-[18px] text-[13px] leading-relaxed text-foreground/85">{dedash(c.summary)}</p>}
            {(c.status === 'queued' || c.status === 'rescheduled' || c.status === 'no_answer' || c.status === 'failed' || c.status === 'cancelled') && (
              <div className="mt-2 flex gap-2 pl-[18px]">
                {(c.status === 'queued' || c.status === 'rescheduled') && <Btn variant="ghost" className="h-7 px-2" disabled={busy === c.id} onClick={() => act(c, 'cancel')}>Cancel call</Btn>}
                {(c.status === 'no_answer' || c.status === 'failed' || c.status === 'cancelled') && <Btn className="h-7 px-2" disabled={busy === c.id} onClick={() => act(c, 'retry')}>Try again</Btn>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Matter overview: the client's phone and language (editable) and Nyaya Setu's calls to them. */
export function ClientContactCard({ matter }: { matter: Pick<MatterRecord, 'id' | 'client'> }) {
  const site = useCountry();
  const { record: client, loading } = useLiveRecord<PilotClient>('clients', matter.client);
  const [editing, setEditing] = React.useState(false);
  const [phone, setPhone] = React.useState('');
  const [language, setLanguage] = React.useState<ClientLanguage>('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  if (loading || !client) return null;

  const edit = () => { setPhone(client.phone || ''); setLanguage(client.language || ''); setError(null); setEditing(true); };
  const save = async () => {
    const p = phone.trim() ? normalisePhone(phone, site.code) : '';
    if (p && !isPhone(p)) { setError('That number does not look right.'); return; }
    setBusy(true);
    try { await updateClient(client.id, { phone: p, language }); setEditing(false); toast.success('Saved'); }
    catch (e: any) { setError(e?.message || 'Not saved'); }
    finally { setBusy(false); }
  };

  return (
    <section aria-label="Client">
      <div className="flex items-center justify-between gap-3 pb-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">Client</h2>
        {!editing && <button type="button" onClick={edit} className="text-xs text-primary hover:underline">{client.phone ? 'Edit' : 'Add phone'}</button>}
      </div>
      <div className="rounded-xl border bg-card px-4 py-3">
        <p className="text-[13.5px] font-medium">{client.name}</p>
        {editing ? (
          <div className="mt-3 space-y-2">
            <PhoneFields phone={phone} setPhone={setPhone} language={language} setLanguage={setLanguage} idPrefix="client" />
            {error && <p role="alert" className="text-[13px] text-blocked">{error}</p>}
            <div className="flex gap-2">
              <Btn variant="primary" onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save</Btn>
              <Btn variant="ghost" onClick={() => setEditing(false)} disabled={busy}>Cancel</Btn>
            </div>
          </div>
        ) : (
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {client.phone ? <span className="font-mono nums text-foreground/85">{client.phone}</span> : 'No phone number'}
            {client.language && <> · {LANGUAGE_LABEL[client.language as Exclude<ClientLanguage, ''>]}</>}
          </p>
        )}
      </div>
      <ClientCallList matterId={matter.id} className="mt-3" />
    </section>
  );
}
