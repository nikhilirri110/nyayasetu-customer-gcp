'use client';
// "Show me why": the Evidence Drawer (brief §11, plan §6.4).
// Open from anywhere: useEvidence().openEvidence(id) or .openSource(sourceId, {start,end}).
// A focused review workspace: the source text with the exact span highlighted
// (Source pane) beside the review summary (Analysis pane). On phones the two
// panes become tabs. It shows how the quote was verified, what kind of
// authority it is, what the second review said, and whether a lawyer has
// reviewed it, each as a separate fact from its own stored field.
import * as React from 'react';
import Link from 'next/link';
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetClose } from '@/components/ui/sheet';
import { pb, osApi } from '@/lib/os/pb';
import type { EvidenceRecord, IssueRecord, SourceRecord, SourceTextRecord } from '@/lib/os/types';
import { AuthorityChip, VerifiedMark, Pill, SeverityBadge } from './ui';
import { shortDate, dateTime } from '@/lib/os/format';
import { terms, sourceName, lawyerWord } from '@/lib/os/country';
import {
  ArrowLeft, ExternalLink, FileText, Fingerprint, UserCheck, Scale, Users, X, ShieldCheck, ShieldAlert, Sparkles,
  History, CircleDashed, BookOpen,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type Target =
  | { kind: 'evidence'; id: string }
  | { kind: 'source'; id: string; start?: number; end?: number; label?: string };

type Span = { start?: number; end?: number; label?: string };

const Ctx = React.createContext<{ openEvidence: (id: string) => void; openSource: (id: string, span?: Span) => void }>({
  openEvidence: () => {},
  openSource: () => {},
});
export const useEvidence = () => React.useContext(Ctx);

const targetKey = (t: Target) => `${t.kind}:${t.id}:${t.kind === 'source' ? t.start ?? '' : ''}`;

export function EvidenceProvider({ children }: { children: React.ReactNode }) {
  const [target, setTarget] = React.useState<Target | null>(null);
  // Evidence opened from inside the drawer (e.g. "All support") stacks, so
  // Back returns to what the reviewer was reading.
  const [stack, setStack] = React.useState<Target[]>([]);
  const openRef = React.useRef(false);
  // The drawer is opened programmatically (no Radix Trigger), so remember the
  // element that had focus and return to it on close.
  const returnFocus = React.useRef<HTMLElement | null>(null);

  const show = React.useCallback((t: Target) => {
    if (!openRef.current) {
      const el = document.activeElement;
      returnFocus.current = el instanceof HTMLElement && el !== document.body ? el : null;
      setStack([]);
    }
    openRef.current = true;
    setTarget(t);
  }, []);

  const value = React.useMemo(() => ({
    openEvidence: (id: string) => show({ kind: 'evidence', id }),
    openSource: (id: string, span?: Span) => show({ kind: 'source', id, ...span }),
  }), [show]);

  const navigate = (t: Target) => {
    if (target && targetKey(target) !== targetKey(t)) setStack((s) => [...s, target]);
    setTarget(t);
  };
  const back = () => {
    const prev = stack[stack.length - 1];
    if (!prev) return;
    setStack(stack.slice(0, -1));
    setTarget(prev);
  };
  const close = React.useCallback(() => { openRef.current = false; setTarget(null); }, []);

  return (
    <Ctx.Provider value={value}>
      {children}
      <Sheet open={!!target} onOpenChange={(o) => { if (!o) close(); }}>
        <SheetContent
          side="right"
          onOpenAutoFocus={(e) => {
            // Land on the title so the reader hears what opened, not on a control.
            const t = document.querySelector<HTMLElement>('[data-evidence-title]');
            if (t) { e.preventDefault(); t.focus(); }
          }}
          onCloseAutoFocus={(e) => {
            const el = returnFocus.current;
            returnFocus.current = null;
            if (el && el.isConnected) { e.preventDefault(); el.focus({ preventScroll: true }); }
          }}
          // Our own labelled close button lives in the header; hide the default one.
          className="w-full gap-0 overflow-hidden p-0 sm:max-w-[760px] md:max-w-[min(1240px,calc(100vw-56px))] sm:rounded-l-2xl [&>button:last-child]:hidden"
        >
          {target && (
            <DrawerBody
              key={targetKey(target)}
              target={target}
              canGoBack={stack.length > 0}
              onBack={back}
              onNavigate={navigate}
              onClose={close}
            />
          )}
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  );
}

type Pane = 'source' | 'analysis';

function DrawerBody({ target, canGoBack, onBack, onNavigate, onClose }: {
  target: Target; canGoBack: boolean; onBack: () => void; onNavigate: (t: Target) => void; onClose: () => void;
}) {
  const [ev, setEv] = React.useState<EvidenceRecord | null>(null);
  const [issue, setIssue] = React.useState<IssueRecord | null>(null);
  const [source, setSource] = React.useState<SourceRecord | null>(null);
  const [text, setText] = React.useState<SourceTextRecord | null>(null);
  const [siblings, setSiblings] = React.useState<EvidenceRecord[]>([]);
  const [reviewer, setReviewer] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [pane, setPane] = React.useState<Pane>('source');
  const [savingReview, setSavingReview] = React.useState(false);
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  const uid = React.useId();

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let sourceId = target.kind === 'source' ? target.id : '';
        if (target.kind === 'evidence') {
          const e = await pb().collection('evidence').getOne<EvidenceRecord>(target.id);
          if (cancelled) return;
          setEv(e);
          sourceId = e.source;
          if (e.issue) {
            const [is, sib] = await Promise.all([
              pb().collection('issues').getOne<IssueRecord>(e.issue),
              pb().collection('evidence').getFullList<EvidenceRecord>({ filter: pb().filter('issue = {:i}', { i: e.issue }), sort: 'created' }),
            ]);
            if (!cancelled) { setIssue(is); setSiblings(sib); }
          }
          if (e.reviewed_by) pb().collection('users').getOne<any>(e.reviewed_by).then((u) => !cancelled && setReviewer(u.name)).catch(() => {});
        }
        if (sourceId) {
          const [s, t] = await Promise.all([
            pb().collection('sources').getOne<SourceRecord>(sourceId),
            pb().collection('source_texts').getFirstListItem<SourceTextRecord>(pb().filter('source = {:s}', { s: sourceId })).catch(() => null),
          ]);
          if (!cancelled) { setSource(s); setText(t); }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [target]);

  // After Back or switching evidence inside the drawer, the button that was
  // pressed is gone; keep focus inside the drawer on the new title.
  React.useEffect(() => {
    const a = document.activeElement;
    if (!a || a === document.body) titleRef.current?.focus();
  }, []);

  const start = target.kind === 'source' ? target.start ?? -1 : ev?.start ?? -1;
  const end = target.kind === 'source' ? target.end ?? -1 : ev?.end ?? -1;
  const isDocument = !ev || ev.authority_type === 'client_document' || ev.authority_type === 'firm_precedent';
  const verifiedSpan = !!ev && ev.verified && ev.match !== 'unverified';
  const verification = ev ? describeVerification(ev) : null;

  const toggleReview = async () => {
    if (!ev || savingReview) return;
    setSavingReview(true);
    try {
      const r = await osApi<{ human_reviewed: boolean }>(`/evidence/${ev.id}`, { method: 'POST' });
      setEv({ ...ev, human_reviewed: r.human_reviewed, reviewed_at: r.human_reviewed ? new Date().toISOString() : '' });
      if (!r.human_reviewed) setReviewer('');
      toast.success(r.human_reviewed ? 'Marked as reviewed by you' : 'Review cleared');
    } catch (e: any) { toast.error(e.message); } finally { setSavingReview(false); }
  };

  const title = issue ? issue.title : ev?.citation || source?.title || (target.kind === 'source' ? target.label : '') || 'Evidence';
  const locator = ev?.locator || (target.kind === 'source' ? target.label : '') || '';
  const excerptTone: ExcerptTone = !ev ? 'neutral' : verifiedSpan ? 'ok' : 'judgment';

  const sourcePane = (
    <>
      {loading ? (
        <div className="space-y-4 p-5 sm:p-6" aria-busy="true" aria-label="Loading source">
          <div className="h-64 animate-pulse rounded-xl bg-muted/70" />
          {[0, 1, 2].map((i) => <div key={i} className="h-3.5 animate-pulse rounded bg-muted" style={{ width: `${88 - i * 14}%` }} />)}
        </div>
      ) : ev && !isDocument ? (
        <div className="overflow-y-auto p-5 sm:p-6">
          <figure className="mx-auto max-w-[72ch] rounded-xl border border-line bg-paper p-5 elev-1">
            {ev.authority_type === 'model_inference' && <p className="mb-2 text-[13px] font-medium text-judgment">Nyaya Setu&apos;s analysis, not authority. Verify before relying.</p>}
            <blockquote className="font-serif text-[16px] leading-relaxed text-pretty">{ev.quote}</blockquote>
            {ev.citation && <figcaption className="mt-3 text-[13px] text-muted-foreground">{ev.citation}</figcaption>}
            {ev.url && (
              <a href={ev.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
                Open on {sourceName(ev.url)} <ExternalLink className="size-3.5" aria-hidden /><span className="sr-only">(opens in a new tab)</span>
              </a>
            )}
          </figure>
        </div>
      ) : text ? (
        <SourceExcerpt fill text={text.text} start={start} end={end} tone={excerptTone}
          statusLabel={ev ? verification?.short : target.kind === 'source' && start >= 0 ? 'Search match highlighted' : undefined} />
      ) : (
        <p className="m-5 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] text-muted-foreground sm:m-6">
          {source ? 'This document is not indexed yet, so its text cannot be shown.' : 'Source not available.'}
        </p>
      )}
    </>
  );

  const analysisPane = loading ? (
    <div className="space-y-3 p-5" aria-busy="true">
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-muted/60" />)}
    </div>
  ) : (
    <div className="space-y-6 p-5 sm:p-6">
      {issue && (
        <section aria-labelledby={`${uid}-issue`}>
          <DrawerLabel id={`${uid}-issue`}>Issue</DrawerLabel>
          <p className="text-[15px] font-medium leading-snug text-pretty">{issue.title}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <SeverityBadge severity={issue.severity} />
            {issue.consent_required !== 'n_a' && <Pill tone={issue.consent_required === 'yes' ? 'blocked' : issue.consent_required === 'ambiguous' ? 'judgment' : 'muted'}>Consent: {issue.consent_required}</Pill>}
          </div>
          {issue.description && <Clamp className="mt-2 text-[14px] leading-relaxed text-foreground/85">{issue.description}</Clamp>}
        </section>
      )}

      {ev && verification && (
        <section aria-labelledby={`${uid}-status`}>
          <DrawerLabel id={`${uid}-status`}>Status</DrawerLabel>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface text-[13px]">
            <StatusRow
              icon={verification.icon}
              tone={verification.tone}
              title={verification.title}
              body={<>
                {verification.body}
                {ev.note && isDocument && ev.note !== 'Supporting provision' && <span className="mt-1 block">{ev.note}</span>}
                {verification.caveat && <span className="mt-1 block text-muted-foreground">{verification.caveat}</span>}
              </>}
            />
            <StatusRow
              icon={ev.human_reviewed ? <UserCheck /> : <CircleDashed />}
              tone={ev.human_reviewed ? 'ok' : 'muted'}
              title={ev.human_reviewed ? `${lawyerWord(true)} review complete` : `${lawyerWord(true)} review pending`}
              body={ev.human_reviewed
                ? <>Marked reviewed{reviewer ? ` by ${reviewer}` : ''}{ev.reviewed_at ? `, ${dateTime(ev.reviewed_at)}` : ''}. A person&apos;s judgment, recorded in the audit trail.</>
                : <>No one has marked this evidence as reviewed yet.</>}
            />
          </ul>
        </section>
      )}

      {(issue?.checks?.jev || issue?.council) && (
        <section aria-labelledby={`${uid}-second`}>
          <DrawerLabel id={`${uid}-second`}>Second review</DrawerLabel>
          <div className="divide-y divide-line rounded-xl border border-line bg-surface text-[13px]">
            {issue?.council && <CouncilBlock council={issue.council} />}
            {issue?.checks?.jev && <SupportCheckBlock jev={issue.checks.jev} />}
          </div>
        </section>
      )}

      <section aria-labelledby={`${uid}-prov`}>
        <DrawerLabel id={`${uid}-prov`}>Provenance</DrawerLabel>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-line bg-surface p-4 text-[13px]">
          {isDocument ? (
            <>
              <Meta label="Document" value={source?.title} className="col-span-2" />
              <Meta label="Clause" value={locator ? <span className="font-mono">{locator}</span> : null} />
              {ev?.page ? <Meta label="Page" value={<span className="nums">{ev.page}</span>} /> : null}
              <Meta label="Version" value={source ? <>v{source.version || '1'}{source.received_at ? ` · ${shortDate(source.received_at)}` : ''}{ev?.version && source.version && ev.version !== source.version ? <span className="block text-muted-foreground">Quote taken from v{ev.version}</span> : null}</> : null} />
              <Meta label="Type" value={ev ? (ev.authority_type === 'firm_precedent' ? 'Client playbook' : source?.origin === 'email' ? 'Correspondence' : 'Client document') : source?.origin === 'email' ? 'Correspondence' : 'Document'} />
              <Meta label="Version hash" value={(ev?.source_hash || source?.content_hash) ? <span className="font-mono text-xs">{(ev?.source_hash || source?.content_hash || '').slice(0, 16)}</span> : null} icon={<Fingerprint className="size-3.5" />} />
              {start >= 0 && end > start && <Meta label="Characters" value={<span className="font-mono text-xs nums">{start.toLocaleString()} to {end.toLocaleString()}</span>} />}
            </>
          ) : ev ? (
            <>
              <Meta label="Citation" value={ev.citation} className="col-span-2" />
              {ev.court && <Meta label="Court" value={ev.court} />}
              <Meta label="Locator" value={ev.locator} />
              {ev.url && <Meta label="Service" value={sourceName(ev.url)} />}
              {ev.note && <Meta label="Relevance" value={ev.note} className="col-span-2" />}
            </>
          ) : null}
          {ev && <div className="col-span-2 flex items-center gap-1.5 border-t border-line pt-3"><AuthorityChip type={ev.authority_type} /></div>}
        </dl>
        {(ev?.matter || source?.matter) && (
          <Link href={`/matters/${ev?.matter || source?.matter}?tab=activity`} onClick={onClose}
            className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-md text-[13px] font-medium text-primary hover:underline">
            <History className="size-3.5" aria-hidden />Open the {terms().matter} audit trail
          </Link>
        )}
      </section>

      {siblings.length > 1 && (
        <section aria-labelledby={`${uid}-all`}>
          <DrawerLabel id={`${uid}-all`}>All support · {siblings.length}</DrawerLabel>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {siblings.map((s) => (
              <li key={s.id}>
                <button onClick={() => s.id !== ev?.id && onNavigate({ kind: 'evidence', id: s.id })} aria-current={s.id === ev?.id ? 'true' : undefined}
                  className={cn('row-hover flex w-full items-start gap-3 px-3.5 py-2.5 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', s.id === ev?.id && 'bg-accent-soft')}>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <AuthorityChip type={s.authority_type} />
                      {(s.authority_type === 'client_document' || s.authority_type === 'firm_precedent') && <VerifiedMark compact match={s.match} verified={s.verified} />}
                    </span>
                    <span className="mt-1 block truncate font-medium">{s.citation || s.locator || 'Source'}</span>
                    <span className="line-clamp-2 font-serif text-[13px] text-muted-foreground">“{s.quote}”</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Chrome: glass header. Reading surfaces below are opaque. */}
      <header className="glass z-10 border-b border-foreground/[0.07] px-3 pt-2.5 pb-2 sm:px-5">
        <div className="flex items-start gap-2">
          {canGoBack && (
            <button onClick={onBack} className="mt-0.5 inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft className="size-4" aria-hidden />Back<span className="sr-only"> to the previous evidence</span>
            </button>
          )}
          <div className="min-w-0 flex-1 px-1 pt-1">
            <ExpandableTitle ref={titleRef} title={title} />
            <SheetDescription className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
              {source ? (
                <>
                  <span className="inline-flex min-w-0 items-center gap-1"><FileText className="size-3.5 shrink-0" aria-hidden /><span className="min-w-0 truncate" title={source.title}>{source.title}</span></span>
                  {locator && <span className="shrink-0 rounded bg-foreground/[0.05] px-1.5 py-px font-mono text-[12px] text-foreground/80">{locator}</span>}
                  {ev?.page ? <span className="shrink-0">p. {ev.page}</span> : null}
                </>
              ) : ev ? (ev.court || (ev.authority_type === 'model_inference' ? 'Nyaya Setu analysis' : ev.citation ? 'External authority' : '')) : ''}
            </SheetDescription>
          </div>
          <SheetClose className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors duration-(--dur-1) hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" title="Close (Esc)">
            <X className="size-5" aria-hidden />
            <span className="sr-only">Close evidence review</span>
          </SheetClose>
        </div>
        {/* Phones: switch between the source and the analysis. */}
        <div role="tablist" aria-label="Evidence view" className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-foreground/[0.05] p-1 md:hidden"
          onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const next = pane === 'source' ? 'analysis' : 'source'; setPane(next); document.getElementById(`${uid}-tab-${next}`)?.focus(); } }}>
          {(['source', 'analysis'] as const).map((p) => (
            <button key={p} id={`${uid}-tab-${p}`} role="tab" aria-selected={pane === p} aria-controls={`${uid}-pane-${p}`} tabIndex={pane === p ? 0 : -1}
              onClick={() => setPane(p)}
              className={cn('h-9 rounded-md text-[14px] font-medium outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-ring',
                pane === p ? 'bg-surface text-foreground elev-1' : 'text-muted-foreground hover:text-foreground')}>
              {p === 'source' ? 'Source' : 'Analysis'}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] md:grid-rows-1">
        <section id={`${uid}-pane-source`} aria-label="Source" role="tabpanel" aria-labelledby={`${uid}-tab-source`}
          className={cn('min-h-0 flex-1 flex-col overflow-y-auto bg-canvas md:flex', pane === 'source' ? 'flex' : 'hidden')}>
          {sourcePane}
        </section>
        <section id={`${uid}-pane-analysis`} aria-label="Analysis" role="tabpanel" aria-labelledby={`${uid}-tab-analysis`}
          className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain border-line bg-background md:block md:border-l', pane === 'analysis' ? 'block' : 'hidden')}>
          {analysisPane}
        </section>
      </div>

      {/* Chrome: the review action. It sits below the panes, never over the text. */}
      {ev && (
        <div className="glass flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-foreground/[0.07] px-4 py-2.5 sm:px-6">
          <p className="min-w-0 text-[13px] text-muted-foreground">
            {ev.human_reviewed
              ? <>Reviewed{reviewer ? ` by ${reviewer}` : ''}{ev.reviewed_at ? ` · ${dateTime(ev.reviewed_at)}` : ''}</>
              : <>{lawyerWord(true)} review pending. Your review is recorded in the audit trail.</>}
          </p>
          <button onClick={toggleReview} disabled={savingReview} aria-pressed={ev.human_reviewed}
            className={cn('inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[14px] font-medium outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] disabled:opacity-60 [&_svg]:size-4',
              ev.human_reviewed ? 'border border-line bg-surface hover:bg-muted/60' : 'bg-primary text-primary-foreground hover:bg-primary/90')}>
            <UserCheck aria-hidden /> {ev.human_reviewed ? 'Clear my review' : 'Mark reviewed'}
          </button>
        </div>
      )}
    </div>
  );
}

/** Title that wraps to two lines, with a control to reveal the rest when it is longer. */
const ExpandableTitle = React.forwardRef<HTMLHeadingElement, { title: string }>(function ExpandableTitle({ title }, ref) {
  const inner = React.useRef<HTMLHeadingElement | null>(null);
  const [open, setOpen] = React.useState(false);
  const [overflows, setOverflows] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const check = () => { if (!open) setOverflows(el.scrollHeight > el.clientHeight + 1); };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [title, open]);
  return (
    <div>
      <SheetTitle asChild>
        <h2
          ref={(el) => { inner.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el; }}
          data-evidence-title
          tabIndex={-1}
          className={cn('text-[16px] leading-snug font-semibold tracking-[-0.005em] text-pretty outline-none focus-visible:underline sm:text-[17px]', !open && 'line-clamp-2')}
        >
          {title}
        </h2>
      </SheetTitle>
      {(overflows || open) && (
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-0.5 text-[13px] font-medium text-primary hover:underline">
          {open ? 'Show less' : 'Show full title'}
        </button>
      )}
    </div>
  );
});

type Tone = 'ok' | 'judgment' | 'blocked' | 'muted' | 'primary';

/**
 * What the stored verification fields actually establish. For matter
 * documents this is the deterministic quote check (evidence.match and
 * evidence.verified, set by the citation service). It says nothing about
 * whether Nyaya Setu's reading of the text is legally right.
 */
function describeVerification(ev: EvidenceRecord): { title: string; short: string; body: React.ReactNode; caveat?: string; tone: Tone; icon: React.ReactNode } {
  const doc = ev.authority_type === 'client_document' || ev.authority_type === 'firm_precedent';
  const caveat = 'This checks the quoted words only. It does not confirm that the interpretation is legally correct.';
  if (doc) {
    if (!ev.verified || ev.match === 'unverified') {
      return { title: 'Quote not found in source', short: 'Quote not found in source', tone: 'blocked', icon: <ShieldAlert />, body: 'The citation service could not find this quotation in the stored document version, so it is excluded from work product.' };
    }
    if (ev.match === 'fuzzy') {
      return { title: 'Quote matched to source, not word for word', short: 'Near-verbatim match to source', tone: 'judgment', icon: <ShieldCheck />, caveat, body: 'Found in the stored document with minor wording differences or omitted passages. Compare it with the highlighted text.' };
    }
    return {
      title: 'Quote verified against source', short: ev.match === 'exact' ? 'Quote verified against source: exact match' : 'Quote verified against source: typographic differences only',
      tone: 'ok', icon: <ShieldCheck />, caveat,
      body: ev.match === 'exact' ? 'The quotation appears word for word in the stored document version.' : 'The quotation appears in the stored document version, ignoring quotation marks, dashes, spacing and case.',
    };
  }
  if (ev.authority_type === 'model_inference') {
    return { title: 'Not verified: Nyaya Setu’s analysis', short: 'Nyaya Setu analysis, not verified', tone: 'judgment', icon: <Sparkles />, body: 'This is Nyaya Setu’s own reasoning, not a source. Verify before relying on it.' };
  }
  return {
    title: ev.verified ? `Citation retrieved from ${sourceName(ev.url)}` : 'Citation not verified',
    short: ev.verified ? 'Citation retrieved from the research service' : 'Citation not verified',
    tone: ev.verified ? 'primary' : 'judgment', icon: <BookOpen />,
    body: ev.verified ? 'This record came from the research service itself, not from a model’s memory. The excerpt is the service’s snippet; open the source to read it in context.' : 'This citation has not been checked against a research service.',
    caveat: 'Retrieval confirms the authority exists. It does not confirm that it supports the conclusion.',
  };
}

const TONE_TEXT: Record<Tone, string> = { ok: 'text-ok', judgment: 'text-judgment', blocked: 'text-blocked', muted: 'text-muted-foreground', primary: 'text-primary' };

function StatusRow({ icon, tone, title, body }: { icon: React.ReactNode; tone: Tone; title: string; body: React.ReactNode }) {
  return (
    <li className="flex gap-3 p-3.5">
      <span aria-hidden className={cn('mt-0.5 shrink-0 [&_svg]:size-4', TONE_TEXT[tone])}>{icon}</span>
      <div className="min-w-0">
        <p className={cn('text-[14px] font-medium', TONE_TEXT[tone] === 'text-muted-foreground' ? 'text-foreground' : TONE_TEXT[tone])}>{title}</p>
        <p className="mt-0.5 leading-relaxed text-foreground/80">{body}</p>
      </div>
    </li>
  );
}

// Plain meaning of each stored Council verdict (engine/src/capabilities/verify.ts).
const COUNCIL_MEANING: Record<string, string> = {
  confirmed: 'An independent AI reviewer re-read the source and reached the same conclusion as Nyaya Setu.',
  revised: 'An independent AI reviewer re-read the source and changed the severity or consent reading. The issue now shows the reviewer’s values.',
  disputed: 'An independent AI reviewer re-read the source and disagrees with Nyaya Setu’s conclusion. A lawyer needs to decide.',
};

function CouncilBlock({ council }: { council: NonNullable<IssueRecord['council']> }) {
  const c = council as IssueRecord['council'] & { panel?: { model?: string; verdict: string; consent_required?: string; note?: string }[]; agree?: boolean };
  const split = c!.agree === false;
  const verdict = c!.verdict;
  const label = split ? 'Council reviewers disagree' : `Council ${verdict}`;
  const meaning = split
    ? 'Two independent AI reviewers re-read the source and reached different conclusions, so the result is recorded as disputed. A lawyer needs to decide.'
    : COUNCIL_MEANING[verdict] || `Stored result: ${verdict}.`;
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium"><Users className="size-3.5 text-muted-foreground" aria-hidden />Council second review</span>
        <Pill tone={verdict === 'confirmed' && !split ? 'muted' : 'judgment'}>{label}</Pill>
      </div>
      <p className="mt-1.5 leading-relaxed text-foreground/80">{meaning} This is a model&apos;s review, not a lawyer&apos;s.</p>
      {c!.note && <p className="mt-2 border-l-2 border-line pl-3 leading-relaxed">{c!.note}</p>}
      {Array.isArray(c!.panel) && c!.panel.length > 1 && (
        <ul className="mt-2 space-y-1 text-[13px] text-muted-foreground">
          {c!.panel.map((p, i) => <li key={i}><span className="font-medium text-foreground/80">Reviewer {i + 1}</span>{p.model ? <span className="font-mono text-[12px]"> ({p.model})</span> : null}: {p.verdict}, consent {p.consent_required}</li>)}
        </ul>
      )}
      {c!.model && !(Array.isArray(c!.panel) && c!.panel.length > 1) && <p className="mt-2 font-mono text-[12px] text-muted-foreground">Reviewer model: {c!.model}</p>}
    </div>
  );
}

function SupportCheckBlock({ jev }: { jev: NonNullable<NonNullable<IssueRecord['checks']>['jev']> }) {
  const yes = jev.supports?.probabilities?.yes;
  return (
    <div className="p-4">
      <div className="mb-1 flex items-center gap-1.5 font-medium"><Scale className="size-3.5 text-muted-foreground" aria-hidden />Automated support check</div>
      <p className="leading-relaxed">
        Does the quoted passage, on its own, support the conclusion? Model answer: <b className="font-medium">{jev.supports?.choice || 'no answer'}</b>
        {typeof yes === 'number' && <> (model probability for &ldquo;yes&rdquo;: <span className="nums">{Math.round(yes * 100)}%</span>)</>}
        {jev.consent && <>. Consent reading: <b className="font-medium">{jev.consent.choice}</b></>}.
      </p>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {jev.escalate ? `Escalated to the Council: ${jev.reason}.` : 'Not escalated: consistent with Nyaya Setu’s conclusion.'} A model&apos;s estimate of textual support, not legal confidence.
      </p>
    </div>
  );
}

function DrawerLabel({ children, id }: { children: React.ReactNode; id?: string }) {
  return <h3 id={id} className="mb-2 text-[12px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{children}</h3>;
}

function Clamp({ children, className }: { children: React.ReactNode; className?: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className={className}>
      <p className={cn(!open && 'line-clamp-4')}>{children}</p>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-1 text-[13px] font-medium text-primary hover:underline">{open ? 'Show less' : 'Show more'}</button>
    </div>
  );
}

function Meta({ label, value, icon, className }: { label: string; value: React.ReactNode; icon?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="flex items-center gap-1 text-[12px] text-muted-foreground">{icon}{label}</dt>
      <dd className="mt-0.5 break-words">{value || '–'}</dd>
    </div>
  );
}

type ExcerptTone = 'ok' | 'judgment' | 'neutral';
const MARK_TONE: Record<ExcerptTone, string> = {
  ok: 'bg-ok-soft shadow-[inset_0_-2px_0_color-mix(in_oklab,var(--ok)_45%,transparent)]',
  judgment: 'bg-judgment-soft shadow-[inset_0_-2px_0_color-mix(in_oklab,var(--judgment)_45%,transparent)]',
  neutral: 'bg-accent-soft shadow-[inset_0_-2px_0_color-mix(in_oklab,var(--primary)_40%,transparent)]',
};

/**
 * The source text around the span, with the exact span highlighted in place.
 * `fill` lets it take the full height of a pane (the review workspace);
 * otherwise it is a bounded card.
 */
export function SourceExcerpt({ text, start, end, context = 1400, tone = 'judgment', fill, statusLabel }: {
  text: string; start: number; end: number; context?: number; tone?: ExcerptTone; fill?: boolean; statusLabel?: string;
}) {
  const ref = React.useRef<HTMLElement>(null);
  const box = React.useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = React.useState(false);
  // Centre the span inside the excerpt only; never scroll the drawer or page.
  React.useEffect(() => {
    const m = ref.current, c = box.current;
    if (!m || !c) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    c.scrollTo({ top: Math.max(0, m.offsetTop - c.clientHeight / 2 + m.offsetHeight / 2), behavior: reduce ? 'auto' : 'smooth' });
  }, [start, expanded]);
  const has = start >= 0 && end > start;
  const from = expanded || !has ? 0 : Math.max(0, text.lastIndexOf('\n', Math.max(0, start - context)) + 1);
  const to = expanded || !has ? text.length : Math.min(text.length, (text.indexOf('\n', end + context) + 1) || text.length);
  const shown = has ? text.slice(from, to) : text.slice(0, 6000);
  return (
    <div className={cn('overflow-hidden bg-paper', fill ? 'flex min-h-0 flex-1 flex-col' : 'rounded-xl border border-line elev-2')}>
      <div ref={box} tabIndex={0} aria-label="Document text"
        className={cn('relative overflow-y-auto font-serif text-[15px] leading-[1.75] whitespace-pre-wrap text-foreground/85 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          fill ? 'min-h-0 flex-1 px-5 py-6 sm:px-8' : 'max-h-[52vh] px-6 py-5')}>
        <div className={cn(fill && 'mx-auto max-w-[72ch]')}>
          {has ? (
            <>
              {from > 0 && <span className="text-muted-foreground">…</span>}
              {text.slice(from, start)}
              <mark ref={ref} className={cn('rounded-[3px] px-0.5 text-foreground [box-decoration-break:clone]', MARK_TONE[tone])}>{text.slice(start, end)}</mark>
              {text.slice(end, to)}
              {to < text.length && <span className="text-muted-foreground">…</span>}
            </>
          ) : shown}
        </div>
      </div>
      {(has || statusLabel) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line bg-surface px-4 py-2">
          <span className="min-w-0 text-[13px] text-muted-foreground">
            {statusLabel && <span className="font-medium text-foreground/80">{statusLabel}</span>}
            {statusLabel && has && <span aria-hidden> · </span>}
            {has && <span className="font-mono text-[12px] nums">{(end - start).toLocaleString()} characters highlighted</span>}
          </span>
          {has && (
            <button className="inline-flex min-h-8 items-center text-[13px] font-medium text-primary hover:underline" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
              {expanded ? 'Show excerpt only' : 'Show full document'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Inline citation chip for [[E:id]] tokens in Nyaya Setu-written text. */
export function CitationChip({ id, n }: { id: string; n?: number }) {
  const { openEvidence } = useEvidence();
  return (
    <button
      onClick={() => openEvidence(id)}
      className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-px items-center justify-center rounded-[5px] border border-primary/25 bg-primary/5 px-1 align-middle font-mono text-[10px] font-medium text-primary transition-colors duration-(--dur-1) hover:border-primary/40 hover:bg-primary/10"
      title="Show the source"
      aria-label={`Show the source${n ? ` for citation ${n}` : ''}`}
    >
      {n ?? '§'}
    </button>
  );
}
