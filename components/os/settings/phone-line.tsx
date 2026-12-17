'use client';
// Settings → Phone line: verify the mobile you call Nyaya Setu from, and set the phone PIN.
import * as React from 'react';
import { Loader2, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { terms } from '@/lib/os/country';

type Status = { enabled: boolean; line: string | null; phone: string | null; pin: boolean; voiceOn: boolean; consent: string; country?: 'US' | 'IN'; dial?: string };

const digits = (s: string) => s.replace(/\D/g, '');

/** "+14352666669" or "4352666669" -> "(435) 266-6669" while typing; other lengths as typed. */
function formatUs(raw: string) {
  const d = digits(raw).replace(/^1(?=\d{10})/, '').slice(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}
/** India: "+919848012345" or "098480 12345" -> "98480 12345" while typing. */
function formatIn(raw: string) {
  const d = digits(raw).replace(/^(91|0)(?=\d{10})/, '').slice(0, 10);
  return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}
/** Each site's line verifies numbers of its own country (+1 US, +91 India). */
const site = (s: Pick<Status, 'country'>) => (s.country === 'IN'
  ? { label: 'IN', dial: '+91', format: formatIn, placeholder: '98480 12345', national: (v: string) => digits(v).replace(/^(91|0)(?=\d{10})/, '') }
  : { label: 'US', dial: '+1', format: formatUs, placeholder: '(206) 555-0100', national: (v: string) => digits(v).replace(/^1(?=\d{10})/, '') });
const pretty = (e164: string | null) => (!e164 ? '' : e164.startsWith('+91') ? `+91 ${formatIn(e164)}` : `+1 ${formatUs(e164)}`);

export function PhoneLineSection() {
  const [s, setS] = React.useState<Status | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(() => osApi<Status>('/phone').then(setS).catch((e) => setError(e?.message || 'Could not load')), []);
  React.useEffect(() => { void load(); }, [load]);

  if (error) return <p className="text-sm text-muted-foreground">{error}</p>;
  if (!s) return <div className="h-24 animate-pulse rounded-xl bg-muted" aria-busy="true" />;
  if (!s.enabled) return <p className="text-sm text-muted-foreground">The phone line is not set up on this site yet.</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3.5 rounded-xl border bg-card px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/[0.07] text-primary"><Phone className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium">Call Nyaya Setu at <a className="nums underline-offset-2 hover:underline" href={`tel:${s.line}`}>{pretty(s.line)}</a></p>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">From your verified mobile: {terms().matters}, deadlines, approvals, drafts and call backs.</p>
        </div>
      </div>
      {!s.voiceOn && (
        <p role="status" className="rounded-lg bg-judgment-soft px-3.5 py-2.5 text-[13px] text-judgment">Nyaya Setu voice is off for your firm, so calls are not answered yet. An admin can turn it on in Admin, Model governance.</p>
      )}
      <NumberCard status={s} onChange={load} />
      {s.phone && <PinCard has={s.pin} onChange={load} />}
    </div>
  );
}

function NumberCard({ status, onChange }: { status: Status; onChange: () => void }) {
  const [editing, setEditing] = React.useState(!status.phone);
  const local = site(status);
  const [phone, setPhone] = React.useState('');
  const [consent, setConsent] = React.useState(false);
  const [pending, setPending] = React.useState<{ id: string; phone: string } | null>(null);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [wait, setWait] = React.useState(0);
  React.useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const call = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await osApi<{ id: string; phone: string }>('/phone', { method: 'POST', json: { action: 'call', phone: `${local.dial}${local.national(phone)}`, consent: true } });
      setPending(r); setCode(''); setWait(45);
    } catch (x: any) { setErr(x?.message || 'Could not place the call'); } finally { setBusy(false); }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    setBusy(true); setErr(null);
    try {
      await osApi('/phone', { method: 'POST', json: { action: 'confirm', id: pending.id, code } });
      toast.success('Number verified');
      setPending(null); setEditing(false); onChange();
    } catch (x: any) { setErr(x?.message || 'Could not verify'); } finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true);
    try { await osApi('/phone', { method: 'DELETE' }); toast.success('Number removed'); setEditing(true); onChange(); }
    catch (x: any) { toast.error(x?.message || 'Could not remove'); } finally { setBusy(false); }
  };

  if (status.phone && !editing) {
    return (
      <div className="flex items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4">
        <div>
          <p className="text-[14px] font-medium nums">{pretty(status.phone)}</p>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Verified. Call backs go only to this number.</p>
        </div>
        <div className="flex gap-1">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Change</Button>
          <Button variant="ghost" size="sm" onClick={remove} disabled={busy}>Remove</Button>
        </div>
      </div>
    );
  }

  if (pending) {
    return (
      <form onSubmit={confirm} className="space-y-4 rounded-xl border bg-card p-5">
        <div className="space-y-1.5">
          <Label htmlFor="ph-code">Enter the 6-digit code</Label>
          <p className="text-xs text-muted-foreground">
            Nyaya Setu is calling {pretty(pending.phone)} now and will read the code aloud.{' '}
            <button type="button" className="underline underline-offset-2" onClick={() => { setPending(null); setErr(null); }}>Change number</button>
          </p>
          <Input id="ph-code" value={code} onChange={(e) => setCode(digits(e.target.value).slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className="max-w-[10rem] font-mono tracking-widest" autoFocus />
        </div>
        {err && <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{err}</p>}
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" />}Verify</Button>
          {wait > 0
            ? <span className="text-xs text-muted-foreground">Call again in {wait}s</span>
            : <Button type="button" variant="ghost" size="sm" onClick={() => call()} disabled={busy}>Call me again</Button>}
        </div>
      </form>
    );
  }

  const ready = local.national(phone).length === 10 && consent;
  return (
    <form onSubmit={call} className="space-y-4 rounded-xl border bg-card p-5">
      <div className="space-y-1.5">
        <Label htmlFor="ph-number">Your mobile number</Label>
        <div className="flex h-10 max-w-xs items-stretch overflow-hidden rounded-lg border bg-background shadow-sm transition-[border-color,box-shadow] duration-200 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20 dark:border-input dark:bg-input/30">
          <span className="flex shrink-0 items-center gap-1.5 border-r bg-muted/50 px-3 text-sm whitespace-nowrap text-muted-foreground"><span className="text-[11px] font-semibold tracking-[0.06em]">{local.label}</span><span className="nums text-foreground">{local.dial}</span></span>
          <Input id="ph-number" value={phone} onChange={(e) => setPhone(local.format(e.target.value))} inputMode="tel" autoComplete="tel-national" placeholder={local.placeholder} className="h-full rounded-none border-0 bg-transparent px-3 shadow-none hover:border-0 focus-visible:ring-0 dark:bg-transparent" />
        </div>
        <p className="text-xs text-muted-foreground">Nyaya Setu calls once and reads you a 6-digit code.</p>
      </div>
      <label className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
        <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
        <span>{status.consent}</span>
      </label>
      {err && <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{err}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !ready}>{busy && <Loader2 className="animate-spin" />}Call me with a code</Button>
        {status.phone && <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>}
      </div>
    </form>
  );
}

function PinCard({ has, onChange }: { has: boolean; onChange: () => void }) {
  const [open, setOpen] = React.useState(!has);
  const [pin, setPin] = React.useState('');
  const [again, setAgain] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await osApi('/phone', { method: 'POST', json: { action: 'pin', pin } });
      toast.success('Phone PIN saved');
      setPin(''); setAgain(''); setOpen(false); onChange();
    } catch (x: any) { setErr(x?.message || 'Could not save'); } finally { setBusy(false); }
  };

  if (!open) {
    return (
      <div className="flex items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4">
        <div>
          <p className="text-[14px] font-medium">Phone PIN</p>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Set. Asked before Nyaya Setu reads {terms().matter} details or acts.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Change</Button>
      </div>
    );
  }

  const valid = /^\d{4,6}$/.test(pin) && pin === again;
  return (
    <form onSubmit={save} className="space-y-4 rounded-xl border bg-card p-5">
      <div>
        <p className="text-[14px] font-medium">Phone PIN</p>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">Asked when you call, before Nyaya Setu reads {terms().matter} details or acts. Its call backs never need it.</p>
      </div>
      <div className="grid max-w-sm gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ph-pin">PIN (4 to 6 digits)</Label>
          <Input id="ph-pin" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(digits(e.target.value).slice(0, 6))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ph-pin2">Again</Label>
          <Input id="ph-pin2" type="password" inputMode="numeric" autoComplete="new-password" value={again} onChange={(e) => setAgain(digits(e.target.value).slice(0, 6))} />
        </div>
      </div>
      {err && <p role="alert" className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">{err}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !valid}>{busy && <Loader2 className="animate-spin" />}Save PIN</Button>
        {has && <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>}
      </div>
    </form>
  );
}
