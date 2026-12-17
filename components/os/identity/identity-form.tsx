'use client';
// Advocate identity (spec section 3): names as cause lists print them (with
// suggested spellings), identity numbers of any format with their kind, the
// courts the advocate practises in (primary first), and the mobile number OTPs
// go to. Used by the first sign-in step and by Settings. Saves through
// POST /api/os/profile/identity; before that endpoint is live, the names and
// the enrolment number still save through the earlier cause-list endpoint.
import * as React from 'react';
import { Loader2, Plus, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { pb } from '@/lib/os/pb';
import { validCauselistName } from '@/lib/os/causelist';
import type { AdvocateIdKind, IdentityUser, PractiseCourt } from '@/components/os/round2-types';
import { NATIVE_SELECT } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { osCall, notThereYet } from '@/components/os/round2-api';
import { DISTRICTS, HIGH_COURTS, ID_KIND_LABEL, ID_PLACEHOLDER, cleanCourts, cleanIds, courtsInOrder, identityBody, savedIdentity, suggestSpellings, validMobile } from './identity';

type IdRow = { key: number; kind: AdvocateIdKind; label: string; value: string };
let seq = 0;
const row = (kind: AdvocateIdKind = 'enrolment', value = '', label = ''): IdRow => ({ key: ++seq, kind, label, value });

export function IdentityForm({ user, onSaved, submitLabel = 'Save', secondary }: { user: IdentityUser | null; onSaved?: () => void; submitLabel?: string; secondary?: React.ReactNode }) {
  const [names, setNames] = React.useState<string[]>([]);
  const [draft, setDraft] = React.useState('');
  const [ids, setIds] = React.useState<IdRow[]>([row()]);
  const [courts, setCourts] = React.useState<PractiseCourt[]>([]);
  const [mobile, setMobile] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!user) return;
    const s = savedIdentity(user);
    setNames(s.names);
    setIds(s.ids.length ? s.ids.map((i) => row(i.kind, i.value, i.label || '')) : [row()]);
    setCourts(courtsInOrder(s.courts));
    setMobile(s.mobile);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <div className="h-10 w-full animate-pulse rounded-lg bg-muted" aria-busy="true" />;

  const pending = draft.trim();
  const draftBad = !!pending && !validCauselistName(pending);
  const allNames = pending && !draftBad && !names.some((n) => n.toLowerCase() === pending.toLowerCase()) ? [...names, pending] : names;
  const suggestions = suggestSpellings(user.name || '', names).filter(validCauselistName).slice(0, 4);
  const mobileBad = !validMobile(mobile);

  const addName = (n: string) => { if (!n || !validCauselistName(n) || names.length >= 10) return; if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) setNames([...names, n]); };
  const setRow = (key: number, patch: Partial<IdRow>) => setIds((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draftBad || mobileBad) return;
    setSaving(true);
    try {
      const advocate_ids = cleanIds(ids);
      const body = identityBody({ names: allNames, ids: advocate_ids, courts: cleanCourts(courts), mobile });
      let r = await osCall('/profile/identity', { json: body });
      if (notThereYet(r)) {
        // Earlier endpoint: names and the enrolment number only.
        const enrolment = advocate_ids.find((i) => i.kind === 'enrolment')?.value || '';
        r = await osCall('/profile/causelist', { json: { names: allNames, enrolment_no: enrolment } });
        if (r.ok) toast.success('Saved your names and enrolment number', { description: 'Courts and other numbers save once this site has the update.' });
      } else if (r.ok) toast.success('Saved', { description: allNames.length ? 'Nyaya Setu looks for these names on the next cause lists.' : undefined });
      if (!r.ok) throw new Error(r.error);
      setNames(allNames); setDraft('');
      await pb().collection('users').authRefresh().catch(() => {});
      onSaved?.();
    } catch (err: any) {
      toast.error(err?.message || 'Could not save');
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={save} className="space-y-8">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium"><label htmlFor="id-name">Name as printed on cause lists</label></legend>
        <p className="text-[12.5px] text-muted-foreground">Add each spelling the lists use. Initials, dots and order are fine.</p>
        {names.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Your names on cause lists">
            {names.map((n) => (
              <li key={n} className="inline-flex items-center gap-1 rounded-full border bg-card py-1 pr-1 pl-3 text-[13px]">
                {n}
                <button type="button" onClick={() => setNames(names.filter((x) => x !== n))} aria-label={`Remove ${n}`} className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input id="id-name" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!draftBad) { addName(pending); setDraft(''); } } }} maxLength={120} placeholder="T. Hemanth Kumar" aria-invalid={draftBad || undefined} className="max-w-[320px]" />
          <Button type="button" size="sm" variant="outline" onClick={() => { addName(pending); setDraft(''); }} disabled={!pending || draftBad || names.length >= 10}><Plus />Add</Button>
        </div>
        {draftBad && <p className="text-[12.5px] text-blocked">Use letters, spaces and dots, with at least one full word.</p>}
        {suggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1" aria-label="Suggested spellings">
            <span className="text-[12.5px] text-muted-foreground">Suggested:</span>
            {suggestions.map((s) => (
              <button key={s} type="button" onClick={() => addName(s)} className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed px-2.5 text-[12.5px] text-muted-foreground hover:border-primary/40 hover:text-foreground">
                <Plus className="size-3" />{s}
              </button>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Identity numbers</legend>
        <p className="text-[12.5px] text-muted-foreground">Type them any way you like. TS 1234 2015 and TS/1234/2015 are the same number.</p>
        <ul className="space-y-2">
          {ids.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-2">
              <select aria-label="Kind of number" value={r.kind} onChange={(e) => setRow(r.key, { kind: e.target.value as AdvocateIdKind })} className={cn(NATIVE_SELECT, 'max-w-[260px]')}>
                {(Object.keys(ID_KIND_LABEL) as AdvocateIdKind[]).map((k) => <option key={k} value={k}>{ID_KIND_LABEL[k]}</option>)}
              </select>
              {r.kind === 'other' && <Input aria-label="What this number is" value={r.label} onChange={(e) => setRow(r.key, { label: e.target.value })} maxLength={60} placeholder="What it is" className="h-9 w-40" />}
              <Input aria-label="Number" value={r.value} onChange={(e) => setRow(r.key, { value: e.target.value })} maxLength={60} placeholder={ID_PLACEHOLDER[r.kind]} className="h-9 w-48" />
              {ids.length > 1 && <button type="button" onClick={() => setIds(ids.filter((x) => x.key !== r.key))} aria-label="Remove this number" className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><X className="size-4" /></button>}
            </li>
          ))}
        </ul>
        {ids.length < 8 && <Button type="button" size="sm" variant="ghost" onClick={() => setIds([...ids, row('tshc_code')])}><Plus />Add another number</Button>}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Courts I practise in</legend>
        <p className="text-[12.5px] text-muted-foreground">The primary court&apos;s cause lists and portals come first.</p>
        <CourtsPicker courts={courts} onChange={setCourts} />
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="id-mobile">Mobile number for court portals</Label>
        <p className="text-[12.5px] text-muted-foreground">Optional. Only used to show you which number the portal&apos;s codes go to.</p>
        <Input id="id-mobile" type="tel" inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} maxLength={20} placeholder="98490 12345" aria-invalid={mobileBad || undefined} className="max-w-[220px]" />
        {mobileBad && <p className="text-[12.5px] text-blocked">That does not look like a mobile number.</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={saving || draftBad || mobileBad}>{saving && <Loader2 className="animate-spin" />}{submitLabel}</Button>
        {secondary}
      </div>
    </form>
  );
}

function CourtsPicker({ courts, onChange }: { courts: PractiseCourt[]; onChange: (c: PractiseCourt[]) => void }) {
  const [kind, setKind] = React.useState<'' | 'TSHC' | 'APHC' | 'district'>('');
  const [state, setState] = React.useState<'TS' | 'AP'>('TS');
  const [district, setDistrict] = React.useState('');
  const [custom, setCustom] = React.useState('');
  const has = (name: string) => courts.some((c) => c.name.toLowerCase() === name.toLowerCase());
  const add = () => {
    let c: PractiseCourt | null = null;
    if (kind === 'TSHC' || kind === 'APHC') c = { code: kind, name: HIGH_COURTS.find((h) => h.code === kind)!.name, primary: false };
    if (kind === 'district') {
      const d = custom.trim() || district;
      if (d) c = { code: 'district', district: d, name: custom.trim() ? d : `${d} district courts`, primary: false };
    }
    if (!c || has(c.name)) return;
    onChange(cleanCourts([...courts, { ...c, primary: !courts.length }]));
    setKind(''); setDistrict(''); setCustom('');
  };
  const makePrimary = (name: string) => onChange(courtsInOrder(courts.map((c) => ({ ...c, primary: c.name === name }))));
  const remove = (name: string) => onChange(cleanCourts(courts.filter((c) => c.name !== name)));
  return (
    <div className="space-y-2">
      {courts.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border bg-card" aria-label="Your courts">
          {courts.map((c) => (
            <li key={c.name} className="flex items-center gap-2 px-3 py-2 text-[13.5px]">
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              {c.primary
                ? <span className="inline-flex items-center gap-1 text-[12px] font-medium text-primary"><Star className="size-3.5 fill-current" />Primary</span>
                : <button type="button" onClick={() => makePrimary(c.name)} className="text-[12px] text-muted-foreground hover:text-foreground">Make primary</button>}
              <button type="button" onClick={() => remove(c.name)} aria-label={`Remove ${c.name}`} className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Court to add" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={NATIVE_SELECT}>
          <option value="">Add a court</option>
          {HIGH_COURTS.map((h) => <option key={h.code} value={h.code} disabled={has(h.name)}>{h.name}</option>)}
          <option value="district">District courts</option>
        </select>
        {kind === 'district' && (
          <>
            <select aria-label="State" value={state} onChange={(e) => { setState(e.target.value as 'TS' | 'AP'); setDistrict(''); }} className={NATIVE_SELECT}>
              <option value="TS">Telangana</option>
              <option value="AP">Andhra Pradesh</option>
            </select>
            <select aria-label="District" value={district} onChange={(e) => setDistrict(e.target.value)} className={cn(NATIVE_SELECT, 'max-w-[220px]')}>
              <option value="">District</option>
              {DISTRICTS[state].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <Input aria-label="Or type the court" value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={120} placeholder="Or type the court" className="h-9 w-48" />
          </>
        )}
        {kind && <Button type="button" size="sm" variant="outline" onClick={add} disabled={kind === 'district' && !district && !custom.trim()}><Plus />Add</Button>}
      </div>
    </div>
  );
}
