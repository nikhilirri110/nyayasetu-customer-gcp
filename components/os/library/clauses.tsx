'use client';
// Clauses: the firm's approved language. Search + filters, a card grid, and a
// reader sheet with the text, drafting guidance and fallbacks.
import * as React from 'react';
import { toast } from 'sonner';
import { Copy, Check, ScrollText, Trash2 } from 'lucide-react';
import { useLiveList } from '@/lib/os/hooks';
import { osApi } from '@/lib/os/pb';
import { EmptyState, Pill } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { copyText, GLASS, POSITION_LABEL, POSITION_TONE, SearchBox, Select, useCanCurate } from './shared';
import { useLibParams } from './params';

export interface ClauseRecord {
  id: string; firm: string; key: string; title: string; category: string; jurisdiction: string;
  position: 'favorable' | 'balanced' | 'concessive' | 'fallback'; body: string; guidance: string;
  variants: { label: string; text: string }[] | null; tags: string[] | null; source: string; approved: boolean; usage_count: number;
}

export function Clauses() {
  const { clause: openId, set } = useLibParams();
  const { items, loading } = useLiveList<ClauseRecord>('clauses', { sort: 'category,title' });
  const [q, setQ] = React.useState('');
  const [cat, setCat] = React.useState('');
  const [jur, setJur] = React.useState('');
  const cats = React.useMemo(() => [...new Set(items.map((c) => c.category).filter(Boolean))].sort(), [items]);
  const jurs = React.useMemo(() => [...new Set(items.map((c) => c.jurisdiction).filter(Boolean))].sort(), [items]);
  const rows = items.filter((c) => (!cat || c.category === cat) && (!jur || c.jurisdiction === jur) &&
    (!q || `${c.title} ${c.category} ${c.body} ${(c.tags || []).join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  const open = items.find((c) => c.id === openId) || null;
  const filtered = !!(q || cat || jur);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Search clauses" className="w-full sm:w-72" />
        <Select value={cat} onChange={setCat} label="All categories" options={cats.map((c) => [c, c])} />
        <Select value={jur} onChange={setJur} label="Any jurisdiction" options={jurs.map((j) => [j, j])} />
        {!loading && !!items.length && <span className="ml-auto text-[13px] text-muted-foreground nums">{filtered ? `${rows.length} of ${items.length}` : `${items.length} clauses`}</span>}
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[148px] animate-pulse rounded-xl bg-muted/50" />)}</div>
        ) : !rows.length ? (
          <EmptyState icon={<ScrollText />} title={items.length ? 'No clauses match' : 'No clauses yet'} body={items.length ? 'Clear a filter or try another word.' : 'Approved firm language appears here.'} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((c) => (
              <li key={c.id}>
                <button onClick={() => set({ clause: c.id }, { push: true })}
                  className="group flex h-full w-full flex-col rounded-xl border bg-card p-5 text-left transition-[border-color,box-shadow] hover:border-foreground/20 hover:elev-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-[14.5px] font-medium leading-snug">{c.title}</span>
                    <Pill tone={POSITION_TONE[c.position] || 'muted'} className="mt-px">{POSITION_LABEL[c.position] || c.position}</Pill>
                  </span>
                  <span className="mt-1 text-xs text-muted-foreground">{c.category}{c.jurisdiction && c.jurisdiction !== 'General' ? ` · ${c.jurisdiction}` : ''}</span>
                  <span className="mt-3 line-clamp-2 text-[13px] leading-5 text-muted-foreground/90">{c.body}</span>
                  <span className="mt-auto flex items-center gap-2 pt-3.5 text-xs text-muted-foreground">
                    {!c.approved && <span className="text-judgment">Pending approval</span>}
                    {!!c.variants?.length && <span>{c.variants.length} fallback{c.variants.length === 1 ? '' : 's'}</span>}
                    {c.usage_count > 0 && <span className="ml-auto tabular-nums">Used {c.usage_count}×</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ClauseSheet clause={open} onClose={() => set({ clause: null })} />
    </div>
  );
}

function ClauseSheet({ clause, onClose }: { clause: ClauseRecord | null; onClose: () => void }) {
  const canCurate = useCanCurate();
  const [busy, setBusy] = React.useState(false);
  const c = clause;

  const copy = async (text: string, label: string) => {
    await copyText(text, label);
    if (c) osApi(`/library/clauses/${c.id}`, { method: 'POST', json: { action: 'used' } }).catch(() => {});
  };
  const act = async (action: 'approve' | 'unapprove') => {
    if (!c) return;
    setBusy(true);
    try { await osApi(`/library/clauses/${c.id}`, { method: 'POST', json: { action } }); toast.success(action === 'approve' ? 'Approved' : 'Approval withdrawn'); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!c || !window.confirm(`Delete “${c.title}” from the firm library?`)) return;
    setBusy(true);
    try { await osApi(`/library/clauses/${c.id}`, { method: 'DELETE' }); toast.success('Clause deleted'); onClose(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  return (
    <Sheet open={!!c} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-[640px]">
        {c && (
          <>
            <div className={cn('shrink-0 border-b px-5 py-4 pr-12', GLASS)}>
              <SheetTitle className="font-serif text-[21px] leading-tight font-normal">{c.title}</SheetTitle>
              <SheetDescription asChild>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <Pill tone={POSITION_TONE[c.position] || 'muted'}>{POSITION_LABEL[c.position]}</Pill>
                  <span>{c.category}</span>
                  {c.jurisdiction && c.jurisdiction !== 'General' && <span>· {c.jurisdiction}</span>}
                  {!c.approved && <Pill tone="judgment">Pending approval</Pill>}
                </div>
              </SheetDescription>
            </div>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
              <section>
                <div className="flex items-center justify-between pb-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Text</h3>
                  <Button size="sm" variant="outline" className="h-8" onClick={() => copy(c.body, 'Clause copied')}><Copy />Copy</Button>
                </div>
                <div className="rounded-xl border bg-card px-5 py-4 font-serif text-[15.5px] leading-7 whitespace-pre-wrap selection:bg-primary/15">{c.body}</div>
              </section>
              {c.guidance && (
                <section>
                  <h3 className="pb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Guidance</h3>
                  <div className="space-y-2 text-[13.5px] leading-6">{c.guidance.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
                </section>
              )}
              {!!c.variants?.length && (
                <section>
                  <h3 className="pb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Fallbacks</h3>
                  <ul className="space-y-3">
                    {c.variants.map((v, i) => (
                      <li key={i} className="rounded-xl border bg-card">
                        <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
                          <span className="text-[13px] font-medium">{v.label}</span>
                          <button onClick={() => copy(v.text, 'Fallback copied')} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"><Copy className="size-3" />Copy</button>
                        </div>
                        <p className="px-4 py-3 font-serif text-[15px] leading-7 whitespace-pre-wrap">{v.text}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {!!c.tags?.length && (
                <div className="flex flex-wrap gap-1.5">{c.tags.map((t) => <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{t}</span>)}</div>
              )}
              <p className="text-xs text-muted-foreground">Use in Word: copy, or insert from the Nyaya Setu add-in.</p>
            </div>
            {canCurate && (
              <div className={cn('flex shrink-0 items-center gap-2 border-t px-5 py-3', GLASS)}>
                <Button size="sm" variant="ghost" onClick={remove} disabled={busy} className="text-muted-foreground hover:bg-blocked-soft hover:text-blocked"><Trash2 />Delete</Button>
                <span className="flex-1" />
                {c.approved
                  ? <Button size="sm" variant="outline" onClick={() => act('unapprove')} disabled={busy}>Withdraw approval</Button>
                  : <Button size="sm" onClick={() => act('approve')} disabled={busy}><Check />Approve</Button>}
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
