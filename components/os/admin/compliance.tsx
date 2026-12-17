'use client';
// Compliance readiness: the firm's go-live controls workbook, live.
import * as React from 'react';
import { toast } from 'sonner';
import { ChevronDown, ExternalLink, Lock, PackageCheck, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Dot, EmptyState, Pill, Progress, Stat } from '@/components/os/ui';
import { useLiveList } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import type { ComplianceControlRecord, UserRecord } from '@/lib/os/types';
import { EVIDENCE_IN_PRODUCT } from './registry-data';
import { ErrorNote, Lede, Mono, StatGrid, TableSkeleton } from './shared';

type Status = ComplianceControlRecord['status'];
const STATUSES: Status[] = ['Not Started', 'In Progress', 'Implemented', 'Verified', 'Not Applicable'];
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
const done = (s: Status) => s === 'Implemented' || s === 'Verified';
/** Stored values are Title Case (from the firm workbook); the UI reads in sentence case. */
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const statusTone = (s: Status) => (s === 'Verified' || s === 'Implemented' ? 'ok' : s === 'In Progress' ? 'run' : 'muted') as 'ok' | 'run' | 'muted';
const priorityTone = (p: string) => (p === 'Critical' ? 'blocked' : p === 'High' ? 'judgment' : 'muted') as 'blocked' | 'judgment' | 'muted';

const selectCls = 'h-9 rounded-lg border bg-card px-2.5 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20';
const COLS = 'lg:grid-cols-[84px_minmax(0,1fr)_92px_148px_156px_32px]';
const LABEL = 'text-[11px] font-medium uppercase tracking-[0.07em] text-muted-foreground';

export function Compliance({ me }: { me: UserRecord | null }) {
  const { items, loading, error } = useLiveList<ComplianceControlRecord>('compliance_controls', { sort: 'control_id' });
  const canEdit = me?.role === 'admin' || me?.role === 'partner';
  const [domain, setDomain] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState<string | null>(null);

  // Keep workbook order (LAW, ORG, BR, MOD…) rather than alphabetical.
  const ordered = React.useMemo(() => {
    const prefix = ['LAW', 'ORG', 'BR', 'MOD', 'LOG', 'NET', 'ENC', 'SEC', 'TST'];
    const rank = (id: string) => { const p = prefix.indexOf(id.split('-')[0]); return (p < 0 ? 99 : p) * 1000 + (parseInt(id.split('-')[1]) || 0); };
    return [...items].sort((a, b) => rank(a.control_id) - rank(b.control_id));
  }, [items]);
  const domains = React.useMemo(() => Array.from(new Set(ordered.map((c) => c.domain))), [ordered]);

  const applicable = items.filter((c) => c.status !== 'Not Applicable');
  const complete = applicable.filter((c) => done(c.status)).length;
  const criticalOpen = applicable.filter((c) => c.priority === 'Critical' && !done(c.status)).length;
  const inProgress = items.filter((c) => c.status === 'In Progress').length;
  const notApplicable = items.length - applicable.length;
  const pct = applicable.length ? Math.round((complete / applicable.length) * 100) : 0;

  const filtered = !!(domain || priority || status || q);
  const rows = ordered.filter((c) =>
    (!domain || c.domain === domain) && (!priority || c.priority === priority) && (!status || c.status === status) &&
    (!q || `${c.control_id} ${c.requirement} ${c.owner} ${c.target}`.toLowerCase().includes(q.toLowerCase())));

  const update = async (c: ComplianceControlRecord, patch: { status?: Status; evidence?: string }) => {
    try {
      await osApi(`/compliance/${c.id}`, { method: 'POST', json: patch });
      toast.success(`${c.control_id} updated`, { description: 'Recorded in the audit trail.' });
    } catch (e: any) {
      toast.error(`${c.control_id} not updated`, { description: e?.message });
    }
  };

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Lede>{items.length || 52} go-live controls from the firm’s AI compliance workbook. Every change is audited.</Lede>
        {me && !canEdit && <span title="Partners and administrators update controls"><Pill tone="muted" icon={<Lock className="size-3" />}>View only</Pill></span>}
      </div>

      <StatGrid>
        <Stat label="Controls" value={loading ? '–' : items.length} hint={notApplicable ? `${notApplicable} not applicable` : undefined} />
        <Stat label="Complete" tone="ok" value={loading ? '–' : complete} hint={inProgress ? `${inProgress} in progress` : undefined} />
        <Stat label="Critical open" tone={criticalOpen ? 'blocked' : 'ok'} value={loading ? '–' : criticalOpen} hint="Block production go-live" />
        <div>
          <Stat label="Readiness" value={loading ? '–' : `${pct}%`} hint="Implemented or verified" />
          <Progress value={pct} tone="ok" className="mt-2.5" />
        </div>
      </StatGrid>

      <div>
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div className="relative md:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search controls" aria-label="Search controls" className={cn(selectCls, 'w-full pl-8')} />
          </div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Domain" value={domain} onChange={(e) => setDomain(e.target.value)} className={selectCls}>
              <option value="">All domains</option>{domains.map((d) => <option key={d}>{d}</option>)}
            </select>
            <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} className={selectCls}>
              <option value="">All priorities</option>{PRIORITIES.map((d) => <option key={d}>{d}</option>)}
            </select>
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
              <option value="">All statuses</option>{STATUSES.map((d) => <option key={d} value={d}>{sentence(d)}</option>)}
            </select>
          </div>
          {!loading && <span className="text-xs text-muted-foreground nums md:ml-auto">{filtered ? `${rows.length} of ${items.length}` : `${items.length} controls`}</span>}
        </div>

        <div className="mt-4">
          {error ? <ErrorNote message={error} /> : loading ? <TableSkeleton rows={8} /> : !rows.length ? (
            <EmptyState title={items.length ? 'No controls match these filters' : 'No controls loaded'} body={items.length ? undefined : 'Seed the firm workbook to track go-live readiness.'} />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className={cn('hidden gap-x-5 border-b px-5 pt-3 pb-2.5 lg:grid', COLS, LABEL)}>
                <span>Control</span><span>Requirement</span><span>Priority</span><span>Owner</span><span>Status</span><span />
              </div>
              <ul className="divide-y divide-border/70">
                {rows.map((c) => {
                  const isOpen = open === c.id;
                  const inProduct = EVIDENCE_IN_PRODUCT[c.control_id];
                  return (
                    <li key={c.id}>
                      <div className={cn('grid grid-cols-[1fr_auto] gap-x-5 gap-y-2 px-5 py-4 lg:items-start', COLS)}>
                        <div className="col-span-2 flex items-center gap-2 lg:col-span-1 lg:block lg:pt-0.5">
                          <Mono className="font-medium">{c.control_id}</Mono>
                          <span className="text-xs text-muted-foreground lg:hidden">· {c.domain}</span>
                        </div>
                        <button type="button" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen} className="col-span-2 min-w-0 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring lg:col-span-1">
                          <p className="text-[13.5px] leading-relaxed text-pretty">{c.requirement}</p>
                          <p className="mt-0.5 hidden text-xs text-muted-foreground lg:block">{c.domain}</p>
                          {inProduct && (
                            <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                              <PackageCheck className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
                              <span><span className="font-medium text-ok">Evidence in product</span> · {inProduct}</span>
                            </p>
                          )}
                        </button>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:contents">
                          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground lg:pt-1"><Dot tone={priorityTone(c.priority)} />{c.priority}</span>
                          <span className="text-xs text-muted-foreground lg:pt-1">{c.owner}</span>
                        </div>
                        <div className="lg:contents">
                          {canEdit ? (
                            <select aria-label={`${c.control_id} status`} value={c.status} onChange={(e) => update(c, { status: e.target.value as Status })}
                              className={cn('h-8 w-full max-w-[156px] rounded-md border border-border/70 bg-transparent px-2 text-[13px] outline-none transition-colors hover:border-border hover:bg-card focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 lg:-mt-1',
                                done(c.status) ? 'text-ok' : c.status === 'In Progress' ? 'text-run' : 'text-muted-foreground')}>
                              {STATUSES.map((s) => <option key={s} value={s}>{sentence(s)}</option>)}
                            </select>
                          ) : <span><Pill tone={statusTone(c.status)}>{sentence(c.status)}</Pill></span>}
                        </div>
                        <button type="button" onClick={() => setOpen(isOpen ? null : c.id)} aria-label={isOpen ? 'Collapse' : 'Expand'} className="hidden size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:-mt-1 lg:grid">
                          <ChevronDown className={cn('size-4 transition-transform duration-(--dur-2)', isOpen && 'rotate-180')} />
                        </button>
                      </div>
                      {isOpen && <ControlDetail c={c} canEdit={canEdit} onSave={(evidence) => update(c, { evidence })} />}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ControlDetail({ c, canEdit, onSave }: { c: ComplianceControlRecord; canEdit: boolean; onSave: (evidence: string) => void }) {
  const [ev, setEv] = React.useState(c.evidence || '');
  React.useEffect(() => setEv(c.evidence || ''), [c.evidence]);
  const dirty = ev !== (c.evidence || '');
  return (
    <div className="grid animate-fade gap-6 border-t border-border/70 bg-foreground/[0.02] px-5 py-5 lg:grid-cols-3 lg:pl-[calc(84px+2.5rem)]">
      <div>
        <p className={LABEL}>Target</p>
        <p className="mt-1.5 text-[13px] leading-relaxed">{c.target || <span className="text-muted-foreground">–</span>}</p>
      </div>
      <div>
        <p className={LABEL}>Verification</p>
        <p className="mt-1.5 text-[13px] leading-relaxed">{c.verification || <span className="text-muted-foreground">–</span>}</p>
        {c.source_url && (
          <a href={c.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline">
            Source <ExternalLink className="size-3" />
          </a>
        )}
      </div>
      <div>
        <label htmlFor={`ev-${c.id}`} className={LABEL}>Evidence</label>
        {canEdit ? (
          <>
            <textarea id={`ev-${c.id}`} value={ev} onChange={(e) => setEv(e.target.value)} rows={3} placeholder="Link or describe the evidence for auditors"
              className="mt-1.5 w-full resize-y rounded-lg border bg-card px-2.5 py-2 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={!dirty} onClick={() => onSave(ev)} className="h-8 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40">Save evidence</button>
              {dirty && <button type="button" onClick={() => setEv(c.evidence || '')} className="h-8 rounded-md px-2.5 text-[13px] text-muted-foreground hover:text-foreground">Discard</button>}
            </div>
          </>
        ) : <p className="mt-1.5 text-[13px] leading-relaxed">{c.evidence || <span className="text-muted-foreground">None recorded</span>}</p>}
      </div>
    </div>
  );
}
