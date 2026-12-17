'use client';
// The consequence-aware approval card (brief §10, plan §6.5). A lawyer sees
// exactly what will happen, to whom, on what basis, under which policy, and who
// is allowed to say yes, before anything leaves the firm or becomes final.
import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, ChevronDown, FileSearch, Fingerprint, Loader2, Lock, Mail, RotateCcw, ShieldCheck, Stamp, X, Check, Send, TriangleAlert } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useDirectory, useLiveList, useLiveRecord, useUser } from '@/lib/os/hooks';
import type { ApprovalRecord, MatterRecord, OutboxRecord, WorkProductRecord } from '@/lib/os/types';
import { RISK_CLASS_LABEL } from '@/lib/os/types';
import { cleanRefs, dateTime, dedash, relTime } from '@/lib/os/format';
import { STATUS_META, actionLabel, approveCopy, approvalReadiness, canRoleApprove, recipientState, requiredRoleLabel, splitRecipients } from '@/lib/os/approval-display';
import { LisaMarkdown } from '@/components/os/lisa-markdown';
import { Pill, RiskBadge, Avatar, SectionTitle } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { terms, lawyerWord } from '@/lib/os/country';

// Labels live in lib/os/approval-display so list, detail and Today agree.
export { ACTION_LABEL, actionLabel, STATUS_META } from '@/lib/os/approval-display';

const CLASSIFICATION: Record<string, string> = {
  privileged_confidential: 'Privileged & Confidential',
  confidential: 'Confidential',
  internal: 'Internal',
};

const splitList = splitRecipients;

// Engine policy refs ("execution_policy.class_3") read as plain words.
const POLICY_REF: Record<string, string> = {
  registry: 'Capability registry',
  'client_ai_policy.ai_permitted': 'Client AI policy',
  'residency.single_region': 'Data residency, single region',
  professional_supervision: 'Professional supervision',
};
const policyRefLabel = (ref: string) => {
  const m = ref.match(/^execution_policy\.class_(\d)$/);
  return m ? `${terms().Matter} policy, class ${m[1]}` : POLICY_REF[ref] || (ref.charAt(0).toUpperCase() + ref.slice(1)).replace(/[._]+/g, ' ');
};
function policyParts(policy?: string): { text: string; ref: string } {
  const s = dedash(policy || '').trim();
  const m = s.match(/^(.*?)\s*\(([a-z_]+(?:\.[a-z0-9_]+)*)\)\s*$/i);
  if (m && /[._]/.test(m[2])) return { text: m[1].trim(), ref: policyRefLabel(m[2]) };
  if (/^[a-z_]+(?:\.[a-z0-9_]+)+$/i.test(s)) return { text: '', ref: policyRefLabel(s) };
  return { text: s, ref: '' };
}
const titleCase = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const None = () => <span className="text-muted-foreground/50"><span aria-hidden>–</span><span className="sr-only">None</span></span>;

export function ApprovalDetail({ approval: a, matter, onBack }: { approval: ApprovalRecord; matter?: MatterRecord; onBack?: () => void }) {
  const user = useUser();
  const { users, byId } = useDirectory();
  const pending = a.status === 'pending';
  const isEmail = a.action === 'email.send_external';
  const isSignoff = a.action === 'workproduct.approve';
  const wpId = (a.payload?.work_product as string) || a.work_product;
  const { record: wp } = useLiveRecord<WorkProductRecord>('work_products', wpId || null);
  const matrix = useLiveList<WorkProductRecord>('work_products', { filter: `matter = "${a.matter}" && kind = "consent_matrix" && status != "superseded"`, sort: '-version', limit: 1, enabled: isEmail });
  const outbox = useLiveList<OutboxRecord>('outbox', { filter: `approval = "${a.id}"`, enabled: isEmail && a.status === 'approved' });

  // Who may approve.
  const partners = React.useMemo(() => {
    const team = new Set(matter?.team || []);
    return users.filter((u) => u.role === 'partner' && (team.has(u.id) || u.id === matter?.responsible_partner));
  }, [users, matter]);
  const approverText = a.required_role === 'partner'
    ? `Requires a partner on the ${terms().matter}${partners.length ? `: ${partners.map((p) => p.name).join(', ')}` : ''}`
    : a.required_role === 'associate' ? `Requires ${lawyerWord() === 'attorney' ? 'an' : 'a'} ${lawyerWord()} on the ${terms().matter}` : `Any ${lawyerWord()} on the ${terms().matter} may approve`;
  // The same rule, worded for the card's "Reviewer" row.
  const reviewerText = a.required_role === 'partner'
    ? `Partner on the ${terms().matter}${partners.length ? `: ${partners.map((p) => p.name).join(', ')}` : ''}`
    : a.required_role === 'associate' ? `${lawyerWord(true)} on the ${terms().matter}` : `Any ${lawyerWord()} on the ${terms().matter}`;
  const canApprove = canRoleApprove(a.required_role, user?.role);

  // Editable email (sent as `edits` only if changed).
  const orig = React.useMemo(() => ({
    to: (a.payload?.to || []).join(', '), cc: (a.payload?.cc || []).join(', '), subject: a.payload?.subject || '', body: a.payload?.body || '',
  }), [a.payload]);
  const [draft, setDraft] = React.useState(orig);
  React.useEffect(() => { setDraft(orig); }, [a.id, orig]);
  const edited = isEmail && (draft.to !== orig.to || draft.cc !== orig.cc || draft.subject !== orig.subject || draft.body !== orig.body);
  // Recipients as stored, and as currently typed. Approve and send is not
  // offered without a usable recipient (the server does not check this itself).
  const storedTo = recipientState(a.payload?.to);
  const draftTo = recipientState(splitList(draft.to));
  const recipientBlocked = isEmail && pending && draftTo.status !== 'ok';
  const readiness = approvalReadiness(a);
  const copy = approveCopy(a.action);

  const [note, setNote] = React.useState('');
  const [mode, setMode] = React.useState<null | 'return' | 'reject'>(null);
  const [busy, setBusy] = React.useState<null | string>(null);
  React.useEffect(() => { setNote(''); setMode(null); }, [a.id]);

  const decide = async (decision: 'approve' | 'reject' | 'return') => {
    if (decision === 'return' && !note.trim()) { setMode('return'); toast.error('Tell Nyaya Setu what to change.'); return; }
    setBusy(decision);
    try {
      const edits = edited ? { to: splitList(draft.to), cc: splitList(draft.cc), subject: draft.subject, body: draft.body } : undefined;
      await osApi(`/approvals/${a.id}`, { method: 'POST', json: { decision, note: note.trim(), edits } });
      toast.success(decision === 'approve' ? (isEmail ? 'Approved. Nyaya Setu is sending exactly this email' : 'Approved and recorded') : decision === 'return' ? 'Returned to Nyaya Setu with your note' : 'Rejected');
      setMode(null);
    } catch (e: any) {
      toast.error(e?.message || 'Could not record the decision');
    } finally { setBusy(null); }
  };

  const decider = byId(a.decided_by);
  const approveLabel = copy.button;
  const policy = policyParts(a.policy);
  const summary = a.summary ? cleanRefs(a.summary.replace(/^To \.\s*/, '')) : '';
  const classification = CLASSIFICATION[matter?.classification || ''] || titleCase(matter?.classification?.replace(/_/g, ' '));

  return (
    <div className="mx-auto w-full max-w-[720px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      {onBack && (
        <button onClick={onBack} className="mb-6 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground lg:hidden"><ArrowLeft className="size-4" />All approvals</button>
      )}

      <header>
        <h1 className="font-serif text-[26px] leading-[1.2] tracking-[-0.015em] text-balance md:text-[28px]">{dedash(a.title)}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-muted-foreground">
          <Pill tone={STATUS_META[a.status].tone}>{STATUS_META[a.status].label}</Pill>
          {pending && readiness.state === 'needs_recipient' && <Pill tone="blocked" icon={<TriangleAlert className="size-3" />}>{readiness.label}</Pill>}
          <RiskBadge riskClass={a.risk_class} />
          <span className="ml-1">Requested by Nyaya Setu · {relTime(a.created)}</span>
        </div>
        {summary && <p className="mt-4 text-[14px] leading-6 text-pretty text-muted-foreground">{summary}</p>}
      </header>

      {/* Consequence card: what happens and to whom, on what basis, under which policy, and who may say yes. */}
      <section aria-label="What this approval covers" className="mt-8 divide-y divide-line rounded-xl border bg-card">
        <Facts>
          <Fact label="Action">{actionLabel(a.action)} <span className="text-muted-foreground">· {RISK_CLASS_LABEL[a.risk_class as 0]}</span></Fact>
          {isEmail && (
            <Fact label="To">
              {storedTo.valid.length > 0 && <span className="block break-words">{storedTo.valid.join(', ')}</span>}
              {storedTo.status !== 'ok' && (
                <span className="flex items-start gap-1.5 font-medium text-blocked">
                  <TriangleAlert className="mt-[5px] size-3.5 shrink-0" aria-hidden />
                  <span>
                    {storedTo.status === 'missing' ? 'Recipient required' : 'Fix recipients'}
                    {storedTo.invalid.length > 0 && <span className="block text-[13px] font-normal">Not a usable address: {storedTo.invalid.join(', ')}</span>}
                    {pending && <span className="block text-[13px] font-normal text-muted-foreground">Add one in the email below before approving.</span>}
                  </span>
                </span>
              )}
              {!!a.payload?.cc?.length && <span className="block text-[13px] text-muted-foreground">cc {a.payload.cc.join(', ')}</span>}
            </Fact>
          )}
          <Fact label={terms().Matter}>
            {matter ? <Link href={`/matters/${matter.id}`} className="underline-offset-4 hover:underline">{matter.name} <span className="font-mono text-[12px] text-muted-foreground">#{matter.number}</span></Link> : <None />}
          </Fact>
        </Facts>
        <Facts>
          <Fact label="Basis">
            <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 shrink-0 text-ok" aria-hidden /><span><b className="font-medium nums">{a.basis_count}</b> verified source{a.basis_count === 1 ? '' : 's'}</span></span>
            {wp && wp.citations_total > 0 && <span className="block text-[13px] text-muted-foreground"><span className="nums">{wp.citations_verified} of {wp.citations_total}</span> citations resolve to the source</span>}
          </Fact>
          <Fact label="Unresolved">
            {a.unresolved_count > 0 ? (
              <Link href={`/matters/${a.matter}?tab=issues`} className="inline-flex items-center gap-1 text-judgment underline-offset-4 hover:underline">
                <b className="font-medium nums">{a.unresolved_count}</b> still need a lawyer’s judgment <ArrowRight className="size-3" aria-hidden />
              </Link>
            ) : <span className="text-muted-foreground">None</span>}
          </Fact>
          <Fact label="Data">
            <span className="inline-flex items-center gap-1.5"><Lock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />{classification || <None />}</span>
          </Fact>
        </Facts>
        <Facts>
          <Fact label="Policy">
            {policy.text || policy.ref || 'Firm execution policy'}
            {policy.text && policy.ref && <span className="block text-[13px] text-muted-foreground">{policy.ref}</span>}
          </Fact>
          <Fact label="Why">{a.reason ? cleanRefs(a.reason) : <None />}</Fact>
          <Fact label="Reviewer">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {partners.length > 0 && <span className="flex -space-x-1">{partners.slice(0, 3).map((p) => <Avatar key={p.id} name={p.name} initials={p.initials} className="size-5 text-[9px] ring-card" />)}</span>}
              <span>{reviewerText}</span>
              {pending && !canApprove && <span className="inline-flex items-center gap-1 text-[13px] font-medium text-judgment"><Lock className="size-3.5" aria-hidden />{requiredRoleLabel(a.required_role, lawyerWord())} (not you)</span>}
            </span>
          </Fact>
        </Facts>
      </section>

      {/* Email: editable, exactly what will be sent */}
      {isEmail && (
        <section className="mt-10">
          <SectionTitle action={edited ? <Pill tone="judgment">Edited by you</Pill> : pending ? <span className="text-[12px] text-muted-foreground">Edit before approving</span> : undefined}>The email</SectionTitle>
          <div className="overflow-hidden rounded-xl border bg-card">
            <FieldRow label="To">{pending ? (
              <>
                <Input value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} aria-label="To" aria-invalid={draftTo.status !== 'ok' || undefined} aria-describedby={draftTo.status !== 'ok' ? `to-err-${a.id}` : undefined}
                  placeholder="Recipient required" className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" />
                {draftTo.status !== 'ok' && (
                  <span id={`to-err-${a.id}`} className="flex items-center gap-1 pb-1 text-[13px] font-medium text-blocked">
                    <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                    {draftTo.status === 'missing' ? 'Recipient required: enter at least one email address.' : `Not a usable address: ${draftTo.invalid.join(', ')}`}
                  </span>
                )}
              </>
            ) : <span>{orig.to || <span className="font-medium text-blocked">No recipient</span>}</span>}</FieldRow>
            <FieldRow label="Cc">{pending ? <Input aria-label="Cc" value={draft.cc} onChange={(e) => setDraft({ ...draft, cc: e.target.value })} className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" placeholder="Optional" /> : <span>{orig.cc || <None />}</span>}</FieldRow>
            <FieldRow label="Subject">{pending ? <Input aria-label="Subject" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} className="h-8 border-0 bg-transparent px-0 font-medium shadow-none focus-visible:ring-0" /> : <span className="font-medium">{orig.subject}</span>}</FieldRow>
            {pending ? (
              <Textarea aria-label="Email body" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className="min-h-[300px] resize-y rounded-none border-0 bg-paper px-5 py-5 font-serif text-[15px] leading-7 shadow-none transition-colors focus-visible:bg-card focus-visible:ring-0 md:px-6" />
            ) : (
              <div className="bg-paper px-5 py-5 font-serif text-[15px] leading-7 whitespace-pre-wrap md:px-6">{orig.body}</div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
            {matrix.items[0] ? (
              <Link href={`/work/${matrix.items[0].id}`} className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                <FileSearch className="size-3.5" />View evidence: consent matrix ({matrix.items[0].citations_verified}/{matrix.items[0].citations_total} verified)
              </Link>
            ) : (
              <Link href={`/matters/${a.matter}?tab=work`} className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"><FileSearch className="size-3.5" />View evidence in the {terms().matter}</Link>
            )}
            {wpId && <Link href={`/work/${wpId}`} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">Nyaya Setu’s draft <ArrowRight className="size-3" /></Link>}
          </div>
        </section>
      )}

      {/* Work product sign-off: the memo, inline */}
      {isSignoff && (
        <section className="mt-10">
          <SectionTitle action={wp ? (
            <span className="inline-flex items-center gap-2 text-[12px] text-muted-foreground">
              <CitationBar verified={wp.citations_verified} total={wp.citations_total} />
              <span><b className="font-medium text-foreground nums">{wp.citations_verified}</b> of <span className="nums">{wp.citations_total}</span> citations verified</span>
            </span>
          ) : undefined}>The work product</SectionTitle>
          {!wp ? (
            <div className="h-64 animate-pulse rounded-xl bg-muted/60" />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3 text-[12.5px] text-muted-foreground md:px-6">
                <span className="min-w-0 truncate">{dedash(wp.title)} · v{wp.version}</span>
                <Link href={`/work/${wp.id}`} className="shrink-0 text-primary underline-offset-4 hover:underline">Open full document</Link>
              </div>
              <div className="max-h-[70vh] overflow-y-auto px-6 py-7 md:px-10 md:py-8">
                <LisaMarkdown content={wp.content || ''} />
              </div>
              <div className="border-t px-5 py-3 text-[12px] text-muted-foreground md:px-6">Every numbered chip opens the exact quoted span in its source. Unverified quotes were excluded before drafting.</div>
            </div>
          )}
        </section>
      )}

      {/* What happens */}
      <Collapsible className="mt-8 rounded-xl border bg-card">
        <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 rounded-xl px-5 py-3.5 text-left text-[13.5px] font-medium">
          What happens when you approve
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--dur-2) group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t px-5 py-4 text-[13px] leading-6 text-muted-foreground">
          {isEmail ? (
            <ul className="list-disc space-y-1 pl-4">
              <li>Approving records <b className="font-medium text-foreground">exactly this email</b>, including any edits you make here. Nyaya Setu does not send external email yet: you send the approved text from your own mail.</li>
              <li>The approved text is bound by a SHA-256 hash. If anything differs from what you approved, Nyaya Setu refuses to send.</li>
              <li>Sending is idempotent: a retry can never send twice.</li>
              <li>Your name, role, time, note and the hash are written to the {terms().matter}’s hash-chained audit trail.</li>
            </ul>
          ) : isSignoff ? (
            <ul className="list-disc space-y-1 pl-4">
              <li>The work product is marked <b className="font-medium text-foreground">Approved</b> under your name and can be treated as final.</li>
              <li>The plan continues to the next step; nothing is sent outside the firm by this approval.</li>
              <li>Your decision, role and time are written to the {terms().matter}’s hash-chained audit trail.</li>
            </ul>
          ) : (
            <p>Nyaya Setu performs this step exactly as described above. Your decision, role and time are written to the {terms().matter}’s audit trail.</p>
          )}
          <p className="mt-2">Return to Nyaya Setu sends your note back to the drafting step; Reject stops this action without running it.</p>
        </CollapsibleContent>
      </Collapsible>

      {/* Decision */}
      {pending ? (
        <section className="glass sticky bottom-0 z-10 -mx-5 mt-8 border-t border-foreground/[0.07] px-5 py-4 md:static md:mx-0 md:rounded-xl md:border md:bg-card md:bg-none md:p-5 md:shadow-none md:backdrop-blur-none">
          {mode && (
            <div className="mb-3">
              <label className="mb-1.5 block text-xs font-medium">{mode === 'return' ? 'What should Nyaya Setu change?' : 'Reason for rejecting (optional)'}</label>
              <Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder={mode === 'return' ? 'e.g. Soften the second paragraph and ask for a response within 5 business days.' : ''} />
            </div>
          )}
          <h2 className="mb-1 text-[13px] font-semibold">Your decision</h2>
          {!mode && <p className="mb-3 text-[13px] text-muted-foreground">{copy.consequence}</p>}
          {recipientBlocked && !mode && (
            <p className="mb-3 flex items-start gap-2 rounded-lg bg-blocked-soft px-3 py-2 text-[13px] text-blocked">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Recipient required. Add a valid email address in the To field before approving and sending. You can still return it to Nyaya Setu.
            </p>
          )}
          {!canApprove && (
            <p className="mb-3 flex items-start gap-2 rounded-lg bg-judgment-soft px-3 py-2 text-[13px] text-judgment">
              <Lock className="mt-0.5 size-3.5 shrink-0" />
              You are signed in as {user?.title || titleCase(user?.role)}. {approverText}. You can still return it to Nyaya Setu with a note.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {mode ? (
              <>
                <Button onClick={() => decide(mode)} disabled={!!busy || (mode === 'return' && !note.trim())} variant={mode === 'reject' ? 'destructive' : 'default'}>
                  {busy ? <Loader2 className="animate-spin" /> : mode === 'return' ? <RotateCcw /> : <X />}
                  {mode === 'return' ? 'Return to Nyaya Setu' : 'Reject'}
                </Button>
                <Button variant="ghost" onClick={() => { setMode(null); setNote(''); }}>Cancel</Button>
              </>
            ) : (
              <>
                <Button onClick={() => decide('approve')} disabled={!canApprove || recipientBlocked || !!busy} title={!canApprove ? approverText : recipientBlocked ? 'Recipient required' : undefined}>
                  {busy === 'approve' ? <Loader2 className="animate-spin" /> : isEmail ? <Send /> : <Stamp />}
                  {approveLabel}{edited ? ' (edited)' : ''}
                </Button>
                <Button variant="outline" onClick={() => setMode('return')} disabled={!!busy}><RotateCcw />Return to Nyaya Setu</Button>
                <Button variant="ghost" className="text-blocked hover:bg-blocked-soft hover:text-blocked" onClick={() => setMode('reject')} disabled={!!busy}><X />Reject</Button>
              </>
            )}
          </div>
        </section>
      ) : (
        <section className="mt-8 rounded-xl border bg-card p-5">
          <div className="flex items-start gap-3">
            <span className={cn('grid size-8 shrink-0 place-items-center rounded-full', a.status === 'approved' ? 'bg-ok-soft text-ok' : a.status === 'rejected' ? 'bg-blocked-soft text-blocked' : 'bg-run-soft text-run')}>
              {a.status === 'approved' ? <Check className="size-4" /> : a.status === 'rejected' ? <X className="size-4" /> : <RotateCcw className="size-4" />}
            </span>
            <div className="min-w-0 flex-1 text-[13.5px]">
              <p><b className="font-medium">{STATUS_META[a.status].label}</b> by {decider?.name || `${lawyerWord() === 'attorney' ? 'an' : 'a'} ${lawyerWord()}`}{decider?.title ? `, ${decider.title}` : ''} · {dateTime(a.decided_at)}</p>
              {a.decision_note && <p className="mt-1 text-muted-foreground">“{a.decision_note}”</p>}
              {isEmail && a.status === 'approved' && (
                <p className="mt-2 flex items-center gap-1.5 text-muted-foreground">
                  <Mail className="size-3.5" />
                  {outbox.items[0] ? (outbox.items[0].status === 'sent' ? <>Sent · {dateTime(outbox.items[0].sent_at)}</> : <>Not delivered: send the approved text from your own mail</>) : <>Nyaya Setu is recording it…</>}
                </p>
              )}
              <p className="mt-2 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                <Fingerprint className="size-3.5" />Recorded in the audit trail{a.payload_hash ? ` · approved text sha256 ${a.payload_hash.slice(0, 16)}…` : ''}
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/** One group of related facts in the consequence card. */
function Facts({ children }: { children: React.ReactNode }) {
  return <dl className="space-y-2.5 px-5 py-4 md:px-6">{children}</dl>;
}

/** Short muted label, the value carries the weight. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-4 sm:grid-cols-[88px_minmax(0,1fr)]">
      <dt className="text-[12.5px] leading-6 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-[14px] leading-6">{children}</dd>
    </div>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b px-5 py-1 text-[13.5px] transition-colors focus-within:bg-foreground/[0.02] md:px-6">
      <span className="w-14 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="min-w-0 flex-1 py-1">{children}</div>
    </div>
  );
}

export function CitationBar({ verified, total, className }: { verified: number; total: number; className?: string }) {
  const pct = total ? Math.round((verified / total) * 100) : 0;
  return (
    <span className={cn('inline-block h-1.5 w-12 overflow-hidden rounded-full bg-muted align-middle', className)} aria-hidden>
      <span className={cn('block h-full rounded-full', pct === 100 ? 'bg-ok' : 'bg-judgment')} style={{ width: `${total ? Math.max(4, pct) : 0}%` }} />
    </span>
  );
}
