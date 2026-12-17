'use client';
// Issue detail: the full analysis behind one register row, and where the
// lawyer makes the call. Evidence chips open the Evidence Drawer on top.
import * as React from 'react';
import { toast } from 'sonner';
import { ArrowUpRight, Building2, Check, FileText, Gavel, Scale, ShieldAlert, Sparkles, UserPlus, Users, RotateCcw } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useEvidence } from '@/components/os/evidence-drawer';
import { AuthorityChip, Avatar, Pill, SeverityBadge, VerifiedMark } from '@/components/os/ui';
import { osApi } from '@/lib/os/pb';
import { cleanRefs, dateTime, dedash, TOPIC_LABEL } from '@/lib/os/format';
import { sourceName } from '@/lib/os/country';
import type { EvidenceRecord, IssueRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { useCockpitNav } from './nav';
import { Btn, ChangeBadge, ConsentPill, IssueStatus, NONE, splitWhy } from './bits';

export function IssueSheet() {
  const nav = useCockpitNav();
  const { issues } = useMatter();
  const issue = issues.find((i) => i.id === nav.issue) || null;
  return (
    <Sheet open={!!nav.issue} onOpenChange={(o) => { if (!o) nav.openIssue(null); }}>
      <SheetContent side="right" className="w-full gap-0 overflow-hidden p-0 sm:max-w-[780px] sm:rounded-l-2xl">
        {issue ? <IssueBody key={issue.id} issue={issue} /> : (
          <div className="p-6"><SheetTitle className="text-base font-medium">Issue not found</SheetTitle><SheetDescription>It may have been superseded by a newer review.</SheetDescription></div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Block({ label, children, icon, className }: { label: string; children: React.ReactNode; icon?: React.ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{icon}{label}</h4>
      {children}
    </section>
  );
}

function IssueBody({ issue }: { issue: IssueRecord }) {
  const { sourceById, evidenceByIssue, issueRef, matter, userById } = useMatter();
  const { openEvidence } = useEvidence();
  const [decision, setDecision] = React.useState('');
  const [reading, setReading] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const formRef = React.useRef<HTMLTextAreaElement>(null);

  const ev = evidenceByIssue.get(issue.id) || [];
  const docs = ev.filter((e) => e.authority_type === 'client_document');
  const playbook = ev.filter((e) => e.authority_type === 'firm_precedent');
  const authorities = ev.filter((e) => ['primary_authority', 'persuasive_authority', 'secondary_source'].includes(e.authority_type));
  const inference = ev.filter((e) => e.authority_type === 'model_inference');
  const src = sourceById.get(issue.source);
  const { action, why } = splitWhy(issue.action_required);
  const decided = ['resolved', 'accepted', 'dismissed'].includes(issue.status);
  const resolver = userById(issue.resolved_by);
  const assignee = userById(issue.assignee);
  const team = (matter?.team || []).map((id) => userById(id)).filter(Boolean);
  const jev = issue.checks?.jev;
  const panel: any[] = Array.isArray((issue.council as any)?.panel) ? (issue.council as any).panel : [];
  const clean = (t?: string | null) => cleanRefs(t || '', (id) => issueRef.get(id));

  const post = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      await osApi(`/issues/${issue.id}`, { method: 'POST', json: body });
      toast.success(ok);
      setDecision(''); setReading(null);
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const adopt = (label: string) => { setReading(label); setTimeout(() => formRef.current?.focus(), 50); };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="glass gap-0 border-b border-foreground/[0.07] px-5 pt-4 pb-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-1.5 pr-8">
          <span className="font-mono text-xs text-muted-foreground">{issueRef.get(issue.id)}</span>
          <SeverityBadge severity={issue.severity} />
          <IssueStatus status={issue.status} />
          {issue.consent_required !== 'n_a' && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">Consent <ConsentPill value={issue.consent_required} /></span>}
          <ChangeBadge change={issue.change} note={issue.change_note} />
          {issue.verified ? <Pill tone="ok" icon={<Check className="size-3" />}>Quotes verified</Pill> : <Pill tone="blocked" icon={<ShieldAlert className="size-3" />}>Unverified quote</Pill>}
        </div>
        <SheetTitle className="mt-2.5 font-serif text-[22px] leading-snug font-normal tracking-[-0.01em] text-balance">{issue.title}</SheetTitle>
        <SheetDescription className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span>{TOPIC_LABEL[issue.topic] || issue.topic}</span>
          {issue.counterparty && <><span aria-hidden>·</span><span>{issue.counterparty}</span></>}
          {src && <><span aria-hidden>·</span><span>{src.title}</span></>}
          {issue.section && docs[0] && (
            <button onClick={() => openEvidence(docs[0].id)} className="inline-flex h-5 items-center self-center rounded border border-primary/20 bg-primary/5 px-1.5 font-mono text-xs leading-none text-primary hover:bg-primary/10">{issue.section}</button>
          )}
        </SheetDescription>
      </SheetHeader>

      <div className="min-h-0 flex-1 animate-fade space-y-6 overflow-y-auto overscroll-contain bg-background px-5 py-5 sm:px-6">
        <Block label="Nyaya Setu’s analysis">
          <p className="text-[14px] leading-relaxed text-foreground/90">{clean(issue.description)}</p>
        </Block>

        {(playbook.length > 0 || issue.playbook_position || docs.length > 0) && (
          <Block label="Playbook position vs the contract" icon={<Scale className="size-3.5" />}>
            <div className="grid gap-2 md:grid-cols-2">
              <div className="rounded-lg border bg-primary/[0.03] p-3.5">
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-primary"><Building2 className="size-3.5" /> Client playbook says</p>
                {playbook[0] ? (
                  <button onClick={() => openEvidence(playbook[0].id)} className="text-left">
                    <blockquote className="font-serif text-[14.5px] leading-relaxed hover:underline decoration-primary/30 underline-offset-2">“{playbook[0].quote.replace(/^\|\s*/, '')}”</blockquote>
                  </button>
                ) : <p className="font-serif text-[14.5px] leading-relaxed">{clean(issue.playbook_position) || 'No playbook position recorded for this topic.'}</p>}
                {issue.playbook_ref && <p className="mt-1.5 text-xs text-muted-foreground">{issue.playbook_ref}</p>}
              </div>
              <div className="rounded-lg border p-3.5">
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium"><FileText className="size-3.5" /> Contract says {docs[0]?.locator && <span className="font-mono text-muted-foreground">{docs[0].locator}</span>}</p>
                {docs[0] ? (
                  <button onClick={() => openEvidence(docs[0].id)} className="text-left">
                    <blockquote className="font-serif text-[14.5px] leading-relaxed hover:underline decoration-primary/30 underline-offset-2">“{docs[0].quote}”</blockquote>
                  </button>
                ) : <p className="text-sm text-muted-foreground">No verified quote.</p>}
                {docs[0] && <div className="mt-2"><VerifiedMark match={docs[0].match} verified={docs[0].verified} /></div>}
              </div>
            </div>
            {issue.deviation && <p className="mt-2 rounded-md bg-judgment-soft/60 px-3 py-2 text-[13px] leading-relaxed"><span className="font-medium text-judgment">Deviation · </span>{clean(issue.deviation)}</p>}
          </Block>
        )}

        <div className="grid gap-5 md:grid-cols-2">
          {issue.recommendation && <Block label="Recommendation"><p className="text-[13.5px] leading-relaxed">{clean(issue.recommendation)}</p></Block>}
          {action && <Block label="Action required"><p className="text-[13.5px] leading-relaxed">{clean(action)}</p></Block>}
        </div>
        {why && (
          <div className="rounded-lg border border-judgment/30 bg-judgment-soft/50 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-judgment">Why this needs you</p>
            <p className="mt-1 text-[13.5px] leading-relaxed">{clean(why)}</p>
          </div>
        )}

        {issue.readings && issue.readings.length > 0 && (
          <Block label="Two plausible readings" icon={<Scale className="size-3.5" />}>
            <div className="grid gap-2 md:grid-cols-2">
              {issue.readings.map((r, n) => (
                <div key={n} className={cn('flex flex-col rounded-lg border p-4', reading === r.label && 'border-primary ring-2 ring-primary/15')}>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Reading {String.fromCharCode(65 + n)}</p>
                  <p className="mt-1 text-[15px] font-medium leading-snug">{clean(r.label.replace(/^[A-Z]\s*[\u2014\u2013-]\s*/, ''))}</p>
                  <p className="mt-2 text-[13px] leading-relaxed text-foreground/85">{clean(r.reading)}</p>
                  <p className="mt-2 text-[13px] leading-relaxed"><span className="font-medium">Consequence · </span><span className="text-foreground/80">{clean(r.consequence)}</span></p>
                  {!decided && (
                    <Btn className="mt-3 self-start" variant={reading === r.label ? 'primary' : 'outline'} onClick={() => adopt(r.label)}>
                      {reading === r.label ? <><Check /> Adopted</> : 'Adopt this reading'}
                    </Btn>
                  )}
                </div>
              ))}
            </div>
          </Block>
        )}

        {(issue.council || jev) && (
          <Block label="Second review" icon={<Users className="size-3.5" />}>
            <div className="space-y-2">
              {issue.council && (
                <div className="rounded-lg border p-4 text-[13px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">The Council</span>
                    <Pill tone={issue.council.verdict === 'confirmed' ? 'ok' : issue.council.verdict === 'revised' ? 'judgment' : 'blocked'} className="capitalize">{String(issue.council.verdict || '').replace(/_/g, ' ')}</Pill>
                    {(issue.council as any).agree === false && <span className="text-xs text-muted-foreground">Reviewers disagree, shown side by side</span>}
                  </div>
                  {panel.length > 1 ? (
                    <div className="mt-3 grid gap-2 md:grid-cols-2">
                      {panel.map((p, i) => (
                        <div key={i} className="rounded-md bg-muted/40 p-3">
                          <p className="flex flex-wrap items-center gap-1.5 text-xs"><span className="font-medium">Reviewer {i + 1}</span><Pill tone={p.verdict === 'confirmed' ? 'ok' : 'judgment'} className="capitalize">{String(p.verdict || '').replace(/_/g, ' ')}</Pill>{p.consent_required && <span className="text-muted-foreground">Consent: {p.consent_required === 'n_a' ? 'n/a' : String(p.consent_required).replace(/_/g, ' ')}</span>}</p>
                          <p className="mt-1.5 leading-relaxed text-foreground/85">{clean(p.note)}</p>
                        </div>
                      ))}
                    </div>
                  ) : <p className="mt-2 leading-relaxed text-foreground/85">{clean(issue.council.note)}</p>}
                </div>
              )}
              {jev && (
                <div className="flex items-start gap-3 rounded-lg border p-3 text-[13px]">
                  <span className={cn('mt-0.5', jev.escalate ? 'text-judgment' : 'text-ok')}>{jev.escalate ? <ShieldAlert className="size-4" /> : <Check className="size-4" />}</span>
                  <div>
                    <p>Calibrated support check: passage supports the conclusion: <b>{jev.supports?.choice ? String(jev.supports.choice).replace(/_/g, ' ') : NONE}</b>{jev.consent?.choice && <> · consent reading <b>{String(jev.consent.choice).replace(/_/g, ' ')}</b></>}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{jev.escalate ? `Escalated to the Council (${dedash(jev.reason)}).` : 'Consistent with Nyaya Setu’s conclusion.'}</p>
                  </div>
                </div>
              )}
            </div>
          </Block>
        )}

        {(docs.length > 0 || playbook.length > 0) && (
          <Block label={`Evidence · ${docs.length + playbook.length}`} icon={<FileText className="size-3.5" />}>
            <ul className="divide-y rounded-lg border">
              {[...docs, ...playbook].map((e) => <EvidenceRow key={e.id} e={e} title={sourceById.get(e.source)?.title} onOpen={() => openEvidence(e.id)} />)}
            </ul>
          </Block>
        )}

        {(authorities.length > 0 || inference.length > 0) && (
          <Block label="Authorities" icon={<Gavel className="size-3.5" />}>
            <ul className="space-y-2">
              {authorities.map((e) => (
                <li key={e.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <AuthorityChip type={e.authority_type} />
                    <button onClick={() => openEvidence(e.id)} className="min-w-0 text-left text-[13px] font-medium hover:underline">{e.citation || e.locator}</button>
                    {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-0.5 text-xs text-primary hover:underline">{sourceName(e.url)} <ArrowUpRight className="size-3" /></a>}
                  </div>
                  {e.note && <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{clean(e.note)}</p>}
                </li>
              ))}
              {inference.map((e) => (
                <li key={e.id} className="rounded-lg border border-dashed border-judgment/40 bg-judgment-soft/30 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-judgment"><Sparkles className="size-3.5" /> Nyaya Setu’s analysis, not authority</p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-foreground/85">{clean(e.quote)}</p>
                </li>
              ))}
            </ul>
          </Block>
        )}

        {decided && (
          <div className="rounded-lg border border-ok/30 bg-ok-soft/50 p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-ok"><Check className="size-4" /> {issue.status === 'resolved' ? 'Decided' : issue.status === 'accepted' ? 'Risk accepted' : 'Dismissed'}{resolver && <> by {resolver.name}</>}{issue.resolved_at && <span className="font-normal text-muted-foreground">· {dateTime(issue.resolved_at)}</span>}</p>
            {issue.resolution && <p className="mt-1.5 text-[14px] leading-relaxed">{clean(issue.resolution)}</p>}
            <p className="mt-2 text-xs text-muted-foreground">Nyaya Setu carries this decision into the issue register, the consent matrix and the memo.</p>
          </div>
        )}
      </div>

      {/* The lawyer's call */}
      <div className="glass border-t border-foreground/[0.07] px-5 py-4 sm:px-6">
        {decided ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">Recorded in the audit trail.</span>
            <Btn disabled={busy} onClick={() => post({ action: 'reopen' }, 'Issue reopened')}><RotateCcw /> Reopen</Btn>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Your judgment</p>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {assignee && <span className="inline-flex items-center gap-1"><Avatar name={assignee.name} initials={assignee.initials} className="size-5 text-[9px] ring-0" /> Assigned to {assignee.name}</span>}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Btn variant="ghost" className="h-7 px-2" disabled={busy}><UserPlus /> Assign</Btn></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {team.map((u) => (
                      <DropdownMenuItem key={u!.id} onSelect={() => post({ action: 'assign', assignee: u!.id }, `Assigned to ${u!.name}`)} className="gap-2 text-[13px]">
                        <Avatar name={u!.name} initials={u!.initials} className="size-5 text-[9px] ring-0" /> {u!.name} <span className="text-xs text-muted-foreground">{u!.title}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            {reading && (
              <p className="flex items-center gap-2 text-xs">
                <Pill tone="primary">Adopted reading: {reading}</Pill>
                <button className="text-muted-foreground hover:text-foreground" onClick={() => setReading(null)}>Clear</button>
              </p>
            )}
            <textarea ref={formRef} value={decision} onChange={(e) => setDecision(e.target.value)} rows={2}
              placeholder="Record the decision, e.g. “Seek consent before signing; make it a closing condition.”"
              className="w-full resize-y rounded-lg border bg-card px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] duration-(--dur-2) focus:border-ring focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--ring)_14%,transparent)]" />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Btn variant="ghost" disabled={busy} onClick={() => post({ action: 'dismiss', resolution: decision }, 'Dismissed')}>Dismiss</Btn>
              <Btn disabled={busy} onClick={() => post({ action: 'accept', resolution: decision, reading: reading || undefined }, 'Risk accepted')}>Accept risk</Btn>
              <Btn variant="primary" disabled={busy || (!decision.trim() && !reading)} onClick={() => post({ action: 'resolve', resolution: decision, reading: reading || undefined }, 'Decision recorded. Nyaya Setu will carry it forward')}>
                <Check /> Resolve
              </Btn>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function EvidenceRow({ e, title, onOpen }: { e: EvidenceRecord; title?: string; onOpen: () => void }) {
  return (
    <li>
      <button onClick={onOpen} className="row-hover flex w-full items-start gap-3 px-3 py-2.5 text-left">
        <AuthorityChip type={e.authority_type} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[13px] font-medium"><span className="truncate">{e.authority_type === 'firm_precedent' ? 'Client playbook' : title || 'Source'}</span><span className="shrink-0 font-mono text-xs text-primary">{e.locator}</span></span>
          <span className="line-clamp-2 font-serif text-[13.5px] text-muted-foreground">“{e.quote.replace(/^\|\s*/, '')}”</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <VerifiedMark compact match={e.match} verified={e.verified} />
          {e.human_reviewed && <Pill tone="ok">Reviewed</Pill>}
        </span>
      </button>
    </li>
  );
}
