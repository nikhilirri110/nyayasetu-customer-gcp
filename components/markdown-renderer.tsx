'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { cn } from '@/lib/utils'
import { useMemo } from 'react'

import 'katex/dist/katex.min.css'

interface MarkdownRendererProps {
  content: string
  className?: string
  isStreaming?: boolean
}

/**
 * LLMs often put bold/italic on its own line with blank lines around it,
 * e.g. "Generally,\n\n**no, you will not get these back.**\n\nyou held..."
 * This creates separate <p> tags. Merge them back when context shows mid-sentence.
 */
function inlineBoldItalic(md: string): string {
  return md
    // "word,\n\n**bold**" → "word, **bold**"  (mid-sentence before bold)
    .replace(/([a-zA-Z,;:(])\s*\n\n+(\*{1,3}[^*\n]+\*{1,3})/g, '$1 $2')
    // "**bold**\n\n)text" → "**bold**)text"  (closing punct after bold)
    .replace(/(\*{1,3}[^*\n]+\*{1,3})\s*\n\n+([).,;:])/g, '$1$2')
    // "**bold**\n\nyou held" or "**bold**\n\n(as shown" → merge with space
    .replace(/(\*{1,3}[^*\n]+\*{1,3})\s*\n\n+([a-z(])/g, '$1 $2')
}

export function MarkdownRenderer({ content, className, isStreaming = false }: MarkdownRendererProps) {
  const processed = useMemo(() => inlineBoldItalic(content), [content])
  return (
    <div
      className={cn(
        "prose prose-sm dark:prose-invert max-w-none",
        "prose-headings:font-semibold prose-headings:tracking-tight",
        "prose-h1:text-2xl prose-h1:mt-6 prose-h1:mb-4",
        "prose-h2:text-xl prose-h2:mt-5 prose-h2:mb-3",
        "prose-h3:text-lg prose-h3:mt-4 prose-h3:mb-2",
        "prose-p:leading-relaxed prose-p:my-2",
        "prose-li:my-1",
        "[&_li_p]:my-0! [&_li_p]:leading-snug! [&_li_p+p]:mt-0.5!",
        "prose-a:text-primary prose-a:no-underline hover:prose-a:underline",
        "prose-a:font-medium",
        "prose-code:before:content-none prose-code:after:content-none",
        "prose-code:bg-muted prose-code:px-1.5 prose-code:py-0.5 prose-code:rounded",
        "prose-code:text-sm prose-code:font-mono",
        "prose-pre:bg-[#0d1117] prose-pre:border prose-pre:border-border/50",
        "prose-pre:rounded-lg prose-pre:p-0 prose-pre:my-4",
        "prose-table:border-collapse prose-table:w-full",
        "prose-th:bg-muted prose-th:font-semibold prose-th:text-left prose-th:p-3 prose-th:border prose-th:border-border",
        "prose-td:p-3 prose-td:border prose-td:border-border",
        "prose-blockquote:border-l-4 prose-blockquote:border-primary/30",
        "prose-blockquote:pl-4 prose-blockquote:italic prose-blockquote:text-muted-foreground",
        "prose-strong:font-semibold prose-strong:text-foreground",
        "prose-em:italic",
        "prose-hr:border-border prose-hr:my-6",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          code({ children }: any) {
            return (
              <span className="font-bold text-foreground bg-muted/30 px-1.5 py-0.5 rounded text-sm">
                {children}
              </span>
            )
          },
          a({ children, ...props }) {
            return (
              <a
                {...props}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:text-primary/80 font-medium underline underline-offset-2 cursor-pointer"
                onClick={(e) => e.stopPropagation()}
              >
                {children}
              </a>
            )
          },
          ul({ children, ...props }) {
            return (
              <ul className="list-disc pl-6 my-3 space-y-1" {...props}>
                {children}
              </ul>
            )
          },
          ol({ children, ...props }) {
            return (
              <ol className="list-decimal pl-6 my-3 space-y-1" {...props}>
                {children}
              </ol>
            )
          },
          table({ children, ...props }) {
            return (
              <div className="overflow-x-auto my-4">
                <table className="min-w-full divide-y divide-border" {...props}>
                  {children}
                </table>
              </div>
            )
          },
        }}
      >
        {processed}
      </ReactMarkdown>

      {isStreaming && (
        <span className="inline-block w-2 h-4 ml-1 bg-primary animate-pulse" />
      )}
    </div>
  )
}
