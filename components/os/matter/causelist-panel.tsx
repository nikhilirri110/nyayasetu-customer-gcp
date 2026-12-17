'use client';
// Matter, Court tab (India site): the High Court and case numbers the matter
// is listed under (POST /api/os/matters/:id/case-numbers), and where it has
// been listed on the Telangana and Andhra Pradesh High Court cause lists.
import * as React from 'react';
import { Loader2, ScrollText, X } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { useLiveList, useNow } from '@/lib/os/hooks';
import { localDate } from '@/lib/os/schedule-time';
import { benchLabel, COURTS, dayLabel, hallLabel, isRemoved, normaliseCaseNumber, type CauselistItemRecord } from '@/lib/os/causelist';
import { NATIVE_SELECT, Pill, SectionTitle } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useMatter } from './data';

const COURT_OPTIONS = [
  { value: '', label: 'Court not set' },
  { value: 'TSHC', label: 'Telangana High Court' },
  { value: 'APHC', label: 'Andhra Pradesh High Court' },
  { value: 'other', label: 'Another court' },
];

export function CauselistPanel() {
  const { matter } = useMatter();
  const now = useNow(60_000);
  const [court, setCourt] = React.useState('');
  const [numbers, setNumbers] = React.useState<string[]>([]);
  const [draft, setDraft] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (!matter) return;
    setCourt(matter.court_code || '');
    setNumbers(Array.isArray(matter.case_numbers) ? matter.case_numbers : []);
  }, [matter?.id, matter?.court_code, JSON.stringify(matter?.case_numbers || [])]); // eslint-disable-line react-hooks/exhaustive-deps
  const listed = useLiveList<CauselistItemRecord>('causelist_items', { filter: matter ? `matter = "${matter.id}"` : '', enabled: !!matter, sort: '-date', limit: 30 });
  if (!matter) return null;

  const pending = draft.trim();
  const normal = pending ? normaliseCaseNumber(pending) : null;
  const next = normal && !numbers.includes(normal) ? [...numbers, normal] : numbers;
  const savedNumbers = Array.isArray(matter.case_numbers) ? matter.case_numbers : [];
  const dirty = court !== (matter.court_code || '') || JSON.stringify(next) !== JSON.stringify(savedNumbers);
  const add = () => { if (normal) { setNumbers(next); setDraft(''); } };
  const save = async () => {
    if (pending && !normal) return;
    setSaving(true);
    try {
      const r = await osApi<{ court_code: string; case_numbers: string[] }>(`/matters/${matter.id}/case-numbers`, { method: 'POST', json: { court_code: court, case_numbers: next } });
      setNumbers(r.case_numbers); setDraft('');
      toast.success('Saved', { description: r.case_numbers.length && (r.court_code === 'TSHC' || r.court_code === 'APHC') ? 'Nyaya Setu looks for these numbers on the next cause lists.' : undefined });
    } catch (e: any) { toast.error(e?.message || 'Not saved'); } finally { setSaving(false); }
  };
  const today = localDate(new Date(now), 'Asia/Kolkata');

  return (
    <section>
      <SectionTitle><span className="inline-flex items-center gap-2"><ScrollText className="size-3.5" />Cause lists</span></SectionTitle>
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="High Court" value={court} onChange={(e) => setCourt(e.target.value)} className={NATIVE_SELECT}>
            {COURT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        {numbers.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Case numbers">
            {numbers.map((n) => (
              <li key={n} className="inline-flex items-center gap-1 rounded-full border py-1 pr-1 pl-3 text-[13px] nums">
                {n}
                <button type="button" onClick={() => setNumbers(numbers.filter((x) => x !== n))} aria-label={`Remove ${n}`} className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Add a case number" placeholder="W.P.No.1234 of 2026" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} maxLength={80} className="h-9 max-w-[260px]" aria-invalid={(!!pending && !normal) || undefined} />
          <Button size="sm" variant="outline" onClick={add} disabled={!normal || numbers.length >= 20}>Add</Button>
          <Button size="sm" onClick={save} disabled={!dirty || saving || (!!pending && !normal)} className="ml-auto">{saving && <Loader2 className="animate-spin" />}Save</Button>
        </div>
        {pending && <p className={cn('text-[12.5px]', normal ? 'text-muted-foreground' : 'text-blocked')}>{normal ? `Saved as ${normal}` : 'Write it as on the cause list, for example WP 1234/2026.'}</p>}
      </div>

      <div className="mt-4">
        {!listed.items.length
          ? <p className="text-[13px] text-muted-foreground">{listed.loading ? 'Loading listings' : 'Not seen on a cause list yet. Nyaya Setu reads the lists every evening and morning.'}</p>
          : (
            <ul className="divide-y divide-line">
              {listed.items.map((i) => {
                const removed = isRemoved(i);
                return (
                  <li key={i.id} className={cn('flex gap-3 py-2.5 text-[13px] leading-5', removed && 'opacity-70')}>
                    <div className="w-[6.5rem] shrink-0">
                      <div className="font-medium">{dayLabel(i.date, today)}</div>
                      <div className="text-muted-foreground nums">{hallLabel(i.court_hall)}, item {i.item_no}</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="nums">{i.case_number}</span>
                        {i.section && <span className="text-muted-foreground">· {i.section.toLowerCase()}</span>}
                        {removed && <Pill tone="judgment">Not in the latest list</Pill>}
                      </div>
                      <div className="truncate text-muted-foreground">{COURTS[i.court_code]?.short}{i.bench?.length ? ` · ${benchLabel(i.bench)}` : ''}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </section>
  );
}
