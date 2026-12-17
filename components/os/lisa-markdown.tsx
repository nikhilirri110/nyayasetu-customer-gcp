'use client';
// Renders Nyaya Setu-written markdown (memos, matrices, chat) with evidence tokens
// [[E:<id>]] turned into numbered citation chips that open the Evidence Drawer,
// and chat passage refs [P1] turned into source chips.
import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CitationChip, useEvidence } from './evidence-drawer';
import { cn } from '@/lib/utils';
import { dedash } from '@/lib/os/format';

export interface PassageRef { key: string; source: string; start: number; end: number; label: string }

export function LisaMarkdown({ content, passages, className }: { content: string; passages?: PassageRef[]; className?: string }) {
  const { openSource } = useEvidence();
  const numbering = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const m of content.matchAll(/\[\[E:([a-z0-9]+)\]\]/g)) if (!map.has(m[1])) map.set(m[1], map.size + 1);
    return map;
  }, [content]);
  const md = React.useMemo(() => {
    let s = dedash(content).replace(/\[\[E:([a-z0-9]+)\]\]/g, (_m, id) => `[§](#ev:${id})`);
    if (passages?.length) s = s.replace(/\[(P\d+)\]/g, (m, k) => (passages.find((p) => p.key === k) ? `[${k}](#p:${k})` : m));
    s = s.replace(/\[I:([a-z0-9]+)\]/g, '');
    return s;
  }, [content, passages]);

  return (
    <div className={cn('prose-os', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children, ...rest }) => {
            if (href?.startsWith('#ev:')) {
              const id = href.slice(4);
              return <CitationChip id={id} n={numbering.get(id)} />;
            }
            if (href?.startsWith('#p:')) {
              const p = passages?.find((x) => x.key === href.slice(3));
              if (p) {
                return (
                  <button onClick={() => openSource(p.source, { start: p.start, end: p.end, label: p.label })} title={p.label}
                    className="mx-0.5 inline-flex h-[18px] -translate-y-px items-center rounded border border-primary/25 bg-primary/5 px-1 align-middle font-mono text-[10px] font-medium text-primary hover:bg-primary/10">
                    {p.key.slice(1)}
                  </button>
                );
              }
            }
            return <a href={href} {...rest} className="text-primary underline-offset-2 hover:underline">{children}</a>;
          },
          table: ({ children }) => <div className="my-4 overflow-x-auto rounded-lg border"><table className="w-full text-sm">{children}</table></div>,
          th: ({ children }) => <th className="border-b bg-muted/50 px-3 py-2 text-left text-xs font-semibold whitespace-nowrap">{children}</th>,
          td: ({ children }) => <td className="border-b px-3 py-2 align-top">{children}</td>,
        }}
      >
        {md}
      </ReactMarkdown>
    </div>
  );
}
