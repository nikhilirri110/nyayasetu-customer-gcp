'use client';
// New matter from an email lead (/matters/new?lead=ID): the lead's email goes
// to Nyaya Setu's intake panel as a source, so it fills the form the usual way and
// the lawyer still opens the matter. Once it is open the lead is marked
// converted. Also: similar past lessons, the firm's published knowledge cards
// that look relevant, each with its limits and a "verify before relying" note.
import * as React from 'react';
import { BookOpen } from 'lucide-react';
import { osApi, pb } from '@/lib/os/pb';
import { useLiveList } from '@/lib/os/hooks';
import type { InboxItemRecord, LeadRecord, MemoryRecord } from '@/lib/os/types';
import type { Draft } from './draft';
import { terms } from '@/lib/os/country';

export function useLeadPrefill(onFile: (f: File) => void) {
  const [lead, setLead] = React.useState<LeadRecord | null>(null);
  const done = React.useRef(false);
  React.useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('lead');
    if (!id || done.current) return;
    done.current = true;
    (async () => {
      const l = await pb().collection('leads').getOne<LeadRecord>(id).catch(() => null);
      if (!l) return;
      setLead(l);
      // The email itself is readable only by the mailbox owner; a partner opening someone's lead gets the summary.
      const it = l.inbox_item ? await pb().collection('inbox_items').getOne<InboxItemRecord>(l.inbox_item).catch(() => null) : null;
      const lines = [
        `Email from ${l.name ? `${l.name} <${l.email}>` : l.email}`,
        it?.received_at ? `Received: ${new Date(String(it.received_at).replace(' ', 'T')).toLocaleString()}` : '',
        `Subject: ${it?.subject || l.summary}`,
        '',
        it?.snippet || l.summary,
        it?.read?.summary?.length ? `\nLisa's summary:\n${it.read.summary.map((s) => `- ${s}`).join('\n')}` : '',
        l.note ? `\nLawyer's note: ${l.note}` : '',
      ].filter((x) => x !== '').join('\n');
      onFile(new File([lines], `Email from ${(l.name || l.email).replace(/[^\w .@-]+/g, ' ').slice(0, 60)}.txt`, { type: 'text/plain' }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** After the matter is open: the lead is converted (best effort). */
  const converted = React.useCallback(async (matter: string) => {
    if (lead) await osApi(`/leads/${lead.id}`, { method: 'POST', json: { action: 'converted', matter } }).catch(() => {});
  }, [lead]);
  return { lead, converted };
}

/** Markdown to plain text for a short preview. */
const plain = (md: string) => md.replace(/\*\*|__|`/g, '').replace(/^\s*[-*]\s+/gm, '').replace(/^#+\s*/gm, '').replace(/\s+/g, ' ').trim();
const words = (s: string) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));

export function SimilarLessons({ d }: { d: Draft }) {
  const cards = useLiveList<MemoryRecord>('memories', { filter: 'kind = "knowledge_card" && status = "active"', sort: '-created', limit: 200 }).items;
  const picked = React.useMemo(() => {
    const want = words(`${d.name} ${d.matterType} ${d.practice}`);
    const juris = d.jurisdictions.map((j) => j.toLowerCase());
    return cards.map((c) => {
      let score = 0;
      if (c.card?.practice && d.practice && c.card.practice.toLowerCase() === d.practice.toLowerCase()) score += 2;
      if (c.card?.jurisdiction && juris.some((j) => c.card!.jurisdiction!.toLowerCase().includes(j) || j.includes(c.card!.jurisdiction!.toLowerCase()))) score += 1.5;
      for (const w of words(`${c.card?.title || c.text} ${c.body || ''}`)) if (want.has(w)) score += 0.5;
      return { c, score };
    }).filter((x) => x.score >= 1.5).sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.c);
  }, [cards, d.name, d.matterType, d.practice, d.jurisdictions]);
  if (!picked.length) return null;
  return (
    <aside className="mt-10 rounded-xl border bg-card p-5">
      <h2 className="flex items-center gap-2 text-[13px] font-semibold"><BookOpen className="size-4 text-lisa-accent" />Similar past lessons</h2>
      <ul className="mt-3 space-y-3">
        {picked.map((c) => (
          <li key={c.id} className="text-[13px]">
            <p className="font-medium">{c.card?.title || c.text}</p>
            <p className="text-[12px] text-muted-foreground">{[c.card?.practice, c.card?.jurisdiction, c.card?.decided].filter(Boolean).join(' · ')}</p>
            {c.body && <p className="mt-1 line-clamp-4 leading-relaxed text-muted-foreground">{plain(c.body)}</p>}
            {c.card?.limitations && <p className="mt-1 text-[12px] text-muted-foreground">May not apply: {c.card.limitations}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[12px] text-judgment">From the firm's closed {terms().matters}. Verify before relying on them.</p>
    </aside>
  );
}
