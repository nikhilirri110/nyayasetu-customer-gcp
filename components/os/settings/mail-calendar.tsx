'use client';
// Settings, Mail and calendar: the lawyer connects their own Google or
// Microsoft mailbox and calendar (lib/os/connectors/oauth.ts), and can turn on
// a private calendar feed (ICS) for any calendar app.
import * as React from 'react';
import { AlertTriangle, CalendarDays, HardDrive, Loader2, Mail, RefreshCw, Unplug } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { relTime } from '@/lib/os/format';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Pill } from '@/components/os/ui';
import { CopyField, RowSkeleton } from './primitives';
import { terms } from '@/lib/os/country';

type Vendor = 'google' | 'microsoft';
type Feature = 'mail' | 'calendar' | 'calendar_write' | 'drive';
interface Conn { id: string; vendor: Vendor; account_email: string; features: Feature[]; status: 'active' | 'needs_reconnect' | 'error' | 'disconnected'; last_error: string; last_mail_sync: string; last_cal_sync: string; connected_at: string; backfill_days: number }
interface State {
  connectors: Conn[];
  vendors: Record<Vendor, boolean>;
  firm: { mail: boolean; calendar: boolean; drive?: boolean };
  scopes: Record<Vendor, Record<Feature, string[]>>;
}

const VENDOR_NAME: Record<Vendor, string> = { google: 'Google', microsoft: 'Microsoft' };
const VENDOR_HINT: Record<Vendor, string> = { google: 'Gmail and Google Calendar', microsoft: 'Outlook and Microsoft 365 calendar' };
const FEATURE_LABEL: Record<Feature, string> = { mail: 'Mail', calendar: 'Calendar', calendar_write: 'Adds events', drive: 'Drive' };

export function useConnections() {
  const [data, setData] = React.useState<State | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(async () => {
    try { setData(await osApi<State>('/connectors')); setError(null); }
    catch (e: any) { setError(e?.message || 'Could not load connections'); }
  }, []);
  React.useEffect(() => { load(); }, [load]);
  return { data, error, reload: load };
}

export function MailCalendarSection() {
  const { data, error, reload } = useConnections();
  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4 text-[13.5px]">
        <span className="text-blocked">{error}</span>
        <Button variant="outline" size="sm" onClick={reload}><RefreshCw />Retry</Button>
      </div>
    );
  }
  if (!data) return <RowSkeleton rows={2} />;
  if (!data.firm.mail && !data.firm.calendar) {
    return <p className="pt-0.5 text-[13.5px] text-muted-foreground">Turned off for your firm. An admin can turn on Email triage or Calendar in Admin, Model governance.</p>;
  }
  const vendors = (['google', 'microsoft'] as Vendor[]).filter((v) => data.vendors[v]);
  if (!vendors.length) return <p className="pt-0.5 text-[13.5px] text-muted-foreground">Connections are not set up on this site yet.</p>;
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        {vendors.map((v) => {
          const c = data.connectors.find((x) => x.vendor === v);
          return c ? <Connected key={v} c={c} onChange={reload} /> : <Connect key={v} vendor={v} state={data} onChange={reload} />;
        })}
      </div>
      {data.firm.calendar && <CalendarFeed />}
    </div>
  );
}

function VendorIcon({ vendor }: { vendor: Vendor }) {
  return <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-[13px] font-semibold text-muted-foreground" aria-hidden>{vendor === 'google' ? 'G' : 'M'}</span>;
}

function Connected({ c, onChange }: { c: Conn; onChange: () => void }) {
  const [busy, setBusy] = React.useState<'sync' | 'off' | null>(null);
  const [confirm, setConfirm] = React.useState(false);
  const sync = async () => {
    setBusy('sync');
    try { await osApi(`/connectors/${c.id}`, { method: 'PATCH', json: { action: 'sync' } }); toast.success('Checking now', { description: 'New mail and events show up in a minute.' }); }
    catch (e: any) { toast.error(e?.message || 'Could not check now'); }
    finally { setBusy(null); }
  };
  const off = async () => {
    setBusy('off');
    try {
      const r = await osApi<{ revoked: boolean }>(`/connectors/${c.id}`, { method: 'DELETE' });
      toast.success(`${VENDOR_NAME[c.vendor]} disconnected`, { description: r.revoked ? 'Access was revoked at Google too.' : undefined });
      onChange();
    } catch (e: any) { toast.error(e?.message || 'Could not disconnect'); setBusy(null); }
  };
  const hasMail = c.features.includes('mail');
  const hasCal = c.features.includes('calendar') || c.features.includes('calendar_write');
  const trouble = c.status === 'needs_reconnect' || c.status === 'error' || !!c.last_error;
  return (
    <div className="rounded-xl border bg-card px-5 py-4">
      <div className="flex flex-wrap items-center gap-3.5">
        <VendorIcon vendor={c.vendor} />
        {/* Wide enough for the address and the sync line; the pills move under it on a phone. */}
        <div className="min-w-[13rem] flex-1">
          <p className="truncate text-[14px] font-medium">{c.account_email || VENDOR_NAME[c.vendor]}</p>
          <p className="mt-0.5 text-xs leading-[18px] text-muted-foreground first-letter:uppercase">
            {[hasMail && `mail ${c.last_mail_sync ? `checked ${relTime(c.last_mail_sync)}` : 'not checked yet'}`, hasCal && `calendar ${c.last_cal_sync ? `checked ${relTime(c.last_cal_sync)}` : 'not checked yet'}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {c.features.map((f) => <Pill key={f} tone="muted">{FEATURE_LABEL[f]}</Pill>)}
        </div>
      </div>
      {trouble && (
        <p className="mt-3 flex items-start gap-2 rounded-lg bg-judgment-soft px-3 py-2 text-[13px] leading-5 text-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-judgment" aria-hidden />
          <span>{c.status === 'needs_reconnect' ? (c.last_error || 'This connection ended. Disconnect and connect again.') : c.last_error || 'The last check failed. Nyaya Setu tries again shortly.'}</span>
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={sync} disabled={!!busy || c.status === 'needs_reconnect'}>{busy === 'sync' ? <Loader2 className="animate-spin" /> : <RefreshCw />}Check now</Button>
        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-blocked" onClick={() => setConfirm(true)} disabled={!!busy}>{busy === 'off' ? <Loader2 className="animate-spin" /> : <Unplug />}Disconnect</Button>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {VENDOR_NAME[c.vendor]}?</AlertDialogTitle>
            <AlertDialogDescription>
              Nyaya Setu stops reading {c.account_email || 'this account'} and removes its copy of its triage and calendar. Documents you imported stay in their {terms().matters}.{' '}
              {c.vendor === 'google' ? 'Access is revoked at Google too.' : 'Also remove Nyaya Setu at account.microsoft.com (personal) or myapps.microsoft.com (work).'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction onClick={off}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Connect({ vendor, state, onChange }: { vendor: Vendor; state: State; onChange: () => void }) {
  const [mail, setMail] = React.useState(state.firm.mail);
  const [cal, setCal] = React.useState(state.firm.calendar);
  const [write, setWrite] = React.useState(false);
  const [days, setDays] = React.useState('0');
  const [drive, setDrive] = React.useState(vendor === 'google' && !!state.firm.drive);
  const [busy, setBusy] = React.useState(false);
  const features: Feature[] = [...(mail && state.firm.mail ? ['mail' as const] : []), ...(cal && state.firm.calendar ? [write ? 'calendar_write' as const : 'calendar' as const] : []), ...(drive && vendor === 'google' && state.firm.drive ? ['drive' as const] : [])];
  const scopes = Array.from(new Set(features.flatMap((f) => state.scopes[vendor]?.[f] || [])));

  React.useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'cgpt-connector') return;
      setBusy(false);
      if (e.data.ok) { toast.success(e.data.message || 'Connected'); onChange(); }
      else toast.error(e.data.message || 'Not connected');
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [onChange]);

  const connect = async () => {
    setBusy(true);
    try {
      const { url } = await osApi<{ url: string }>('/connectors', { method: 'POST', json: { vendor, features, backfill_days: mail ? Number(days) : 0 } });
      const w = 520, h = 680;
      const popup = window.open(url, 'cgpt-connect', `width=${w},height=${h},left=${Math.max(0, (window.screen.width - w) / 2)},top=${Math.max(0, (window.screen.height - h) / 2)}`);
      if (!popup) { window.location.href = url; return; }
      // The popup reports back; if it is closed without finishing, stop waiting.
      const t = window.setInterval(() => { if (popup.closed) { window.clearInterval(t); setBusy(false); onChange(); } }, 800);
    } catch (e: any) {
      toast.error(e?.message || 'Could not start connecting');
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card px-5 py-4">
      <div className="flex items-center gap-3.5">
        <VendorIcon vendor={vendor} />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium">{VENDOR_NAME[vendor]}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{VENDOR_HINT[vendor]}</p>
        </div>
      </div>
      <div className="mt-4 space-y-2.5 text-[13.5px]">
        {state.firm.mail && (
          <label className="flex items-start gap-2.5">
            <Checkbox checked={mail} onCheckedChange={(v) => setMail(v === true)} className="mt-0.5" />
            <span><span className="inline-flex items-center gap-1.5 font-medium"><Mail className="size-3.5" aria-hidden />Mail</span><span className="block text-muted-foreground">Nyaya Setu reads new mail to sort it; it never sends. Replies are saved as drafts for you to send.</span></span>
          </label>
        )}
        {state.firm.mail && mail && (
          <div className="flex flex-wrap items-center gap-2 pl-6.5 text-[13px] text-muted-foreground">
            <span>Also sort the last</span>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger size="sm" className="h-8 w-[110px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {['0', '3', '7', '14'].map((d) => <SelectItem key={d} value={d}>{d === '0' ? 'none' : `${d} days`}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        {state.firm.calendar && (
          <label className="flex items-start gap-2.5">
            <Checkbox checked={cal} onCheckedChange={(v) => setCal(v === true)} className="mt-0.5" />
            <span><span className="inline-flex items-center gap-1.5 font-medium"><CalendarDays className="size-3.5" aria-hidden />Calendar</span><span className="block text-muted-foreground">Read only: your events show next to hearings and deadlines.</span></span>
          </label>
        )}
        {state.firm.calendar && cal && (
          <label className="flex items-start gap-2.5 pl-6.5">
            <Checkbox checked={write} onCheckedChange={(v) => setWrite(v === true)} className="mt-0.5" />
            <span><span className="font-medium">Add events to my calendar</span><span className="block text-muted-foreground">Only when you click Add to my calendar on a hearing or deadline.</span></span>
          </label>
        )}
        {vendor === 'google' && state.firm.drive && (
          <label className="flex items-start gap-2.5">
            <Checkbox checked={drive} onCheckedChange={(v) => setDrive(v === true)} className="mt-0.5" />
            <span><span className="inline-flex items-center gap-1.5 font-medium"><HardDrive className="size-3.5" aria-hidden />Google Drive</span><span className="block text-muted-foreground">Only the files you pick to add to a {terms().matter}. Nyaya Setu never sees the rest of your Drive.</span></span>
          </label>
        )}
      </div>
      {scopes.length > 0 && (
        <details className="mt-3 text-[12.5px]">
          <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">Permissions asked for</summary>
          <ul className="mt-1.5 space-y-0.5 font-mono text-[11.5px] text-muted-foreground">{scopes.map((s) => <li key={s}>{s.replace('https://www.googleapis.com/auth/', '')}</li>)}</ul>
        </details>
      )}
      {vendor === 'google' && <p className="mt-3 text-xs leading-5 text-muted-foreground">Google may show an unverified app warning while Nyaya Setu&apos;s Google review is pending; choose Advanced, then continue.</p>}
      <Button className="mt-4" size="sm" onClick={connect} disabled={busy || !features.length}>{busy && <Loader2 className="animate-spin" />}Connect {VENDOR_NAME[vendor]}</Button>
    </div>
  );
}

/* ── Calendar feed (ICS) ───────────────────────────────────────────────── */

function CalendarFeed() {
  const [state, setState] = React.useState<{ on: boolean; redact: boolean } | null>(null);
  const [url, setUrl] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => {
    try { setState(await osApi('/calendar/feed')); } catch { setState(null); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const make = async () => {
    setBusy(true);
    try { const r = await osApi<{ url: string }>('/calendar/feed', { method: 'POST', json: {} }); setUrl(r.url); await load(); }
    catch (e: any) { toast.error(e?.message || 'Could not create the link'); }
    finally { setBusy(false); }
  };
  const off = async () => {
    setBusy(true);
    try { await osApi('/calendar/feed', { method: 'DELETE' }); setUrl(null); await load(); toast.success('Calendar feed turned off'); }
    catch (e: any) { toast.error(e?.message || 'Could not turn it off'); }
    finally { setBusy(false); }
  };
  const redact = async (v: boolean) => {
    setState((s) => (s ? { ...s, redact: v } : s));
    try { await osApi('/calendar/feed', { method: 'PATCH', json: { redact: v } }); }
    catch (e: any) { toast.error(e?.message || 'Not changed'); load(); }
  };

  if (!state) return null;
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-[14px] font-medium">Calendar feed</h3>
        <p className="mt-0.5 text-[13px] text-muted-foreground">Hearings, deadlines and tasks in any calendar app, without connecting an account.</p>
      </div>
      {url && (
        <div className="space-y-2">
          <CopyField value={url} wrap emphasis label="Calendar feed link" />
          <p className="text-xs leading-5 text-muted-foreground">Shown once. Subscribe by URL: Google Calendar, Other calendars, From URL; Outlook, Add calendar, Subscribe from web; Apple Calendar, File, New Calendar Subscription. Anyone with the link sees these dates, so keep it private.</p>
        </div>
      )}
      {state.on && !url && <p className="text-[13px] text-muted-foreground">The feed is on. The link was shown when you made it; make a new one to see it again.</p>}
      {state.on && (
        <label className="flex items-center justify-between gap-4 rounded-lg border bg-card px-4 py-3 text-[13.5px]">
          <span><span className="font-medium">Hide client names</span><span className="block text-xs text-muted-foreground">The feed shows only &quot;Hearing&quot; or &quot;Deadline&quot;.</span></span>
          <Switch checked={state.redact} onCheckedChange={redact} aria-label="Hide client names in the feed" />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {!state.on ? (
          <Button variant="outline" size="sm" onClick={make} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Turn on</Button>
        ) : (
          <>
            <Button variant="outline" size="sm" onClick={make} disabled={busy} title="The old link stops working">{busy && <Loader2 className="animate-spin" />}New link</Button>
            <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-blocked" onClick={off} disabled={busy}>Turn off</Button>
          </>
        )}
      </div>
      {state.on && <p className="text-xs text-muted-foreground">A new link stops the old one.</p>}
    </div>
  );
}
