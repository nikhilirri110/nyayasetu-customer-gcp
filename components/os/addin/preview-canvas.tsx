'use client';
// Preview canvases: stand-ins for the Word document and the Outlook message
// when the pane runs in a normal browser tab. They render the same state the
// preview adapters mutate (selection, comments, tracked changes, reply form).
import * as React from 'react';
import { MessageSquare, Reply } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Segmented, Select } from './kit';
import { usePreview, useMailPreview, type MailStore, type PreviewStore } from './office';
import { terms } from '@/lib/os/country';

type Mark = { start: number; end: number; kind: 'hl' | 'comment' | 'edit'; insert?: string; id?: number };

export function PreviewDocument({ store, onPick }: { store: PreviewStore; onPick: (source: string) => void }) {
  const s = usePreview(store);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    ref.current?.querySelector('[data-hl]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [s.highlight]);

  const pieces = React.useMemo(() => {
    const marks: Mark[] = [
      ...s.edits.map((e) => ({ start: e.start, end: e.end, kind: 'edit' as const, insert: e.insert, id: e.id })),
      ...s.comments.map((c) => ({ start: c.start, end: c.end, kind: 'comment' as const, id: c.id })),
      ...(s.highlight ? [{ ...s.highlight, kind: 'hl' as const }] : []),
    ];
    const cuts = new Set<number>([0, s.text.length]);
    for (const m of marks) { cuts.add(m.start); cuts.add(m.end); }
    const pts = [...cuts].sort((a, b) => a - b);
    const out: React.ReactNode[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      for (const m of marks) if (m.kind === 'edit' && m.start === a && m.insert) {
        out.push(<ins key={`i${m.id}`} className="bg-run-soft text-run underline decoration-run/50">{m.insert}</ins>);
      }
      const b = pts[i + 1];
      if (b === undefined || b === a) continue;
      const seg = s.text.slice(a, b);
      const over = marks.filter((m) => m.start <= a && m.end >= b && m.end > m.start);
      const del = over.some((m) => m.kind === 'edit');
      const com = over.some((m) => m.kind === 'comment');
      const hl = over.some((m) => m.kind === 'hl');
      out.push(
        <span key={`s${a}`} data-hl={hl && a === s.highlight?.start ? '' : undefined}
          className={cn(del && 'text-blocked line-through decoration-blocked/60', com && 'bg-judgment-soft', hl && 'bg-primary/15 ring-1 ring-primary/25')}>
          {seg}
        </span>,
      );
    }
    return out;
  }, [s.text, s.edits, s.comments, s.highlight]);

  function onMouseUp() {
    const sel = window.getSelection();
    const text = sel && ref.current?.contains(sel.anchorNode) ? sel.toString() : '';
    store.set({ selectionText: text });
  }

  return (
    <div className="flex h-full min-w-0 flex-col bg-muted/50">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b bg-card px-4">
        <span className="text-xs text-muted-foreground">Document</span>
        <Select aria-label="Sample document" value={s.source || ''} onChange={(e) => onPick(e.target.value)} className="max-w-md flex-1">
          {s.sources.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </Select>
        <span className="ml-auto text-[11px] text-muted-foreground">
          {s.edits.length} tracked · {s.comments.length} comments{s.selectionText ? ` · ${s.selectionText.length} chars selected` : ''}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-8">
        <article className="mx-auto max-w-[72ch] bg-card px-12 py-14 shadow-[0_1px_3px_oklch(0_0_0/0.08),0_8px_24px_oklch(0_0_0/0.05)]">
          {s.status === 'loading' && <div className="space-y-2" aria-hidden>{Array.from({ length: 12 }, (_, i) => <div key={i} className="h-3 rounded bg-muted motion-safe:animate-pulse" style={{ width: `${60 + ((i * 37) % 40)}%` }} />)}</div>}
          {s.status === 'error' && <p className="text-sm text-blocked">{s.error}</p>}
          {s.status === 'empty' && <p className="text-sm text-muted-foreground">Pick a {terms().matter} in the pane to load one of its documents.</p>}
          {s.status === 'ready' && (
            <>
              <h1 className="mb-8 font-serif text-2xl leading-tight text-balance">{s.title}</h1>
              <div ref={ref} onMouseUp={onMouseUp} className="font-serif text-[15px] leading-[1.7] whitespace-pre-wrap">{pieces}</div>
            </>
          )}
        </article>
        {s.comments.length > 0 && (
          <aside className="mx-auto mt-6 max-w-[72ch] space-y-2">
            {s.comments.map((c) => (
              <div key={c.id} className="flex gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
                <MessageSquare className="mt-0.5 size-3.5 shrink-0 text-judgment" />
                <p className="whitespace-pre-wrap">{c.text}</p>
              </div>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}

export function PreviewMessage({ store }: { store: MailStore }) {
  const s = useMailPreview(store);
  return (
    <div className="flex h-full min-w-0 flex-col bg-muted/50">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b bg-card px-4">
        <span className="text-xs text-muted-foreground">Message</span>
        <Segmented label="Mode" value={s.mode} onChange={(m) => store.set({ mode: m })} options={[{ value: 'read', label: 'Reading' }, { value: 'compose', label: 'Composing' }]} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-6">
        {s.status === 'loading' && <div className="mx-auto max-w-[72ch] space-y-2" aria-hidden>{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-3 rounded bg-muted motion-safe:animate-pulse" />)}</div>}
        {s.status === 'error' && <p className="text-sm text-blocked">{s.error}</p>}
        {s.status === 'empty' && <p className="text-sm text-muted-foreground">Pick a {terms().matter} in the pane to load a sample.</p>}
        {s.item && s.mode === 'read' && (
          <article className="mx-auto max-w-[72ch] rounded-xl border bg-card">
            <header className="border-b px-6 py-4">
              <h1 className="font-serif text-xl leading-snug text-balance">{s.item.subject}</h1>
              <p className="mt-1 text-xs text-muted-foreground">{s.item.from} · {s.item.fromEmail}</p>
              <p className="mt-2 rounded bg-judgment-soft px-2 py-1 text-[11px] text-judgment">Preview sample: the text of a real {terms().matter} document stands in for an email body.</p>
            </header>
            <div className="max-h-[60vh] overflow-auto px-6 py-4 text-[14px] leading-relaxed whitespace-pre-wrap">{s.item.body}</div>
          </article>
        )}
        {s.item && s.mode === 'compose' && (
          <div className="mx-auto max-w-[72ch] rounded-xl border bg-card">
            <div className="border-b px-6 py-3 text-xs text-muted-foreground">Re: {s.item.subject}</div>
            <textarea aria-label="Draft body" value={s.draft} onChange={(e) => store.set({ draft: e.target.value })} rows={14}
              placeholder="Write a rough draft here, then use Improve in the pane."
              className="w-full resize-y bg-transparent px-6 py-4 text-[14px] leading-relaxed outline-none" />
          </div>
        )}
        {s.reply !== null && s.mode === 'read' && (
          <div className="mx-auto mt-4 max-w-[72ch] rounded-xl border bg-card">
            <div className="flex items-center gap-2 border-b px-6 py-3 text-xs text-muted-foreground"><Reply className="size-3.5" /> Reply form (opened by the pane; you review and send)</div>
            <textarea aria-label="Reply" value={s.reply} onChange={(e) => store.set({ reply: e.target.value })} rows={10} className="w-full resize-y bg-transparent px-6 py-4 text-[14px] leading-relaxed outline-none" />
          </div>
        )}
      </div>
    </div>
  );
}
