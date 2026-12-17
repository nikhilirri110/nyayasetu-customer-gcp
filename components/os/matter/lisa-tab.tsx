'use client';
// Nyaya Setu, the matter conversation. Answers come from the matter record only,
// with passage chips that open the exact span in the source. Files can be
// attached (picker, paste, drop), and Nyaya Setu keeps a matter memory.
import * as React from 'react';
import { toast } from 'sonner';
import { ArrowUpRight, Bookmark, ChevronDown, CornerDownRight, ListChecks, ShieldCheck, TriangleAlert, Waypoints } from 'lucide-react';
import { pb, osApi } from '@/lib/os/pb';
import { useLiveList, useNow } from '@/lib/os/hooks';
import { relTime, usd } from '@/lib/os/format';
import { LisaMarkdown, type PassageRef } from '@/components/os/lisa-markdown';
import { Avatar, LisaMark } from '@/components/os/ui';
import type { MessageAttachment, MessageRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import { useMatter } from './data';
import { useCockpitNav } from './nav';
import { Btn, Skel } from './bits';
import { AttachmentChips, LisaComposer } from './lisa-composer';
import { MemoryPanel, RememberedNote, useMatterMemory } from './matter-memory';
import { terms } from '@/lib/os/country';

// Work for any practice area: deals, immigration, litigation, personal injury.
const suggested = () => [
  `Where does this ${terms().matter} stand?`,
  'What is blocking progress?',
  'Which deadlines are coming up?',
  'What changed since yesterday?',
];

type Action = { kind?: string; label: string; objective?: string; memory?: string; scope?: string; at?: string; steps?: string[]; nodes?: string[]; status?: string };

export function LisaTab() {
  const { id, matter, userById, issueRef } = useMatter();
  const nav = useCockpitNav();
  // Issue references [I:<id>] become register links (R-07) that open the issue panel.
  // A bold lead-in line ("**1. Consents**") followed by a single newline gets its own paragraph.
  const withIssueLinks = React.useCallback((content: string) => (content || '').replace(/^(\*\*[^*\n]+\*\*)[ \t]*\n(?!\n)/gm, '$1\n\n').replace(/\[I:([a-z0-9]+)\]/g, (_m, iid) => (issueRef.has(iid) ? `[${issueRef.get(iid)}](#issue:${iid})` : '')), [issueRef]);
  const onAnswerClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href') || '';
    if (href.startsWith('#issue:')) { e.preventDefault(); nav.openIssue(href.slice(7)); }
  };
  const f = React.useMemo(() => pb().filter('matter = {:m}', { m: id }), [id]);
  const { items, loading } = useLiveList<MessageRecord>('messages', { filter: f, sort: 'created' });
  const memory = useMatterMemory(id);
  const [memOpen, setMemOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const endRef = React.useRef<HTMLDivElement>(null);
  const now = useNow(30_000);
  const last = items[items.length - 1];

  // Follow the conversation only when it moves (a question sent, an answer landing); opening the tab
  // never scrolls the window, so the matter header stays in view.
  const seen = React.useRef<{ n: number; status?: string } | null>(null);
  React.useEffect(() => {
    if (loading) return;
    const prev = seen.current;
    seen.current = { n: items.length, status: last?.status };
    if (!prev || !items.length || (prev.n === items.length && prev.status === last?.status)) return;
    endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [loading, items.length, last?.status]);

  // Suggested prompts and follow-ups (no attachments; the composer sends those).
  const send = async (content: string) => {
    const c = content.trim();
    if (!c || busy) return;
    setBusy(true);
    try {
      await osApi(`/matters/${id}/messages`, { method: 'POST', json: { content: c } });
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  const runObjective = async (objective: string) => {
    try {
      await osApi(`/matters/${id}/objective`, { method: 'POST', json: { objective } });
      toast.success('Nyaya Setu is drafting a plan. Review it in the Plan tab.');
    } catch (e: any) { toast.error(e.message); }
  };
  const openSource = (sourceId: string) => nav.setTab('documents', { doc: sourceId });
  // "Ask Nyaya Setu" from the Graph tab arrives as ?ask=: put it in the composer, then drop it from the URL.
  const askParam = nav.params.get('ask');
  const [draft, setDraft] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!askParam) return;
    setDraft(askParam);
    nav.go({ ask: null }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askParam]);

  return (
    // Fills the viewport below the sticky tab bar (and the tab panel's pt-8) so the composer rests on the bottom edge.
    <div className="mx-auto flex min-h-[calc(100dvh-var(--cockpit-sticky,120px)-2rem)] w-full max-w-3xl flex-col">
      <div className="mb-6">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">Answers come from the {matter?.name || terms().matter} record only. Quotes open their source; its own analysis is labelled as hers.</p>
          <button onClick={() => setMemOpen((o) => !o)} aria-expanded={memOpen} className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 font-medium text-foreground/80 outline-none transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Bookmark className="size-3.5 text-lisa-accent" /> Memory{memory.matter.length ? <span className="nums text-muted-foreground">{memory.matter.length}</span> : null}
            <ChevronDown className={cn('size-3.5 transition-transform', memOpen && 'rotate-180')} />
          </button>
        </div>
        {memOpen && <div className="mt-3 rounded-xl border bg-card text-xs animate-fade"><MemoryPanel matterId={id} memory={memory} /></div>}
      </div>

      <div className="flex-1">
      {loading ? <div className="space-y-4">{[0, 1].map((i) => <Skel key={i} className="h-20" />)}</div> : (
        <ol className="space-y-8">
          {!items.length && (
            <li className="px-2 pt-10 pb-4 text-center">
              <LisaMark className="mx-auto size-9 text-sm" />
              <p className="mt-4 font-serif text-xl">Ask Nyaya Setu about this {terms().matter}.</p>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-pretty text-muted-foreground">It has read the {terms().matter} record. Attach, paste or drop files to ask about them too.</p>
              <div className="mx-auto mt-8 grid max-w-xl gap-2 text-left sm:grid-cols-2">
                {suggested().map((s) => (
                  <button key={s} onClick={() => send(s)} disabled={busy}
                    className="group flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-[13.5px] text-foreground/85 transition-colors hover:border-foreground/20 hover:bg-muted/40 hover:text-foreground disabled:opacity-50">
                    {s}
                    <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </button>
                ))}
              </div>
            </li>
          )}
          {items.map((m, n) => {
            if (m.role === 'user') {
              const u = userById(m.user);
              const files = (m.attachments || []) as MessageAttachment[];
              return (
                <li key={m.id} className="flex justify-end gap-2.5">
                  <div className="flex max-w-[85%] flex-col items-end gap-1.5">
                    {files.length > 0 && <AttachmentChips items={files} onOpen={openSource} />}
                    <div className="rounded-2xl rounded-tr-sm bg-primary/[0.07] px-4 py-2.5 text-[14px] leading-relaxed">{m.content}</div>
                  </div>
                  <Avatar name={u?.name} initials={u?.initials} className="mt-0.5 size-7 ring-0" />
                </li>
              );
            }
            const passages: PassageRef[] = (m.citations || []).map((c: any) => ({ key: c.key, source: c.source, start: c.start ?? -1, end: c.end ?? -1, label: c.label || c.locator || '' })).filter((p) => p.key && p.source);
            const all = (m.actions || []) as Action[];
            const imported = all.find((a) => a?.kind === 'imported');
            const remembered = all.filter((a) => a.kind === 'remembered' && a.label);
            const graphTrail = all.find((a) => a.kind === 'graph');
            const graphSkipped = all.find((a) => a.kind === 'graph_skipped');
            const verification = all.find((a) => a.kind === 'verification');
            const actions = all.filter((a) => a.label && a.kind !== 'remembered' && a.kind !== 'imported' && a.kind !== 'graph' && a.kind !== 'graph_skipped' && a.kind !== 'verification');
            const objectives = actions.filter((a) => a.kind === 'objective');
            const followUps = actions.filter((a) => a.kind !== 'objective');
            const isLast = n === items.length - 1;
            const pending = m.status === 'pending' || m.status === 'running';
            const prev = items[n - 1];
            const readingFiles = prev?.role === 'user' && (prev.attachments || []).length > 0;
            return (
              <li key={m.id} className="flex gap-3">
                <LisaMark state={pending ? 'running' : undefined} className="mt-0.5 size-7" />
                <div className="min-w-0 flex-1">
                  <p className="mb-1 text-xs text-muted-foreground">{imported ? `Nyaya Setu (previous version) · ${new Date(imported.at || m.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : `Nyaya Setu · ${relTime(m.created, now)}`}{(m.cost_usd || 0) > 0 && ` · ${usd(m.cost_usd)} API-equivalent`}</p>
                  {pending ? (
                    <div className="space-y-2 py-1" aria-live="polite">
                      <p className="text-sm text-muted-foreground">{readingFiles ? 'Nyaya Setu is reading the attached files…' : `Nyaya Setu is reading the ${terms().matter} record…`}</p>
                      <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
                      <div className="h-3 w-3/5 animate-pulse rounded bg-muted [animation-delay:150ms]" />
                    </div>
                  ) : m.status === 'failed' ? (
                    <p className="rounded-md bg-blocked-soft px-3 py-2 text-sm text-blocked">Nyaya Setu could not answer{m.error ? `: ${m.error}` : ''}. Try again or rephrase.</p>
                  ) : (
                    <div onClick={onAnswerClick} className="[&_a[href^='#issue:']]:rounded [&_a[href^='#issue:']]:bg-muted [&_a[href^='#issue:']]:px-1 [&_a[href^='#issue:']]:font-mono [&_a[href^='#issue:']]:text-[11px] [&_a[href^='#issue:']]:no-underline">
                      <LisaMarkdown content={withIssueLinks(m.content)} passages={passages} />
                    </div>
                  )}
                  {!pending && verification && <p className={cn('mt-2 inline-flex items-center gap-1.5 text-xs', verification.status === 'verified' || verification.status === 'corrected' ? 'text-muted-foreground' : 'font-medium text-blocked')}>{verification.status === 'verified' || verification.status === 'corrected' ? <ShieldCheck className="size-3.5" /> : <TriangleAlert className="size-3.5" />}{verification.label}</p>}
                  {!pending && graphSkipped && <p className="mt-2 text-xs text-muted-foreground">{graphSkipped.label}</p>}
                  {!pending && graphTrail && <GraphTrail a={graphTrail} onView={() => nav.setTab('graph', { focus: (graphTrail.nodes || []).join(',') })} />}
                  {!pending && remembered.map((a) => <RememberedNote key={a.memory || a.label} a={a} exists={!!a.memory && memory.ids.has(a.memory)} />)}
                  {!pending && objectives.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {objectives.map((a, k) => <Btn key={k} variant="primary" onClick={() => runObjective(a.objective || a.label)}><ListChecks /> {a.label || 'Run this as a plan'}</Btn>)}
                    </div>
                  )}
                  {/* Follow-ups only under the latest answer; older ones are stale once the conversation moves on. */}
                  {!pending && isLast && followUps.length > 0 && (
                    <div className="mt-4 border-t pt-2">
                      <p className="pt-1 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Follow up</p>
                      <ul className="divide-y divide-border/60">
                        {followUps.map((a, k) => (
                          <li key={k}>
                            <button onClick={() => send(a.label)} disabled={busy}
                              className="group flex w-full items-start gap-2.5 py-2 text-left text-[13.5px] leading-snug text-foreground/80 transition-colors hover:text-foreground disabled:opacity-50">
                              <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground group-hover:text-lisa-accent" />
                              <span className="flex-1">{a.label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      </div>
      {/* The composer floats as glass over the conversation; no opaque band over the canvas. */}
      <div className="sticky bottom-0 mt-8 pt-2 pb-4">
        <LisaComposer matterId={id} busy={busy} setBusy={setBusy} draft={draft} />
      </div>
      {/* After the sticky composer, so scrolling here reveals the whole last answer and its actions. */}
      <div ref={endRef} />
    </div>
  );
}

/** How Nyaya Setu used the knowledge graph for this answer: the steps, and a way to see them. */
function GraphTrail({ a, onView }: { a: Action; onView: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="mt-3 rounded-lg border bg-muted/25 text-[12.5px]">
      <div className="flex items-center gap-2 px-3 py-1.5">
        <Waypoints className="size-3.5 shrink-0 text-lisa-accent" />
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1 text-left text-muted-foreground hover:text-foreground">
          <span className="truncate">{a.label}</span>
          <ChevronDown className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-180')} />
        </button>
        {!!a.nodes?.length && <button onClick={onView} className="shrink-0 font-medium text-foreground/80 hover:text-foreground hover:underline">View in graph</button>}
      </div>
      {open && !!a.steps?.length && (
        <ol className="space-y-0.5 border-t px-3 py-2 text-muted-foreground">
          {a.steps.map((s, k) => <li key={k} className="flex gap-2"><span className="font-mono text-[11px] text-muted-foreground/60">{k + 1}</span>{s}</li>)}
        </ol>
      )}
    </div>
  );
}
