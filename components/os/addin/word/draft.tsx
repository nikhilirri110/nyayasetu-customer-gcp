'use client';
// Draft: an instruction → text to insert at the cursor. Plus the firm clause
// library (shown only when the library is installed).
import * as React from 'react';
import { Check, FileInput, Library, Search, WandSparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AuditLine, Btn, ErrorNote, fieldCls, Label, Panel, Working } from '../kit';
import { addinFetch, useLisaCall, useSession } from '../session';
import { plain } from '../answer';
import type { DocAdapter } from '../office';

interface DraftResult { title: string; text: string; notes: string[] }
interface Clause { id: string; title: string; category: string; body: string; guidance: string }

export function DraftTab({ doc }: { doc: DocAdapter }) {
  const { session, matterId, matter } = useSession();
  const call = useLisaCall<DraftResult>();
  const [instruction, setInstruction] = React.useState('');
  const [useSel, setUseSel] = React.useState(false);
  const [text, setText] = React.useState('');
  const [inserted, setInserted] = React.useState(false);
  const [stages, setStages] = React.useState<string[]>([]);

  async function go() {
    if (!instruction.trim()) return;
    // Nyaya Setu drafts against the document in front of the lawyer (defined terms,
    // numbering), or just the selection when asked.
    const context = useSel ? await doc.selection() : (await doc.text()).slice(0, 60000);
    setInserted(false);
    setStages([matter ? `Reading the ${matter.name} deal context…` : 'Reading your instruction…', 'Drafting in house style…']);
    const r = await call.run((signal) => addinFetch<DraftResult>('/draft', {
      method: 'POST', signal, json: { matter: matterId || undefined, instruction: instruction.trim(), context: context || undefined, surface: 'word' },
    }));
    if (r) setText(plain(r.text));
  }

  async function insert() {
    await doc.insert(text);
    setInserted(true);
  }

  return (
    <Panel id="draft">
      <div className="space-y-2.5">
        <div>
          <Label htmlFor="df-inst">Draft</Label>
          <textarea
            id="df-inst" rows={3} value={instruction} onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); }}
            placeholder="A mutual confidentiality clause surviving three years after termination"
            className={cn(fieldCls, 'resize-y py-2 leading-snug')}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={useSel} onChange={(e) => setUseSel(e.target.checked)} className="size-3.5 accent-[var(--primary)]" />
            Base on selection only
          </label>
          <Btn tone="primary" onClick={go} disabled={call.busy || !instruction.trim()}><WandSparkles /> Draft</Btn>
        </div>
      </div>

      {call.busy && <Working stages={stages} startedAt={call.startedAt} onStop={call.stop} />}
      {call.error && <ErrorNote error={call.error} onRetry={go} />}
      {call.data && !call.busy && (
        <div className="space-y-2.5">
          <p className="font-serif text-[15px] leading-snug">{call.data.title}</p>
          <textarea
            aria-label="Draft text" value={text} onChange={(e) => { setText(e.target.value); setInserted(false); }}
            rows={Math.min(16, Math.max(6, text.split('\n').length + 2))}
            className={cn(fieldCls, 'resize-y py-2 font-serif text-[14px] leading-relaxed')}
          />
          {call.data.notes.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {call.data.notes.map((n, i) => <li key={i} className="flex gap-1.5"><span aria-hidden>·</span><span>{n}</span></li>)}
            </ul>
          )}
          <Btn tone="primary" className="w-full" onClick={insert} disabled={!text.trim()}>
            {inserted ? <><Check /> Inserted. Insert again</> : <><FileInput /> Insert at cursor</>}
          </Btn>
          <AuditLine />
        </div>
      )}

      {session?.clauses && <ClauseLibrary doc={doc} />}
    </Panel>
  );
}

function ClauseLibrary({ doc }: { doc: DocAdapter }) {
  const [q, setQ] = React.useState('');
  const [items, setItems] = React.useState<Clause[] | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [err, setErr] = React.useState('');

  React.useEffect(() => {
    const t = setTimeout(() => {
      addinFetch<{ available: boolean; items: Clause[] }>(`/clauses?q=${encodeURIComponent(q)}`)
        .then((r) => { setItems(r.items); setErr(''); })
        .catch((e) => setErr(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="border-t pt-4">
      <Label htmlFor="cl-q" aside={<Library className="size-3.5 text-muted-foreground" />}>Clause library</Label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input id="cl-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clauses" className={cn(fieldCls, 'h-8 pl-8')} />
      </div>
      {err && <p className="mt-2 text-xs text-blocked">{err}</p>}
      {items === null && !err && <div className="mt-3 space-y-2" aria-hidden>{[70, 55, 62].map((w) => <div key={w} className="h-3 rounded bg-muted motion-safe:animate-pulse" style={{ width: `${w}%` }} />)}</div>}
      {items && items.length === 0 && <p className="mt-3 text-xs text-muted-foreground">{q ? 'No clauses match.' : 'The library is empty.'}</p>}
      {items && items.length > 0 && (
        <ul className="mt-2 divide-y">
          {items.map((c) => (
            <li key={c.id} className="py-2">
              <button type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} className="w-full rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/45">
                <span className="block text-[13px] font-medium">{c.title}</span>
                {c.category && <span className="text-[11px] text-muted-foreground">{c.category}</span>}
              </button>
              {open === c.id && (
                <div className="mt-2 space-y-2">
                  <p className="max-h-48 overflow-auto rounded-md border bg-card px-2.5 py-2 font-serif text-[13px] leading-relaxed whitespace-pre-wrap">{c.body}</p>
                  {c.guidance && <p className="text-xs leading-relaxed text-muted-foreground"><span className="font-medium text-foreground">Guidance:</span> {c.guidance}</p>}
                  <Btn size="sm" onClick={async () => { await doc.insert(c.body); setDone(c.id); }}>
                    {done === c.id ? <><Check /> Inserted</> : <><FileInput /> Insert</>}
                  </Btn>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
