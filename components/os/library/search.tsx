'use client';
// One box across clauses, playbook positions, library documents and the
// documents on the lawyer's own matters (team membership + ethical walls
// enforced server-side).
import * as React from 'react';
import Link from 'next/link';
import { LinkMenu } from '@/components/os/context-menus';
import { ScrollText, BookMarked, FileText, Briefcase, ArrowUpRight, SearchX } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useEvidence } from '@/components/os/evidence-drawer';
import { EmptyState, Pill, SeverityBadge } from '@/components/os/ui';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { KIND_LABEL, POSITION_LABEL, SearchBox } from './shared';
import { useLibParams } from './params';
import { terms } from '@/lib/os/country';

type Results = {
  q: string;
  clauses: { id: string; title: string; category: string; jurisdiction: string; position: string; snippet: string }[];
  positions: { playbook: string; playbookName: string; index: number; topic: string; severity: 'high' | 'medium' | 'low'; snippet: string }[];
  documents: { id: string; title: string; kind: string; practice: string; snippet: string }[];
  matterDocuments: { source: string; matter: string; matterName: string; title: string; docType: string; snippet: string; start: number; end: number }[];
  mattersSearched: number;
};

function Mark({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark className="rounded-[3px] bg-judgment-soft px-0.5 text-foreground">{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

export function LibrarySearch() {
  const { q: urlQ, set } = useLibParams();
  const { openSource } = useEvidence();
  const [q, setQ] = React.useState(urlQ);
  const [res, setRes] = React.useState<Results | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const run = React.useCallback(async (query: string) => {
    const t = query.trim();
    if (t.length < 2) return;
    setLoading(true); setError(null);
    try { setRes(await osApi<Results>(`/library/search?q=${encodeURIComponent(t)}`)); }
    catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, []);

  React.useEffect(() => { if (urlQ) run(urlQ); }, [urlQ, run]);
  const submit = () => { if (q.trim().length >= 2) { set({ q: q.trim() }); if (q.trim() === urlQ) run(q); } };
  const total = res ? res.clauses.length + res.positions.length + res.documents.length + res.matterDocuments.length : 0;

  return (
    <div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <SearchBox value={q} onChange={setQ} placeholder={`Search clauses, playbooks, templates and your ${terms().matters}`} className="flex-1 [&_input]:h-10 [&_input]:text-[14px]" autoFocus />
        <Button type="submit" disabled={q.trim().length < 2 || loading}>Search</Button>
      </form>

      <div className="mt-8">
        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Searching">{[0, 1, 2].map((i) => <div key={i} className="h-[72px] animate-pulse rounded-xl bg-muted/50" />)}</div>
        ) : error ? (
          <p role="alert" className="rounded-xl border border-blocked/30 bg-blocked-soft px-4 py-3 text-[13px] text-blocked">{error}</p>
        ) : !res ? (
          <p className="text-[13px] text-muted-foreground">Try “change of control”, “non-solicit” or “governing law”.</p>
        ) : total === 0 ? (
          <EmptyState icon={<SearchX />} title={`Nothing for “${res.q}”`} body={`Searched the firm library and ${res.mattersSearched} ${terms().matter}${res.mattersSearched === 1 ? '' : 's'} you are on.`} />
        ) : (
          <div className="space-y-10">
            <Group icon={<ScrollText className="size-4" />} title="Clauses" count={res.clauses.length}>
              {res.clauses.map((c) => (
                <Hit key={c.id} href={`/library?tab=clauses&clause=${c.id}`} title={c.title} meta={[c.category, c.jurisdiction !== 'General' && c.jurisdiction].filter(Boolean).join(' · ')}
                  badge={<Pill tone="muted">{POSITION_LABEL[c.position] || c.position}</Pill>} snippet={<Mark text={c.snippet} q={res.q} />} />
              ))}
            </Group>
            <Group icon={<BookMarked className="size-4" />} title="Playbook positions" count={res.positions.length}>
              {res.positions.map((p) => (
                <Hit key={`${p.playbook}-${p.index}`} href={`/library?tab=playbooks&pb=${p.playbook}`} title={p.topic} meta={p.playbookName}
                  badge={<SeverityBadge severity={p.severity} />} snippet={<Mark text={p.snippet} q={res.q} />} />
              ))}
            </Group>
            <Group icon={<FileText className="size-4" />} title="Templates & precedents" count={res.documents.length}>
              {res.documents.map((d) => (
                <Hit key={d.id} href={`/library?tab=templates&doc=${d.id}`} title={d.title} meta={[KIND_LABEL[d.kind], d.practice].filter(Boolean).join(' · ')} snippet={<Mark text={d.snippet} q={res.q} />} />
              ))}
            </Group>
            <Group icon={<Briefcase className="size-4" />} title={`Your ${terms().matters}`} count={res.matterDocuments.length} note={`${res.mattersSearched} ${terms().matter}${res.mattersSearched === 1 ? '' : 's'} searched`}>
              {res.matterDocuments.map((m) => (
                <Hit key={m.source} onClick={() => openSource(m.source, { start: m.start, end: m.end, label: m.title })} title={m.title}
                  meta={<><Link href={`/matters/${m.matter}`} onClick={(e) => e.stopPropagation()} className="hover:text-foreground hover:underline">{m.matterName}</Link>{m.docType ? ` · ${m.docType}` : ''}</>}
                  snippet={<Mark text={m.snippet} q={res.q} />} />
              ))}
            </Group>
          </div>
        )}
      </div>
    </div>
  );
}

function Group({ icon, title, count, note, children }: { icon: React.ReactNode; title: string; count: number; note?: string; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <section>
      <h3 className="flex items-center gap-2 pb-2 text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
        <span className="text-foreground/60 [&_svg]:size-3.5">{icon}</span>{title}<span className="font-mono font-normal nums">{count}</span>
        {note && <span className="ml-auto text-xs font-normal normal-case tracking-normal">{note}</span>}
      </h3>
      <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">{children}</ul>
    </section>
  );
}

function Hit({ href, onClick, title, meta, badge, snippet }: { href?: string; onClick?: () => void; title: string; meta?: React.ReactNode; badge?: React.ReactNode; snippet: React.ReactNode }) {
  const body = (
    <>
      <span className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-medium leading-snug">{title}</span>
          {meta && <span className="mt-0.5 block text-[12px] text-muted-foreground">{meta}</span>}
        </span>
        {badge}
        <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </span>
      <span className="mt-1.5 line-clamp-2 text-[13px] leading-5 text-muted-foreground">{snippet}</span>
    </>
  );
  const cls = 'row-hover group block w-full px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
  return <li>{href ? <LinkMenu href={href} label={title}><Link href={href} className={cls}>{body}</Link></LinkMenu> : <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.key === 'Enter') onClick?.(); }} className={cn(cls, 'cursor-pointer')}>{body}</div>}</li>;
}

