'use client';
// Settings, Brief and reminders: the lawyer's own morning and end-of-day brief
// (in their time zone; on Today always, by email if they want) and email
// reminders before hearings and filing deadlines. All off by default.
import * as React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RowSkeleton } from './primitives';
import { FIELD_WIDTH } from '@/components/os/ui';
import { terms } from '@/lib/os/country';

interface Slot { enabled: boolean; at: string; email: boolean; weekdays: number[]; next_run?: string }
interface Settings { timezone: string; firm_on: boolean; morning: Slot; evening: Slot; reminders: { enabled: boolean } }

const ZONES = ['Asia/Kolkata', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Asia/Dubai', 'Asia/Singapore'];
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const;

export function BriefSettingsSection() {
  const [s, setS] = React.useState<Settings | null>(null);
  const [saved, setSaved] = React.useState<Settings | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => {
    try { const r = await osApi<Settings>('/briefs/settings'); setS(r); setSaved(r); setError(null); }
    catch (e: any) { setError(e?.message || 'Could not load your brief settings'); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const zones = React.useMemo(() => {
    const local = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
    return Array.from(new Set([...(s?.timezone ? [s.timezone] : []), ...(local ? [local] : []), ...ZONES]));
  }, [s?.timezone]);

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4 text-[13.5px]">
        <span className="text-blocked">{error}</span>
        <Button variant="outline" size="sm" onClick={load}><RefreshCw />Retry</Button>
      </div>
    );
  }
  if (!s) return <RowSkeleton rows={2} />;

  const dirty = JSON.stringify(s) !== JSON.stringify(saved);
  const save = async () => {
    setBusy(true);
    try {
      const slot = (x: Slot) => ({ enabled: x.enabled, at: x.at, email: x.email, weekdays: x.weekdays });
      await osApi('/briefs/settings', { method: 'PUT', json: { timezone: s.timezone, morning: slot(s.morning), evening: slot(s.evening), reminders: s.reminders } });
      toast.success('Saved');
      await load();
    } catch (e: any) { toast.error(e?.message || 'Not saved'); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
        <span className="text-muted-foreground">Time zone</span>
        <Select value={s.timezone} onValueChange={(v) => setS({ ...s, timezone: v })}>
          <SelectTrigger size="sm" className="min-w-[220px]"><SelectValue /></SelectTrigger>
          <SelectContent>{zones.map((z) => <SelectItem key={z} value={z}>{z.replace(/_/g, ' ')}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="divide-y rounded-xl border bg-card">
        <SlotRow title="Morning brief" body="Hearings, deadlines and what needs you in the next two days." slot={s.morning} tz={s.timezone} onChange={(m) => setS({ ...s, morning: m })} />
        <SlotRow title="End-of-day brief" body="What is on tomorrow and what is still waiting." slot={s.evening} tz={s.timezone} onChange={(e) => setS({ ...s, evening: e })} />
        <div className="flex items-center gap-6 px-5 py-4">
          <div className="min-w-0 flex-1">
            <label htmlFor="brief-reminders" className="text-[14px] font-medium">Deadline reminders</label>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">Email 3 days and 1 day before hearings and filing deadlines on your {terms().matters}.</p>
          </div>
          <Switch id="brief-reminders" checked={s.reminders.enabled} onCheckedChange={(v) => setS({ ...s, reminders: { enabled: v } })} aria-label="Deadline reminders" />
        </div>
      </div>
      <Button size="sm" onClick={save} disabled={busy || !dirty}>{busy && <Loader2 className="animate-spin" />}Save</Button>
    </div>
  );
}

function SlotRow({ title, body, slot, tz, onChange }: { title: string; body: string; slot: Slot; tz: string; onChange: (s: Slot) => void }) {
  const id = title.toLowerCase().replace(/\W+/g, '-');
  const next = slot.enabled && slot.next_run ? new Date(String(slot.next_run).replace(' ', 'T')) : null;
  const toggleDay = (d: number) => {
    const all = slot.weekdays.length ? slot.weekdays : DAYS.map(([n]) => n);
    const set = new Set(all);
    if (set.has(d)) set.delete(d); else set.add(d);
    // Every day selected is stored as "every day".
    onChange({ ...slot, weekdays: set.size === 7 || set.size === 0 ? [] : [...set].sort() });
  };
  const on = (d: number) => !slot.weekdays.length || slot.weekdays.includes(d);
  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-6">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="text-[14px] font-medium">{title}</label>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{body}</p>
        </div>
        <Switch id={id} checked={slot.enabled} onCheckedChange={(v) => onChange({ ...slot, enabled: v })} aria-label={title} />
      </div>
      {slot.enabled && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2.5 text-[13px]">
          <Input type="time" value={slot.at} onChange={(e) => onChange({ ...slot, at: e.target.value })} className={cn('h-8 shrink-0', FIELD_WIDTH.time)} aria-label={`${title} time`} />
          {/* Phones: seven equal columns on one row; wider screens: chips. */}
          <div className="grid w-full grid-cols-7 gap-1 sm:flex sm:w-auto sm:flex-wrap" role="group" aria-label={`${title} days`}>
            {DAYS.map(([n, label]) => (
              <button key={n} type="button" aria-pressed={on(n)} onClick={() => toggleDay(n)}
                className={cn('h-7 rounded-full border px-0 text-[12px] transition-colors sm:px-2.5', on(n) ? 'border-primary/35 bg-accent-soft font-medium text-foreground' : 'border-line text-muted-foreground hover:text-foreground')}>
                {label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-muted-foreground">
            <Checkbox checked={slot.email} onCheckedChange={(v) => onChange({ ...slot, email: v === true })} />Also email it
          </label>
          {next && Number.isFinite(next.getTime()) && <span className="text-xs text-muted-foreground">Next: {next.toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>}
        </div>
      )}
    </div>
  );
}
