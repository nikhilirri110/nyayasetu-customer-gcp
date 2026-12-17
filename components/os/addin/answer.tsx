'use client';
// Nyaya Setu's answer in a task pane: light markdown, [P1] passage refs as chips
// that open the source in Nyaya Setu (new tab / browser window).
import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUpRight } from 'lucide-react';
import { openExternal } from './office';
import { webUrl } from './session';

export interface Citation { key: string; source: string; label: string; quote: string; start: number; end: number }

export function sourceUrl(matter: string, source: string) {
  return webUrl(`/matters/${matter}?tab=documents&doc=${source}`);
}

export function Answer({ content, citations, matter }: { content: string; citations: Citation[]; matter?: string }) {
  const md = React.useMemo(
    () => content.replace(/\[(P\d+)\]/g, (m, k) => (citations.some((c) => c.key === k) ? `[${k}](#p:${k})` : m)),
    [content, citations],
  );
  return (
    <div className="space-y-4">
      <div className="text-[13px] leading-relaxed [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_p:first-child]:mt-0 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_h1,&_h2,&_h3]:mt-3 [&_h1,&_h2,&_h3]:mb-1 [&_h1,&_h2,&_h3]:text-[13px] [&_h1,&_h2,&_h3]:font-semibold">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => {
              if (href?.startsWith('#p:')) {
                const c = citations.find((x) => x.key === href.slice(3));
                if (c && matter) {
                  return (
                    <button type="button" title={c.label} onClick={() => openExternal(sourceUrl(matter, c.source))}
                      className="mx-0.5 inline-flex h-[18px] -translate-y-px items-center rounded border border-primary/25 bg-primary/5 px-1 align-middle font-mono text-[10px] font-medium text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring/45">
                      {c.key.slice(1)}
                    </button>
                  );
                }
              }
              return <a href={href} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">{children}</a>;
            },
          }}
        >{md}</ReactMarkdown>
      </div>
      {citations.length > 0 && (
        <ol className="divide-y border-y">
          {citations.map((c) => (
            <li key={c.key}>
              <button type="button" disabled={!matter} onClick={() => matter && openExternal(sourceUrl(matter, c.source))}
                className="group flex w-full gap-2.5 py-2.5 text-left outline-none focus-visible:bg-muted/60">
                <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded border border-primary/25 bg-primary/5 font-mono text-[10px] text-primary">{c.key.slice(1)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-start gap-1 text-xs font-medium">
                    <span className="line-clamp-2">{c.label}</span>
                    <ArrowUpRight className="mt-0.5 size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                  </span>
                  <span className="mt-0.5 line-clamp-3 font-serif text-[13px] leading-snug text-muted-foreground">“{c.quote.trim()}”</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Collapsible light markdown (e.g. Nyaya Setu's redline summary). */
export function Md({ content, clamp = true }: { content: string; clamp?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const long = clamp && content.length > 420;
  return (
    <div>
      <div className={long && !open ? 'relative max-h-32 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]' : undefined}>
        <Answer content={content} citations={[]} />
      </div>
      {long && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-1 rounded text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/45">
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

/** Light markdown → plain text suitable for inserting into Word or an email. */
export function plain(md: string) {
  return md
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1$2')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
