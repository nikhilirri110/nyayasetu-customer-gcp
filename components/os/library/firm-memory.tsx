'use client';
// Firm memory: standards Nyaya Setu applies on every matter, so work product keeps
// the firm's conventions whoever is on the team. Partners, admins and
// knowledge leads set them; anyone (or Nyaya Setu, from a conversation) can suggest.
import * as React from 'react';
import { toast } from 'sonner';
import { Bookmark, Check, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useDirectory, useLiveList, useUser } from '@/lib/os/hooks';
import { shortDate } from '@/lib/os/format';
import type { MemoryRecord } from '@/lib/os/types';
import { Btn } from '@/components/os/matter/bits';
import { cn } from '@/lib/utils';
import { LisaMarkdown } from '@/components/os/lisa-markdown';
import { terms } from '@/lib/os/country';

const CURATORS = ['partner', 'admin', 'knowledge'];
const EXAMPLES = [
  'Client letters are addressed to the client by first name and signed by the responsible attorney.',
  'Cite the USCIS Policy Manual by volume, part and chapter, with the date you checked it.',
  'Personal injury demand letters never state a settlement figure without partner approval.',
];
const HEADING = 'flex items-center gap-2 pb-2 text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground';
/** Quiet on pointer devices until the row is hovered or focused; always visible on touch. */
const REVEAL = 'opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100';

export function FirmMemory() {
  const user = useUser();
  const { byId } = useDirectory();
  const curator = !!user && CURATORS.includes(user.role);
  const { items, loading } = useLiveList<MemoryRecord>('memories', { filter: 'scope = "firm"', sort: 'created' });
  const active = items.filter((m) => m.status === 'active' && m.kind !== 'knowledge_card');
  const suggested = items.filter((m) => m.status === 'suggested' && m.kind !== 'knowledge_card');
  const cards = items.filter((m) => m.kind === 'knowledge_card');
  const [draft, setDraft] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const add = async () => {
    const text = draft.trim();
    if (text.length < 3) return;
    setSaving(true);
    try {
      const r = await osApi<{ status: string }>('/memory', { method: 'POST', json: { scope: 'firm', text } });
      setDraft('');
      if (r.status === 'suggested') toast.success('Suggested. A partner, admin or knowledge lead can adopt it.');
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };
  const who = (m: MemoryRecord) => m.origin === 'lisa' ? 'Suggested by Nyaya Setu' : `${byId(m.created_by)?.name || 'Someone'}`;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_260px] lg:gap-14">
      <div className="min-w-0 space-y-10">
        <form onSubmit={(e) => { e.preventDefault(); add(); }} className="rounded-xl border bg-card p-5">
          <label htmlFor="firm-mem" className="text-[14px] font-medium">{curator ? 'Add a firm standard' : 'Suggest a firm standard'}</label>
          <textarea id="firm-mem" rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000}
            placeholder={`How should Nyaya Setu work on every ${terms().matter}? One instruction per entry.`}
            className="mt-2.5 w-full resize-none rounded-lg border bg-card px-3 py-2 text-[13.5px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">{curator ? `Applies to every ${terms().matter} once added.` : 'A partner, admin or knowledge lead reviews it first.'}</p>
            <Btn type="submit" variant="primary" disabled={saving || draft.trim().length < 3}><Plus /> {curator ? 'Add' : 'Suggest'}</Btn>
          </div>
        </form>

        {suggested.length > 0 && (
          <section aria-labelledby="mem-suggested">
            <h2 id="mem-suggested" className={HEADING}>Suggestions waiting<span className="font-mono font-normal nums">{suggested.length}</span></h2>
            <ul className="divide-y divide-border/70 rounded-xl border bg-card">
              {suggested.map((m) => <Row key={m.id} m={m} meta={`${who(m)} · ${shortDate(m.created)}`} curator={curator} mine={m.created_by === user?.id} suggested />)}
            </ul>
          </section>
        )}

        {cards.length > 0 && <KnowledgeCards cards={cards} curator={curator} />}

        <section aria-labelledby="mem-active">
          <h2 id="mem-active" className={HEADING}>Standards Nyaya Setu applies{active.length > 0 && <span className="font-mono font-normal nums">{active.length}</span>}</h2>
          {loading ? (
            <div className="divide-y rounded-xl border bg-card" aria-busy="true" aria-label="Loading">
              {[0, 1].map((i) => <div key={i} className="space-y-2 px-5 py-4"><div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" /><div className="h-3 w-40 animate-pulse rounded bg-muted/70" /></div>)}
            </div>
          ) : active.length ? (
            <ul className="divide-y divide-border/70 rounded-xl border bg-card">
              {active.map((m) => <Row key={m.id} m={m} meta={`${who(m)} · ${shortDate(m.created)}`} curator={curator} mine={m.created_by === user?.id} />)}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed px-5 py-5 text-[13px] text-muted-foreground">
              <p>None yet. Firms keep standards like these:</p>
              <ul className="mt-3 space-y-2.5">
                {EXAMPLES.map((x) => (
                  <li key={x} className="flex items-start gap-2.5">
                    <Bookmark className="mt-0.5 size-3.5 shrink-0 text-lisa-accent" aria-hidden />
                    <span className="flex-1 leading-relaxed">{x}</span>
                    <button onClick={() => setDraft(x)} className="shrink-0 rounded px-1 text-xs font-medium text-primary hover:underline">Use</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <aside className="text-[13px] leading-relaxed text-muted-foreground lg:pt-1">
        <h2 className="text-[14px] font-semibold text-foreground">How memory works</h2>
        <dl className="mt-3 space-y-3">
          <div><dt className="font-medium text-foreground">Firm memory</dt><dd className="mt-0.5">House style, citation habits and sign-off rules Nyaya Setu follows on every {terms().matter}.</dd></div>
          <div><dt className="font-medium text-foreground">{terms().Matter} memory</dt><dd className="mt-0.5">Set in each {terms().matter}&rsquo;s Nyaya Setu tab. It wins where the two conflict.</dd></div>
        </dl>
        <p className="mt-3">Every change is in the audit trail.</p>
      </aside>
    </div>
  );
}

function Row({ m, meta, curator, mine, suggested }: { m: MemoryRecord; meta: string; curator: boolean; mine: boolean; suggested?: boolean }) {
  const [editing, setEditing] = React.useState(false);
  const [text, setText] = React.useState(m.text);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e: any) { toast.error(e.message); } };
  return (
    <li className="group flex items-start gap-3 px-5 py-3.5">
      {m.origin === 'lisa' ? <Sparkles className="mt-0.5 size-4 shrink-0 text-lisa-accent" aria-hidden /> : <Bookmark className="mt-0.5 size-4 shrink-0 text-lisa-accent" aria-hidden />}
      <div className="min-w-0 flex-1">
        {editing ? (
          <textarea autoFocus rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} aria-label="Edit standard"
            className="w-full resize-none rounded-md border bg-card px-2.5 py-1.5 text-[13.5px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20" />
        ) : <p className="text-[13.5px] leading-relaxed">{m.text}</p>}
        <p className="mt-1 text-xs text-muted-foreground">{meta}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {editing ? (
          <>
            <Btn variant="ghost" className="size-7 px-0" aria-label="Save" onClick={() => act(async () => { await osApi(`/memory/${m.id}`, { method: 'PATCH', json: { text } }); setEditing(false); })}><Check /></Btn>
            <Btn variant="ghost" className="size-7 px-0" aria-label="Cancel" onClick={() => { setEditing(false); setText(m.text); }}><X /></Btn>
          </>
        ) : (
          <>
            {suggested && curator && <Btn onClick={() => act(() => osApi(`/memory/${m.id}`, { method: 'POST', json: { action: 'approve' } }))}><Check /> Adopt</Btn>}
            {curator && <Btn variant="ghost" className={cn('size-7 px-0 text-muted-foreground', REVEAL)} aria-label="Edit" onClick={() => setEditing(true)}><Pencil /></Btn>}
            {(curator || (suggested && mine)) && (
              <Btn variant="ghost" className={cn('size-7 px-0 text-muted-foreground hover:text-blocked', REVEAL)} aria-label={suggested ? 'Dismiss' : 'Remove'} onClick={() => act(() => osApi(`/memory/${m.id}`, { method: 'DELETE' }))}><Trash2 /></Btn>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** Knowledge cards from closed matters: anonymised lessons, published after a curator checks the redactions. */
function KnowledgeCards({ cards, curator }: { cards: MemoryRecord[]; curator: boolean }) {
  const waiting = cards.filter((c) => c.status === 'suggested');
  const published = cards.filter((c) => c.status === 'active');
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e: any) { toast.error(e.message); } };
  const card = (c: MemoryRecord) => (
    <li key={c.id} className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
        {[c.card?.practice, c.card?.jurisdiction, c.card?.court, c.card?.decided].filter(Boolean).join(' · ')}
        <span className="rounded-full border px-2 py-px text-[11px]">{c.status === 'active' ? 'Published' : 'Waiting for review'}</span>
      </div>
      <p className="mt-1 text-[14px] font-medium">{c.card?.title || c.text}</p>
      {c.body && <LisaMarkdown content={c.body} className="mt-2 text-[13.5px] leading-relaxed" />}
      {c.card?.limitations && <p className="mt-1.5 text-[12.5px] text-muted-foreground">May not apply: {c.card.limitations}</p>}
      {c.status === 'suggested' && !!c.card?.redactions?.length && (
        // A checklist for the reviewer, folded away: it can run to dozens of names and numbers.
        <details className="mt-2.5 rounded-lg bg-foreground/[0.03] px-3 py-2 text-[12.5px]">
          <summary className="cursor-pointer select-none font-medium">Nyaya Setu removed {c.card.redactions.length} identifying detail{c.card.redactions.length === 1 ? '' : 's'}. Check nothing identifying is left before publishing.</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">{c.card.redactions.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </details>
      )}
      <p className="mt-1.5 text-[12px] text-judgment">Verify before relying on it.</p>
      {curator && (
        <div className="mt-2 flex gap-2">
          {c.status === 'suggested' && <Btn variant="primary" onClick={() => act(() => osApi(`/memory/${c.id}`, { method: 'POST', json: { action: 'approve' } }))}><Check /> Publish to the firm</Btn>}
          <Btn onClick={() => act(() => osApi(`/memory/${c.id}`, { method: 'DELETE' }))}><Trash2 /> {c.status === 'suggested' ? 'Discard' : 'Remove'}</Btn>
        </div>
      )}
    </li>
  );
  return (
    <section aria-labelledby="mem-cards">
      <h2 id="mem-cards" className={HEADING}>Knowledge cards{waiting.length > 0 && <span className="font-mono font-normal nums">{waiting.length} waiting</span>}</h2>
      <ul className="divide-y divide-border/70 rounded-xl border bg-card">{[...waiting, ...published].map(card)}</ul>
    </section>
  );
}
