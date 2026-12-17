'use client';
// The evidence-linked issue register: dense tabular review. Every clause
// cell opens the exact span in the stored source; every row opens the full
// analysis and the lawyer's judgment actions.
import * as React from 'react';
import { ChevronDown, Keyboard, X } from 'lucide-react';
import { useEvidence } from '@/components/os/evidence-drawer';
import { EmptyState, Segmented, SeverityBadge } from '@/components/os/ui';
import { cleanRefs, TOPIC_LABEL } from '@/lib/os/format';
import type { IssueRecord } from '@/lib/os/types';
import { cn } from '@/lib/utils';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IssueMenu } from '@/components/os/context-menus';
import { useMatter, primaryEvidence } from './data';
import { useCockpitNav } from './nav';
import { ChangeBadge, ConsentPill, CouncilIcon, Empty, IssueStatus, JevIcon, Skel, VerifiedGlyph, STATUS_LABEL } from './bits';

const SEV_ORDER = { high: 0, medium: 1, low: 2 } as const;
const STATUS_ORDER: Record<string, number> = { needs_judgment: 0, open: 1, resolved: 2, accepted: 3, dismissed: 4, superseded: 5 };
type Group = 'none' | 'topic' | 'counterparty' | 'document';

function FilterMenu({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string; count?: number }[]; onChange: (v: string) => void }) {
  const current = options.find((o) => o.value === value);
  const on = value !== 'all';
  // Options with nothing in them are hidden (unless selected).
  const shown = options.filter((o) => o.count === undefined || o.count > 0 || o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className={cn('inline-flex h-8 items-center gap-1 rounded-lg border px-3 text-[13px] outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-ring', on ? 'border-primary/30 bg-accent-soft text-primary' : 'bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
          {label}{on && <>: <span className="font-medium">{current?.label}</span></>}
          <ChevronDown className="size-3.5 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 min-w-44 overflow-y-auto">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {shown.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value} className="text-[13px]">
              <span className="flex-1">{o.label}</span>
              {o.count !== undefined && <span className="ml-3 text-xs nums text-muted-foreground">{o.count}</span>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[13px] outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-ring', on ? 'border-judgment/30 bg-judgment-soft text-judgment' : 'bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
      {children}
    </button>
  );
}

export function IssuesTab() {
  const { matter, issues, sourceById, evidenceByIssue, issueRef, loading } = useMatter();
  const nav = useCockpitNav();
  const menuProps = (i: IssueRecord) => ({
    title: i.title, refLabel: issueRef.get(i.id), href: `/matters/${matter?.id || i.matter}?tab=issues&issue=${i.id}`,
    onOpen: () => nav.openIssue(i.id), onOpenSource: i.source ? () => nav.openDoc(i.source) : undefined,
  });
  const { openEvidence } = useEvidence();
  const [severity, setSeverity] = React.useState('all');
  const [status, setStatus] = React.useState('all');
  const [topic, setTopic] = React.useState('all');
  const [consent, setConsent] = React.useState('all');
  const [judgment, setJudgment] = React.useState(nav.params.get('view') === 'judgment');
  const [changed, setChanged] = React.useState(nav.params.get('view') === 'changed');
  const [group, setGroup] = React.useState<Group>('none');
  const [cursor, setCursor] = React.useState(0);
  const rowRefs = React.useRef<Map<string, HTMLElement>>(new Map());

  const count = (pred: (i: IssueRecord) => boolean) => issues.filter(pred).length;
  const filtered = React.useMemo(() => issues
    .filter((i) => severity === 'all' || i.severity === severity)
    .filter((i) => status === 'all' || (status === 'unresolved' ? i.status === 'open' || i.status === 'needs_judgment' : i.status === status))
    .filter((i) => topic === 'all' || i.topic === topic)
    .filter((i) => consent === 'all' || i.consent_required === consent)
    .filter((i) => !judgment || i.status === 'needs_judgment')
    .filter((i) => !changed || i.change === 'new' || i.change === 'changed')
    .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || (issueRef.get(a.id) || '').localeCompare(issueRef.get(b.id) || '')),
  [issues, severity, status, topic, consent, judgment, changed, issueRef]);

  const groups = React.useMemo(() => {
    if (group === 'none') return [{ key: '', label: '', items: filtered }];
    const m = new Map<string, IssueRecord[]>();
    for (const i of filtered) {
      const k = group === 'topic' ? TOPIC_LABEL[i.topic] || i.topic : group === 'counterparty' ? (i.counterparty || 'No counterparty') : (sourceById.get(i.source)?.title || 'No document');
      m.set(k, [...(m.get(k) || []), i]);
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, items]) => ({ key: k, label: k, items }));
  }, [filtered, group, sourceById]);
  const flat = React.useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // j / k / Enter: move through the register without the mouse.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        setCursor((c) => {
          const n = Math.max(0, Math.min(flat.length - 1, c + (e.key === 'j' ? 1 : -1)));
          const id = flat[n]?.id;
          if (id) rowRefs.current.get(id)?.scrollIntoView({ block: 'nearest' });
          return n;
        });
      } else if (e.key === 'Enter' && flat[cursor]) {
        e.preventDefault();
        nav.openIssue(flat[cursor].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flat, cursor, nav]);

  const topics = [...new Set(issues.map((i) => i.topic))].sort((a, b) => (TOPIC_LABEL[a] || a).localeCompare(TOPIC_LABEL[b] || b));
  const anyFilter = severity !== 'all' || status !== 'all' || topic !== 'all' || consent !== 'all' || judgment || changed;
  const clear = () => { setSeverity('all'); setStatus('all'); setTopic('all'); setConsent('all'); setJudgment(false); setChanged(false); };

  if (loading) return <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skel key={i} className="h-11" />)}</div>;
  if (!issues.length) return <EmptyState title="No issues yet" body="Nyaya Setu’s findings land here with the clause, the verified quote and its recommendation." />;
  const judgmentCount = count((i) => i.status === 'needs_judgment');
  const changedCount = count((i) => i.change === 'new' || i.change === 'changed');

  const clause = (i: IssueRecord) => {
    const ev = primaryEvidence(evidenceByIssue.get(i.id));
    if (!i.section && !ev) return <Empty />;
    return (
      <button onClick={(e) => { e.stopPropagation(); if (ev) openEvidence(ev.id); }} disabled={!ev}
        className="rounded border border-primary/20 bg-primary/5 px-1.5 py-px font-mono text-xs text-primary hover:bg-primary/10 disabled:opacity-60" title="Show the clause in the source">
        {i.section || ev?.locator}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <FilterMenu label="Severity" value={severity} onChange={setSeverity} options={[{ value: 'all', label: 'All' }, ...(['high', 'medium', 'low'] as const).map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), count: count((i) => i.severity === s) }))]} />
        <FilterMenu label="Status" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'unresolved', label: 'Unresolved', count: count((i) => i.status === 'open' || i.status === 'needs_judgment') }, ...Object.keys(STATUS_LABEL).filter((s) => s !== 'superseded').map((s) => ({ value: s, label: STATUS_LABEL[s].label, count: count((i) => i.status === s) }))]} />
        <FilterMenu label="Topic" value={topic} onChange={setTopic} options={[{ value: 'all', label: 'All' }, ...topics.map((t) => ({ value: t, label: TOPIC_LABEL[t] || t, count: count((i) => i.topic === t) }))]} />
        <FilterMenu label="Consent" value={consent} onChange={setConsent} options={[{ value: 'all', label: 'All' }, { value: 'yes', label: 'Required', count: count((i) => i.consent_required === 'yes') }, { value: 'ambiguous', label: 'Ambiguous', count: count((i) => i.consent_required === 'ambiguous') }, { value: 'no', label: 'Not required', count: count((i) => i.consent_required === 'no') }, { value: 'n_a', label: 'Not applicable', count: count((i) => i.consent_required === 'n_a') }]} />
        {(judgmentCount > 0 || judgment) && <Toggle on={judgment} onClick={() => setJudgment((v) => !v)}>Needs judgment <span className="nums opacity-70">{judgmentCount}</span></Toggle>}
        {(changedCount > 0 || changed) && <Toggle on={changed} onClick={() => setChanged((v) => !v)}>Changed <span className="nums opacity-70">{changedCount}</span></Toggle>}
        {anyFilter && <button onClick={clear} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-3.5" aria-hidden /> Clear</button>}
        <div className="ml-auto flex items-center gap-2.5">
          <span className="hidden text-[12.5px] text-muted-foreground sm:inline">Group</span>
          <Segmented<Group> label="Group issues by" value={group} onChange={setGroup}
            options={[['none', 'None'], ['topic', 'Topic'], ['counterparty', 'Counterparty'], ['document', 'Document']]} />
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="nums">{filtered.length === issues.length ? `${issues.length} issues` : `${filtered.length} of ${issues.length} issues`} · quotes checked against source</span>
        <span className="hidden items-center gap-1 md:inline-flex"><Keyboard className="size-3.5" /> <kbd className="font-mono">j</kbd>/<kbd className="font-mono">k</kbd> move · <kbd className="font-mono">↵</kbd> open</span>
      </div>

      {!filtered.length ? (
        <EmptyState title="No issues match these filters" action={<button onClick={clear} className="text-sm text-primary hover:underline">Clear filters</button>} />
      ) : (
        <>
          {/* Desktop: the dense register */}
          <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] table-fixed border-collapse text-[13px]">
                <thead>
                  <tr className="border-b bg-surface-muted text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    <th className="w-[64px] py-2.5 pr-2 pl-4 font-semibold">Ref</th>
                    <th className="w-[80px] px-2 py-2.5 font-semibold">Severity</th>
                    <th className="px-2 py-2.5 font-semibold">Issue</th>
                    <th className="w-[140px] px-2 py-2.5 font-semibold">Counterparty</th>
                    <th className="w-[150px] px-2 py-2.5 font-semibold">Document</th>
                    <th className="w-[76px] px-2 py-2.5 font-semibold">Clause</th>
                    <th className="w-[92px] px-2 py-2.5 font-semibold">Consent</th>
                    <th className="w-[112px] px-2 py-2.5 font-semibold">Status</th>
                    <th className="w-[64px] px-2 py-2.5 text-center font-semibold" title="Council second review">Council</th>
                    <th className="w-[52px] px-2 py-2.5 text-center font-semibold" title="Calibrated support check">Check</th>
                    <th className="w-[40px] py-2.5 pr-4 pl-2 text-center font-semibold" title="Quotes verified">✓</th>
                  </tr>
                </thead>
                {groups.map((g) => (
                  <tbody key={g.key || 'all'}>
                    {g.label && (
                      <tr className="border-b bg-surface-muted/60">
                        <td colSpan={11} className="px-4 py-2 text-xs font-medium">{g.label} <span className="ml-1 nums text-muted-foreground">{g.items.length}</span></td>
                      </tr>
                    )}
                    {g.items.map((i) => {
                      const idx = flat.indexOf(i);
                      const src = sourceById.get(i.source);
                      return (
                        <IssueMenu key={i.id} {...menuProps(i)}>
                        <tr ref={(el) => { if (el) rowRefs.current.set(i.id, el); }}
                          onClick={() => { setCursor(idx); nav.openIssue(i.id); }}
                          className={cn('group cursor-pointer border-b transition-colors duration-(--dur-1) last:border-b-0 hover:bg-muted/40', idx === cursor && 'bg-accent-soft/60 shadow-[inset_2px_0_0_var(--primary)]',
                            (i.status === 'resolved' || i.status === 'accepted' || i.status === 'dismissed') && 'text-muted-foreground')}>
                          <td className="py-3 pr-2 pl-4 align-top font-mono text-xs text-muted-foreground">{issueRef.get(i.id)}</td>
                          <td className="px-2 py-3 align-top"><SeverityBadge severity={i.severity} /></td>
                          <td className="px-2 py-3 align-top">
                            <div className="flex items-start gap-1.5">
                              <span className="line-clamp-2 font-medium leading-snug text-foreground group-hover:underline underline-offset-2">{i.title}</span>
                              <ChangeBadge change={i.change} note={cleanRefs(i.change_note || '', (id) => issueRef.get(id))} />
                            </div>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{TOPIC_LABEL[i.topic] || i.topic}</span>
                          </td>
                          <td className="max-w-40 px-2 py-3 align-top"><span className="line-clamp-2 text-xs leading-snug">{i.counterparty || <Empty />}</span></td>
                          <td className="max-w-44 px-2 py-3 align-top"><span className="line-clamp-2 text-xs leading-snug">{src?.title || <Empty />}</span></td>
                          <td className="px-2 py-3 align-top">{clause(i)}</td>
                          <td className="px-2 py-3 align-top"><ConsentPill value={i.consent_required} /></td>
                          <td className="px-2 py-3 align-top"><IssueStatus status={i.status} /></td>
                          <td className="px-2 py-3 text-center align-top"><CouncilIcon council={i.council} /></td>
                          <td className="px-2 py-3 text-center align-top"><JevIcon issue={i} /></td>
                          <td className="py-3 pr-4 pl-2 text-center align-top"><VerifiedGlyph verified={i.verified} /></td>
                        </tr>
                        </IssueMenu>
                      );
                    })}
                  </tbody>
                ))}
              </table>
            </div>
          </div>

          {/* Mobile: stacked rows */}
          <div className="space-y-5 md:hidden">
            {groups.map((g) => (
              <div key={g.key || 'all'}>
                {g.label && <p className="mb-2 text-xs font-medium">{g.label} <span className="nums text-muted-foreground">{g.items.length}</span></p>}
                <ul className="divide-y rounded-xl border bg-card">
                  {g.items.map((i) => (
                    <li key={i.id}>
                      <IssueMenu {...menuProps(i)}>
                      <button onClick={() => nav.openIssue(i.id)} className="row-hover w-full space-y-1.5 px-4 py-3.5 text-left">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs text-muted-foreground">{issueRef.get(i.id)}</span>
                          <SeverityBadge severity={i.severity} />
                          <ChangeBadge change={i.change} />
                          <span className="ml-auto"><IssueStatus status={i.status} /></span>
                        </div>
                        <p className="text-[14px] font-medium leading-snug">{i.title}</p>
                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="truncate">{sourceById.get(i.source)?.title}</span>
                          {i.section && <span className="font-mono text-primary">{i.section}</span>}
                          {i.consent_required !== 'n_a' && <>· consent <ConsentPill value={i.consent_required} /></>}
                        </p>
                      </button>
                      </IssueMenu>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
