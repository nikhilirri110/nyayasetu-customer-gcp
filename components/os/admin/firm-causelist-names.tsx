'use client';
// Admin, Firm controls (India site): names the firm appears under on High Court
// cause lists beyond its people's own, such as senior counsel. A hit on a known
// matter goes to that matter's team, otherwise to the partners
// (POST /api/os/firm/causelist, administrators only).
import * as React from 'react';
import { Loader2, Lock, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { validCauselistName } from '@/lib/os/causelist';
import type { FirmRecord } from '@/lib/os/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pill, SectionTitle } from '@/components/os/ui';
import { terms } from '@/lib/os/country';

export function FirmCauselistNames({ firm, admin, loading }: { firm: FirmRecord | null; admin: boolean; loading: boolean }) {
  const saved = React.useMemo(() => (Array.isArray(firm?.causelist_names) ? firm!.causelist_names! : []), [firm?.causelist_names]);
  const [names, setNames] = React.useState<string[]>(saved);
  const [draft, setDraft] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { setNames(saved); }, [saved]);

  const pending = draft.trim();
  const draftBad = !!pending && !validCauselistName(pending);
  const next = pending && !draftBad && !names.some((n) => n.toLowerCase() === pending.toLowerCase()) ? [...names, pending] : names;
  const dirty = JSON.stringify(next) !== JSON.stringify(saved);
  const add = () => { if (pending && !draftBad) { setNames(next); setDraft(''); } };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draftBad) return;
    setSaving(true);
    try {
      const r = await osApi<{ names: string[] }>('/firm/causelist', { method: 'POST', json: { names: next } });
      setNames(r.names); setDraft('');
      toast.success('Firm cause-list names saved', { description: 'Recorded in the audit trail.' });
    } catch (err: any) {
      toast.error('Not changed', { description: err?.message });
    } finally { setSaving(false); }
  };

  return (
    <section>
      <SectionTitle action={!admin && !loading ? <span title="Administrators change the firm's cause-list names"><Pill tone="muted" icon={<Lock className="size-3" />}>View only</Pill></span> : undefined}>Cause-list names for the firm</SectionTitle>
      <form onSubmit={save} className="space-y-3 rounded-xl border bg-card px-5 py-4">
        <p className="text-[13px] leading-relaxed text-pretty text-muted-foreground">Names the firm appears under on the High Court lists beyond its own lawyers' profiles, such as senior counsel. When one is listed on a {terms().matter} Nyaya Setu knows, that {terms().matter}'s team is told; otherwise the partners are.</p>
        {names.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Firm names on cause lists">
            {names.map((n) => (
              <li key={n} className="inline-flex items-center gap-1 rounded-full border bg-card py-1 pr-1 pl-3 text-[13px]">
                {n}
                {admin && <button type="button" onClick={() => setNames(names.filter((x) => x !== n))} aria-label={`Remove ${n}`} className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><X className="size-3.5" /></button>}
              </li>
            ))}
          </ul>
        )}
        {admin && (
          <>
            <div className="flex gap-2">
              <Input id="firm-cl-name" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} maxLength={120} placeholder="S. Ganesh Rao" aria-label="Add a name" aria-invalid={draftBad || undefined} className="max-w-[320px]" />
              <Button type="button" size="sm" variant="outline" onClick={add} disabled={!pending || draftBad || names.length >= 30}><Plus />Add</Button>
            </div>
            {draftBad && <p className="text-[12.5px] text-blocked">Use letters, spaces and dots, with at least one full word.</p>}
            <Button type="submit" size="sm" disabled={!dirty || saving || draftBad || loading}>{saving && <Loader2 className="animate-spin" />}Save</Button>
          </>
        )}
        {!admin && names.length === 0 && <p className="text-[13px] text-muted-foreground">None set.</p>}
      </form>
    </section>
  );
}
