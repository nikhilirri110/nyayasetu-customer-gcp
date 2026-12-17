'use client';
// Redline: an instruction (or a preset) → proposed edits, each anchored to
// verbatim text, applied as Word tracked changes one by one or all at once.
import * as React from 'react';
import { Check, CircleSlash, PenLine, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AuditLine, Btn, Chip, ErrorNote, fieldCls, Label, pagesOf, Panel, plural, Segmented, Working } from '../kit';
import { addinFetch, useLisaCall, useSession } from '../session';
import { Md } from '../answer';
import type { DocAdapter } from '../office';

interface Edit { find: string; replace: string; reason: string; anchored: boolean; locator?: string }
interface RedlineResult { summary: string; edits: Edit[] }

const PRESETS: { id: string; label: string; instruction: string; side?: string }[] = [
  { id: 'buyer', label: 'Buyer-friendly', instruction: 'Revise to favour the buyer / customer: tighten obligations on the counterparty, broaden remedies and protections for our client, and remove one-sided provisions against it.', side: 'the buyer / customer' },
  { id: 'seller', label: 'Seller-friendly', instruction: 'Revise to favour the seller / supplier: cap and narrow liability, soften obligations, and add protections for our client.', side: 'the seller / supplier' },
  { id: 'playbook', label: 'Apply playbook', instruction: 'Bring this document in line with the playbook positions. Where a clause departs from the preferred position, move it to the preferred or fallback position.' },
  { id: 'defs', label: 'Tighten definitions', instruction: 'Tighten the defined terms: fix circular, vague or inconsistent definitions and capitalised terms used but not defined. Do not change commercial terms.' },
];

type Status = 'idle' | 'applied' | 'missing';

export function RedlineTab({ doc }: { doc: DocAdapter }) {
  const { matterId } = useSession();
  const call = useLisaCall<RedlineResult>();
  const [preset, setPreset] = React.useState<string>('playbook');
  const [instruction, setInstruction] = React.useState('');
  const [scope, setScope] = React.useState<'document' | 'selection'>('document');
  const [stages, setStages] = React.useState<string[]>([]);
  const [status, setStatus] = React.useState<Record<number, Status>>({});
  const [applying, setApplying] = React.useState(false);
  const [scopeError, setScopeError] = React.useState('');

  const p = PRESETS.find((x) => x.id === preset);

  async function go() {
    setScopeError('');
    const text = scope === 'selection' ? await doc.selection() : await doc.text();
    if (scope === 'selection' && text.trim().length < 20) { setScopeError('Select the clauses to redline first.'); return; }
    const full = [p?.instruction, instruction.trim()].filter(Boolean).join('\n\nAlso: ');
    if (!full) { setScopeError('Pick a preset or write an instruction.'); return; }
    setStages([`Reading ${plural(pagesOf(text), 'page')}…`, 'Drafting edits a partner would accept…', 'Anchoring each edit to the text…']);
    setStatus({});
    call.run((signal) => addinFetch<RedlineResult>('/redline', {
      method: 'POST', signal, json: { matter: matterId || undefined, text, instruction: full, side: p?.side, surface: 'word' },
    }));
  }

  async function apply(i: number, e: Edit) {
    const ok = await doc.replace(e.find, e.replace).catch(() => false);
    setStatus((s) => ({ ...s, [i]: ok ? 'applied' : 'missing' }));
    return ok;
  }
  async function applyAll() {
    if (!call.data) return;
    setApplying(true);
    for (const [i, e] of call.data.edits.entries()) if (e.anchored && status[i] !== 'applied') await apply(i, e);
    setApplying(false);
  }

  const r = call.data;
  const anchored = r?.edits.filter((e) => e.anchored).length ?? 0;
  const applied = Object.values(status).filter((s) => s === 'applied').length;

  return (
    <Panel id="redline">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Presets">
          {PRESETS.map((x) => <Chip key={x.id} active={preset === x.id} onClick={() => setPreset(preset === x.id ? '' : x.id)}>{x.label}</Chip>)}
        </div>
        <div>
          <Label htmlFor="rl-inst" aside={<span className="text-[11px] text-muted-foreground">{p ? 'Adds to preset' : ''}</span>}>Instruction</Label>
          <textarea
            id="rl-inst" rows={3} value={instruction} onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); }}
            placeholder="Cap liability at 12 months’ fees; mutual termination for convenience on 90 days’ notice"
            className={cn(fieldCls, 'resize-y py-2 leading-snug')}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <Segmented label="Scope" value={scope} onChange={setScope} options={[{ value: 'document', label: 'Document' }, { value: 'selection', label: 'Selection' }]} />
          <Btn tone="primary" onClick={go} disabled={call.busy}><PenLine /> Propose edits</Btn>
        </div>
        {scopeError && <p role="alert" className="text-[13px] text-blocked">{scopeError}</p>}
      </div>

      {call.busy && <Working stages={stages} startedAt={call.startedAt} onStop={call.stop} />}
      {call.error && <ErrorNote error={call.error} onRetry={go} />}

      {r && (
        <div>
          <Md content={r.summary} />
          <div className="mt-3 flex items-center justify-between gap-2 border-b pb-2">
            <p className="text-[11px] text-muted-foreground">{plural(r.edits.length, 'edit')} · {anchored} located{applied ? ` · ${applied} applied` : ''}</p>
            <Btn size="sm" tone="primary" onClick={applyAll} disabled={applying || !anchored || applied >= anchored}>
              {applying ? 'Applying…' : applied >= anchored && anchored ? <><Check /> All applied</> : 'Apply all as tracked changes'}
            </Btn>
          </div>
          <ol className="divide-y">
            {r.edits.map((e, i) => {
              const s = status[i] || 'idle';
              const missing = !e.anchored || s === 'missing';
              return (
                <li key={i} className="space-y-2 py-3">
                  <div className="text-[13px] leading-relaxed">
                    <del className="bg-blocked-soft/70 text-blocked decoration-blocked/60">{e.find}</del>
                    {e.replace && <> <ins className="bg-ok-soft text-ok no-underline">{e.replace}</ins></>}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{e.reason}</p>
                  <div className="flex items-center gap-2">
                    {s === 'applied' ? (
                      <span className="inline-flex items-center gap-1 text-xs text-ok"><Check className="size-3.5" /> Tracked change added</span>
                    ) : missing ? (
                      <span className="inline-flex items-center gap-1 text-xs text-judgment"><CircleSlash className="size-3.5" /> Couldn’t locate. Edit by hand</span>
                    ) : (
                      <Btn size="sm" onClick={() => apply(i, e)} disabled={applying}>Apply</Btn>
                    )}
                    {e.locator && <span className="ml-auto font-mono text-[11px] text-muted-foreground">{e.locator}</span>}
                  </div>
                </li>
              );
            })}
          </ol>
          {applied > 0 && <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Undo2 className="size-3" /> Accept or reject each change in Word’s Review tab.</p>}
          <AuditLine />
        </div>
      )}
    </Panel>
  );
}
