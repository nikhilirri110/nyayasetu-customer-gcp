'use client';
// Review: the document (or selection) against a playbook → findings with
// verified quotes. Click a finding to select it in Word; add it as a comment.
import * as React from 'react';
import { ChevronRight, LocateFixed, MessageSquarePlus, MessagesSquare, ScanSearch, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Dot, VerifiedMark } from '@/components/os/ui';
import { AuditLine, Btn, ErrorNote, fieldCls, Label, pagesOf, Panel, plural, Segmented, Select, Working } from '../kit';
import { addinFetch, useLisaCall, useSession } from '../session';
import type { DocAdapter } from '../office';
import { terms } from '@/lib/os/country';

interface Finding {
  title: string; severity: 'high' | 'medium' | 'low'; topic: string; consent_required: string; analysis: string;
  deviation: string; recommendation: string; action_required: string; needs_judgment: boolean;
  readings: { label: string; reading: string; consequence: string }[];
  locator: string; quote: string; verified: boolean; match: string;
}
interface ReviewResult { document: string; findings: Finding[]; truncated: boolean; playbook: string | null }

const SEV_TONE = { high: 'blocked', medium: 'judgment', low: 'muted' } as const;

function commentText(f: Finding) {
  return [
    `${f.title} [${f.severity}]`,
    f.analysis,
    f.deviation && `Playbook: ${f.deviation}`,
    f.recommendation && `Recommendation: ${f.recommendation}`,
    'Nyaya Setu, Nyaya Setu',
  ].filter(Boolean).join('\n\n');
}

export function ReviewTab({ doc }: { doc: DocAdapter }) {
  const { session, matter, matterId } = useSession();
  const call = useLisaCall<ReviewResult>();
  const [scope, setScope] = React.useState<'document' | 'selection'>('document');
  const [playbook, setPlaybook] = React.useState('');
  const [focus, setFocus] = React.useState('');
  const [stages, setStages] = React.useState<string[]>([]);
  const [open, setOpen] = React.useState<number | null>(null);
  const [marks, setMarks] = React.useState<Record<number, { located?: boolean; commented?: boolean }>>({});
  const [bulk, setBulk] = React.useState(false);
  const [scopeError, setScopeError] = React.useState('');

  const matterPlaybook = matter?.playbook ? session?.playbooks.find((p) => p.id === matter.playbook) : null;
  const effective = playbook ? session?.playbooks.find((p) => p.id === playbook)?.name : matterPlaybook?.name;

  async function go() {
    setScopeError('');
    const text = scope === 'selection' ? await doc.selection() : await doc.text();
    if (scope === 'selection' && text.trim().length < 40) { setScopeError('Select a clause or section in the document first.'); return; }
    const title = await doc.title();
    setStages([`Reading ${plural(pagesOf(text), 'page')}…`, effective ? `Checking against ${effective}…` : 'Checking market-standard positions…', 'Verifying every quote against the text…']);
    setOpen(null); setMarks({});
    call.run((signal) => addinFetch<ReviewResult>('/review', {
      method: 'POST', signal,
      json: { matter: matterId || undefined, title, text, playbook: playbook || undefined, focus: focus.trim() || undefined, surface: 'word' },
    }));
  }

  async function locate(i: number, f: Finding) {
    const ok = await doc.reveal(f.quote).catch(() => false);
    setMarks((m) => ({ ...m, [i]: { ...m[i], located: ok } }));
  }
  async function comment(i: number, f: Finding) {
    const ok = await doc.comment(f.quote, commentText(f)).catch(() => false);
    setMarks((m) => ({ ...m, [i]: { ...m[i], located: ok, commented: ok } }));
    return ok;
  }
  async function commentAll() {
    if (!call.data) return;
    setBulk(true);
    for (const [i, f] of call.data.findings.entries()) if (f.verified && !marks[i]?.commented) await comment(i, f);
    setBulk(false);
  }

  const r = call.data;
  const verified = r?.findings.filter((f) => f.verified).length ?? 0;

  return (
    <Panel id="review">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Segmented label="Scope" value={scope} onChange={setScope} options={[{ value: 'document', label: 'Whole document' }, { value: 'selection', label: 'Selection' }]} />
        </div>
        <div>
          <Label htmlFor="rv-pb">Playbook</Label>
          <Select id="rv-pb" value={playbook} onChange={(e) => setPlaybook(e.target.value)}>
            <option value="">{matterPlaybook ? `${terms().Matter} playbook · ${matterPlaybook.name}` : 'Market standard (no playbook)'}</option>
            {session?.playbooks.filter((p) => p.id !== matterPlaybook?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor="rv-focus" aside={<span className="text-[11px] text-muted-foreground">Optional</span>}>Focus</Label>
          <input id="rv-focus" value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Change of control, assignment, exclusivity" className={cn(fieldCls, 'h-8')} />
        </div>
        {scopeError && <p role="alert" className="text-[13px] text-blocked">{scopeError}</p>}
        <Btn tone="primary" className="w-full" onClick={go} disabled={call.busy}><ScanSearch /> Review {scope === 'selection' ? 'selection' : 'document'}</Btn>
      </div>

      {call.busy && <Working stages={stages} startedAt={call.startedAt} onStop={call.stop} />}
      {call.error && <ErrorNote error={call.error} onRetry={go} />}

      {r && (
        <div>
          <div className="flex items-end justify-between gap-2 border-b pb-2">
            <div className="min-w-0">
              <p className="text-[13px] font-medium">{r.findings.length ? plural(r.findings.length, 'finding') : 'No issues found'}</p>
              <p className="truncate text-[11px] text-muted-foreground">{verified} of {r.findings.length} quotes verified{r.playbook ? ` · ${r.playbook}` : ''}</p>
            </div>
            {doc.capabilities.comments && verified > 0 && (
              <Btn size="sm" onClick={commentAll} disabled={bulk}><MessagesSquare /> {bulk ? 'Adding…' : 'Comment all'}</Btn>
            )}
          </div>
          {r.truncated && <p className="mt-2 rounded-md bg-judgment-soft px-2.5 py-1.5 text-xs text-judgment">Long document: Nyaya Setu read the first part only. Review a selection for the rest.</p>}
          <ul className="divide-y">
            {r.findings.map((f, i) => {
              const m = marks[i] || {};
              const isOpen = open === i;
              return (
                <li key={i} className="py-1">
                  <button
                    type="button" aria-expanded={isOpen}
                    onClick={() => { setOpen(isOpen ? null : i); if (!isOpen && f.verified) locate(i, f); }}
                    className="group flex w-full items-start gap-2 rounded-md px-1 py-2 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/60"
                  >
                    <Dot tone={SEV_TONE[f.severity]} className="mt-1.5" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] leading-snug font-medium text-pretty">{f.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                        <span className="capitalize">{f.severity}</span>
                        {f.locator && <span className="font-mono">{f.locator}</span>}
                        {f.consent_required === 'yes' && <span className="text-judgment">Consent required</span>}
                        {f.needs_judgment && <span className="text-judgment">Your judgment</span>}
                        <VerifiedMark compact verified={f.verified} match={f.match} />
                        {m.commented && <span className="inline-flex items-center gap-0.5 text-ok"><Check className="size-3" /> Commented</span>}
                      </span>
                    </span>
                    <ChevronRight className={cn('mt-1 size-3.5 shrink-0 text-muted-foreground transition-transform duration-200', isOpen && 'rotate-90')} />
                  </button>
                  {isOpen && (
                    <div className="space-y-3 pt-1 pr-1 pb-3 pl-5 text-[13px]">
                      {f.quote && (
                        <blockquote className="border-l border-foreground/20 pl-3 font-serif text-[14px] leading-snug text-foreground/85">“{f.quote.trim()}”</blockquote>
                      )}
                      {m.located === false && <p className="text-xs text-judgment">Couldn’t find this passage in the open document. It may have been edited.</p>}
                      <p className="leading-relaxed text-pretty">{f.analysis}</p>
                      {f.deviation && <Field k="Playbook position">{f.deviation}</Field>}
                      {f.recommendation && <Field k="Recommendation">{f.recommendation}</Field>}
                      {f.readings?.length > 0 && (
                        <Field k="Readings">
                          <ul className="space-y-1.5">
                            {f.readings.map((rd, j) => <li key={j}><span className="font-medium">{rd.label}:</span> {rd.reading} <span className="text-muted-foreground">→ {rd.consequence}</span></li>)}
                          </ul>
                        </Field>
                      )}
                      <div className="flex gap-2 pt-1">
                        <Btn size="sm" onClick={() => locate(i, f)} disabled={!f.verified}><LocateFixed /> Show in document</Btn>
                        {doc.capabilities.comments && (
                          <Btn size="sm" onClick={() => comment(i, f)} disabled={!f.verified || m.commented}>
                            <MessageSquarePlus /> {m.commented ? 'Comment added' : 'Add as comment'}
                          </Btn>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <AuditLine />
        </div>
      )}
    </Panel>
  );
}

function Field({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-0.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{k}</div>
      <div className="leading-relaxed text-pretty">{children}</div>
    </div>
  );
}
