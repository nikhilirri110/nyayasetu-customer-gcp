'use client';
// Closing the matter: a checklist (automatic checks from the record, manual
// ticks for what only the lawyer knows), Nyaya Setu's drafts (closure report, lessons
// learned, an anonymised knowledge card for the firm), then Close. Reopen
// brings it back with full history. Partners and admins (app/api/os/matters/[id]/closure).
import * as React from 'react';
import Link from 'next/link';
import { Archive, Check, Circle, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { osApi } from '@/lib/os/pb';
import { useLiveList } from '@/lib/os/hooks';
import { Panel, Pill, SectionTitle } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { ClosureState, LisaJobRecord } from '@/lib/os/types';
import type { ClosureCheck } from '@/lib/os/closure';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { terms } from '@/lib/os/country';

type Data = { state: ClosureState | null; checks: ClosureCheck[]; ready: boolean; can_close: boolean };

export function ClosurePanel() {
  const { matter } = useMatter();
  const [data, setData] = React.useState<Data | null>(null);
  const [note, setNote] = React.useState('');
  const [waive, setWaive] = React.useState(false);
  const [busy, setBusy] = React.useState('');
  const job = useLiveList<LisaJobRecord>('lisa_jobs', { filter: matter ? `matter = "${matter.id}" && kind = "closure_draft"` : '', enabled: !!matter, sort: '-created', limit: 1 }).items[0];
  const load = React.useCallback(() => { if (matter) osApi<Data>(`/matters/${matter.id}/closure`).then(setData, () => setData(null)); }, [matter]);
  // The matter record changes (closure state, status) reload the checklist.
  React.useEffect(load, [load, matter?.updated, job?.status]);
  if (!matter || !data) return null;
  const st = data.state;
  const closed = matter.status === 'closed';
  const call = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    try { await osApi(`/matters/${matter.id}/closure`, { method: 'POST', json: { action, ...extra } }); load(); }
    catch (e: any) { toast.error(e?.message || 'Not changed'); } finally { setBusy(''); }
  };
  const drafting = st?.status === 'drafting' || job?.status === 'queued' || job?.status === 'running';
  const autoOpen = data.checks.some((c) => c.auto && !c.ok);
  const manualDone = data.checks.filter((c) => !c.auto).every((c) => c.ok);

  return (
    <section>
      <SectionTitle><span className="inline-flex items-center gap-2"><Archive className="size-3.5" />Closing the {terms().matter}</span></SectionTitle>
      {closed ? (
        <Panel className="p-4">
          <p className="text-[14px]"><Pill tone="ok">Closed</Pill> <span className="ml-1 text-muted-foreground">{matter.closed_at ? new Date(String(matter.closed_at).replace(' ', 'T')).toLocaleDateString() : ''}</span></p>
          {st?.work_products?.report && <p className="mt-2 text-[13px]"><Link href={`/matters/${matter.id}?tab=work`} className="text-primary hover:underline">Closure report and lessons learned</Link></p>}
          <Button size="sm" variant="outline" className="mt-3" onClick={() => call('reopen')} disabled={!!busy}>{busy === 'reopen' ? <Loader2 className="animate-spin" /> : <RotateCcw />}Reopen</Button>
        </Panel>
      ) : !st || st.status === 'reopened' ? (
        <Panel className="p-4">
          <p className="text-[13.5px] text-muted-foreground">When the work is done, close the {terms().matter} with a checklist. Nyaya Setu drafts the closure report and lessons learned{' '}for you to review.</p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => call('start')} disabled={!!busy}>{busy === 'start' && <Loader2 className="animate-spin" />}Start closing</Button>
        </Panel>
      ) : (
        <Panel className="space-y-4 p-4">
          <ul className="space-y-2">
            {data.checks.map((c) => (
              <li key={c.key} className="flex items-start gap-2.5 text-[13.5px]">
                {c.auto ? (c.ok ? <Check className="mt-0.5 size-4 text-ok" /> : <Circle className="mt-0.5 size-4 text-judgment" />)
                  : <input type="checkbox" className="mt-1 size-4" checked={c.ok} onChange={(e) => call('check', { checks: { [c.key]: e.target.checked } })} aria-label={c.label} />}
                <span className={cn(c.ok && 'text-muted-foreground')}>{c.label}{c.detail && <span className="block text-[12px] text-judgment">{c.detail}</span>}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-line pt-3">
            <p className="text-[13px] font-medium">Nyaya Setu's drafts</p>
            {drafting ? <p className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-run"><Loader2 className="size-3.5 animate-spin" />Drafting the closure report and lessons learned</p>
              : st.work_products?.report ? (
                <p className="mt-1 text-[13px]"><Link href={`/matters/${matter.id}?tab=work`} className="text-primary hover:underline">Review the closure report and lessons learned</Link>{st.card && <> · <Link href="/library?tab=memory" className="text-primary hover:underline">knowledge card</Link> waiting for approval</>}</p>
              ) : (
                <>
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Anything Nyaya Setu should know: the outcome in your words, what went well (optional)" className="mt-2 text-[13.5px]" />
                  <Button size="sm" variant="outline" className="mt-2" onClick={() => call('draft', { note })} disabled={!!busy}>{busy === 'draft' ? <Loader2 className="animate-spin" /> : <Sparkles />}Draft with Nyaya Setu</Button>
                </>
              )}
            {st.error && <p className="mt-1 text-[12.5px] text-blocked">{st.error}</p>}
          </div>
          <div className="border-t border-line pt-3">
            {autoOpen && manualDone && (
              <label className="mb-2 flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-1" checked={waive} onChange={(e) => setWaive(e.target.checked)} />
                <span>Close with open items (say why below)</span>
              </label>
            )}
            {waive && <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Why these items can stay open" className="mb-2 text-[13.5px]" />}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => call('close', { waive, note })} disabled={!!busy || !(data.ready || (waive && note.trim() && manualDone))}>{busy === 'close' ? <Loader2 className="animate-spin" /> : <Archive />}Close {terms().matter}</Button>
              <Button size="sm" variant="ghost" onClick={() => call('cancel')} disabled={!!busy}>Not now</Button>
            </div>
          </div>
        </Panel>
      )}
    </section>
  );
}
