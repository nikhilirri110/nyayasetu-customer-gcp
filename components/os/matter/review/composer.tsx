'use client';
// New review grid: title, questions (from a template or by hand), documents, mode.
import * as React from 'react';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, FolderClosed, Gauge, Plus, Table2, X } from 'lucide-react';
import { pb, osApi } from '@/lib/os/pb';
import { useLiveList } from '@/lib/os/hooks';
import type { SourceRecord } from '@/lib/os/types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { Btn } from '../bits';
import { TEMPLATES, TYPE_LABEL, keysFor, type ColType, type Template } from './model';
import { terms } from '@/lib/os/country';

interface DraftCol { id: number; question: string; type: ColType }
type Scope = 'all' | 'folder' | 'pick';

let nextId = 1;
const draft = (question = '', type: ColType = 'yes_no'): DraftCol => ({ id: nextId++, question, type });

const folderLabel = (f: string) => (f || 'Unfiled').replace(/^\d+[-_ ]*/, '').replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function GridComposer({ matterId, open, onOpenChange, onStarted, template }: {
  matterId: string; open: boolean; template?: string | null; onOpenChange: (v: boolean) => void; onStarted: (planId: string, title: string) => void;
}) {
  const f = React.useMemo(() => pb().filter('matter = {:m} && kind != "playbook"', { m: matterId }), [matterId]);
  const { items: all, loading } = useLiveList<SourceRecord>('sources', { filter: f, sort: 'folder,title', enabled: open });
  const sources = React.useMemo(() => all.filter((s) => s.status !== 'queued' && s.status !== 'failed'), [all]);
  const folders = React.useMemo(() => {
    const m = new Map<string, SourceRecord[]>();
    for (const s of sources) { const k = s.folder || ''; (m.get(k) || m.set(k, []).get(k)!).push(s); }
    return [...m.entries()];
  }, [sources]);

  const [title, setTitle] = React.useState('');
  const [cols, setCols] = React.useState<DraftCol[]>([draft()]);
  const [tpl, setTpl] = React.useState<string | null>(null);
  const [scope, setScope] = React.useState<Scope>('all');
  const [pickedFolders, setPickedFolders] = React.useState<Set<string>>(new Set());
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [fast, setFast] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setTitle(''); setCols([draft()]); setTpl(null); setScope('all'); setPickedFolders(new Set()); setPicked(new Set()); setFast(false);
    const t = TEMPLATES.find((x) => x.id === template);
    if (t) { setTpl(t.id); setTitle(t.title); setCols(t.columns.map((c) => draft(c.question, c.type))); }
  }, [open, template]);

  const applyTemplate = (t: Template) => {
    setTpl(t.id);
    setTitle(t.title);
    setCols(t.columns.map((c) => draft(c.question, c.type)));
  };
  const patch = (id: number, p: Partial<DraftCol>) => { setTpl(null); setCols((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c))); };
  const move = (i: number, d: -1 | 1) => setCols((cs) => {
    const j = i + d;
    if (j < 0 || j >= cs.length) return cs;
    const n = [...cs]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });
  const remove = (id: number) => setCols((cs) => (cs.length > 1 ? cs.filter((c) => c.id !== id) : cs));

  const chosen: string[] = scope === 'all' ? sources.map((s) => s.id)
    : scope === 'folder' ? sources.filter((s) => pickedFolders.has(s.folder || '')).map((s) => s.id)
      : sources.filter((s) => picked.has(s.id)).map((s) => s.id);
  const valid = cols.filter((c) => c.question.trim().length >= 4);
  const nonYesNo = valid.filter((c) => c.type !== 'yes_no').length;
  const canSubmit = title.trim().length >= 2 && valid.length > 0 && chosen.length > 0 && !busy && !(fast && nonYesNo === valid.length);

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      const keys = keysFor(valid.map((c) => c.question.trim()));
      const body = {
        title: title.trim(),
        columns: valid.map((c, i) => ({ key: keys[i], question: c.question.trim(), type: c.type })),
        ...(scope === 'all' ? {} : { source_ids: chosen }),
        fast_screen: fast,
      };
      const r = await osApi<{ plan: string }>(`/matters/${matterId}/tabular`, { method: 'POST', json: body });
      toast.success(`Nyaya Setu is filling “${body.title}”: ${chosen.length} documents × ${valid.length} questions.`);
      onStarted(r.plan, body.title);
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e.message || 'Could not start the review');
    } finally { setBusy(false); }
  };

  const toggle = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-3xl">
        <DialogHeader className="border-b px-6 pt-5 pb-4 text-left">
          <DialogTitle className="text-lg font-semibold">New review grid</DialogTitle>
          <DialogDescription className="text-[13px]">Ask the same questions of every document. Nyaya Setu answers each cell from the document itself and ties it to a quote you can open.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <section>
            <Label>Start from a template</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              {TEMPLATES.map((t) => (
                <button key={t.id} type="button" onClick={() => applyTemplate(t)}
                  className={cn('rounded-lg border px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/[0.03]', tpl === t.id && 'border-primary/60 bg-primary/[0.05] ring-1 ring-primary/20')}>
                  <span className="flex items-center gap-1.5 text-[13px] font-medium"><Table2 className="size-3.5 text-primary" />{t.name}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{t.columns.length} questions · {t.blurb}</span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <Label htmlFor="grid-title">Title</Label>
            <input id="grid-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Change-of-control sweep: material contracts"
              className="h-9 w-full rounded-md border bg-card px-3 text-[14px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20" />
          </section>

          <section>
            <Label aside={<span className="font-mono normal-case tracking-normal">{cols.length}/12</span>}>Questions · one column each</Label>
            <ol className="space-y-1.5">
              {cols.map((c, i) => (
                <li key={c.id} className="flex items-center gap-1.5">
                  <span className="w-5 shrink-0 text-right font-mono text-[11px] text-muted-foreground">{i + 1}</span>
                  <input aria-label={`Question ${i + 1}`} value={c.question} onChange={(e) => patch(c.id, { question: e.target.value })} placeholder="Ask a question of every document…"
                    className="h-8 min-w-0 flex-1 rounded-md border bg-card px-2.5 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20" />
                  <select aria-label={`Answer type for question ${i + 1}`} value={c.type} onChange={(e) => patch(c.id, { type: e.target.value as ColType })}
                    className="h-8 w-[104px] shrink-0 rounded-md border bg-card px-2 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20">
                    {(Object.keys(TYPE_LABEL) as ColType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                  </select>
                  <span className="hidden shrink-0 sm:flex">
                    <IconBtn label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></IconBtn>
                    <IconBtn label="Move down" disabled={i === cols.length - 1} onClick={() => move(i, 1)}><ArrowDown /></IconBtn>
                  </span>
                  <IconBtn label="Remove question" disabled={cols.length === 1} onClick={() => remove(c.id)}><X /></IconBtn>
                </li>
              ))}
            </ol>
            <Btn variant="ghost" className="mt-2 ml-5 text-primary" disabled={cols.length >= 12} onClick={() => { setTpl(null); setCols((cs) => [...cs, draft('', 'text')]); }}><Plus /> Add question</Btn>
          </section>

          <section>
            <Label aside={<span className="normal-case tracking-normal">{chosen.length} of {sources.length} selected</span>}>Documents</Label>
            <div role="radiogroup" aria-label="Documents to review" className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-[13px]">
              {([['all', `All documents`], ['folder', 'By folder'], ['pick', 'Choose documents']] as [Scope, string][]).map(([k, l]) => (
                <button key={k} role="radio" aria-checked={scope === k} type="button" onClick={() => setScope(k)}
                  className={cn('rounded-md px-3 py-1', scope === k ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{l}</button>
              ))}
            </div>
            {loading ? <div className="mt-3 h-24 animate-pulse rounded-lg bg-muted" /> : scope === 'all' ? (
              <p className="mt-2 text-[13px] text-muted-foreground">Every indexed document in the {terms().matter} ({sources.length}), excluding playbooks.</p>
            ) : scope === 'folder' ? (
              <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {folders.map(([k, list]) => (
                  <label key={k || '_'} className="flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-[13px] hover:bg-muted/40">
                    <Checkbox checked={pickedFolders.has(k)} onCheckedChange={() => setPickedFolders((s) => toggle(s, k))} />
                    <FolderClosed className="size-3.5 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{folderLabel(k)}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{list.length}</span>
                  </label>
                ))}
              </div>
            ) : (
              <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border">
                {folders.map(([k, list]) => {
                  const allOn = list.every((s) => picked.has(s.id));
                  return (
                    <div key={k || '_'}>
                      <label className="sticky top-0 z-[1] flex cursor-pointer items-center gap-2.5 border-b bg-muted/60 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground backdrop-blur">
                        <Checkbox checked={allOn ? true : list.some((s) => picked.has(s.id)) ? 'indeterminate' : false}
                          onCheckedChange={() => setPicked((p) => { const n = new Set(p); list.forEach((s) => (allOn ? n.delete(s.id) : n.add(s.id))); return n; })} />
                        {folderLabel(k)} <span className="font-mono font-normal">{list.length}</span>
                      </label>
                      {list.map((s) => (
                        <label key={s.id} className="flex cursor-pointer items-start gap-2.5 border-b px-3 py-1.5 text-[13px] last:border-b-0 hover:bg-muted/30">
                          <Checkbox className="mt-0.5" checked={picked.has(s.id)} onCheckedChange={() => setPicked((p) => toggle(p, s.id))} />
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-1">{s.doc_type || s.title}</span>
                            {s.counterparty && <span className="line-clamp-1 text-xs text-muted-foreground">{s.counterparty}</span>}
                          </span>
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-lg border bg-muted/25 px-4 py-3">
            <label className="flex cursor-pointer items-start gap-3">
              <Switch checked={fast} onCheckedChange={setFast} className="mt-0.5" aria-describedby="fast-help" />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[13px] font-medium"><Gauge className="size-3.5 text-muted-foreground" />Fast screen <span className="font-normal text-muted-foreground">(yes/no only, calibrated probabilities, no quotes)</span></span>
                <span id="fast-help" className="mt-0.5 block text-[12.5px] leading-relaxed text-muted-foreground">Uses a typed decision model for a quick first pass across many documents. Answers have no quote attached. Confirm with a full review.</span>
                {fast && nonYesNo > 0 && (
                  <span className="mt-1.5 block text-[12px] text-judgment">{nonYesNo === valid.length ? 'Add at least one yes/no question to run a fast screen.' : `${nonYesNo} question${nonYesNo === 1 ? ' isn’t' : 's aren’t'} yes/no and will be left blank in a fast screen.`}</span>
                )}
              </span>
            </label>
          </section>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t bg-muted/20 px-6 py-3 sm:flex-row sm:items-center">
          <p className="flex-1 text-[12.5px] text-muted-foreground">
            <span className="font-medium text-foreground">{chosen.length}</span> documents × <span className="font-medium text-foreground">{valid.length}</span> questions
            {' '}= {chosen.length * valid.length} cells · {fast ? 'screened, not quoted' : 'every answer tied to a quote'}
          </p>
          <div className="flex gap-2">
            <Btn onClick={() => onOpenChange(false)}>Cancel</Btn>
            <Btn variant="primary" disabled={!canSubmit} onClick={submit}>{busy ? 'Starting…' : fast ? 'Run fast screen' : 'Start review'}</Btn>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Label({ children, htmlFor, aside }: { children: React.ReactNode; htmlFor?: string; aside?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <label htmlFor={htmlFor} className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{children}</label>
      {aside && <span className="text-[11px] text-muted-foreground">{aside}</span>}
    </div>
  );
}

function IconBtn({ label, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest}
      className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-3.5">
      {children}
    </button>
  );
}
