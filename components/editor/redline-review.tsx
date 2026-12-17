"use client"

import { createElement } from "react"
import { Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { RedlineBlock } from "@/lib/redline"
import { cn } from "@/lib/utils"

/** Block tags whose word-diff can be inlined directly inside the tag itself
 * without flattening its semantics (a heading stays a heading, a quote stays
 * a quote). Anything else (lists, tables, code blocks, …) is structured
 * enough that splicing `<ins>`/`<del>` runs into its markup would break it —
 * those render as a stacked old/new pair instead (see `RedlineBlockRow`). */
const INLINE_DIFFABLE_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"])

/** Extracts the top-level tag name (and its `class` attribute, if any) from
 * a single-block HTML string like `computeRedline` produces, e.g.
 * `<h2 class="foo">Title</h2>` -> `{ tag: "h2", className: "foo" }`. */
function parseTopLevelTag(html: string): { tag: string; className?: string } | null {
  const match = /^<([a-z0-9]+)([^>]*)>/i.exec(html.trim())
  if (!match) return null
  const classMatch = /\bclass="([^"]*)"/.exec(match[2] ?? "")
  return { tag: match[1].toLowerCase(), className: classMatch?.[1] }
}

export interface RedlineReviewProps {
  blocks: RedlineBlock[]
  /** Indices into `blocks` the reviewer has rejected (reverted to old content). */
  rejected: Set<number>
  onSetRejected: (index: number, rejected: boolean) => void
  onAccept: () => void
  onRejectAll: () => void
  /** Tightens paddings to match EditorPane's compact content sheet. */
  compact?: boolean
}

/** Small hover-revealed ✓/✕ pair shown on every non-`same` block. ✓ accepts
 * (clears the rejection), ✕ rejects (reverts to old content) — both set
 * explicit state rather than toggling, so "re-clicking" either one from
 * either state always lands where its icon says it will. */
function BlockControls({
  rejected,
  onAccept,
  onReject,
}: {
  rejected: boolean
  onAccept: () => void
  onReject: () => void
}) {
  return (
    <div
      className={cn(
        "absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-md border bg-background/95 p-0.5 shadow-sm transition-opacity",
        rejected ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn("size-6", !rejected && "bg-green-500/15 text-green-700 dark:text-green-400")}
        aria-label="Accept this change"
        title="Accept this change"
        onClick={onAccept}
      >
        <Check className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn("size-6", rejected && "bg-red-500/15 text-red-700 dark:text-red-400")}
        aria-label="Reject this change"
        title="Reject this change"
        onClick={onReject}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
}

function KeptOriginalBadge() {
  return (
    <span className="mb-1.5 inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
      Kept original
    </span>
  )
}

/** A single redline block. `index` is this block's position in the full
 * `blocks` array — the same index space `rejected` and `applyRedlineDecisions`
 * use, so it's threaded straight through to the accept/reject callbacks. */
function RedlineBlockRow({
  block,
  index,
  rejected,
  onSetRejected,
}: {
  block: RedlineBlock
  index: number
  rejected: boolean
  onSetRejected: (index: number, rejected: boolean) => void
}) {
  if (block.type === "same") {
    return (
      <div
        className="opacity-80"
        // Block HTML here is the sanitized "same" block from computeRedline —
        // see EditorPane's round-trip comment above its computeRedline call.
        dangerouslySetInnerHTML={{ __html: block.oldHtml ?? block.newHtml ?? "" }}
      />
    )
  }

  const controls = (
    <BlockControls
      rejected={rejected}
      onAccept={() => onSetRejected(index, false)}
      onReject={() => onSetRejected(index, true)}
    />
  )

  if (block.type === "changed") {
    const parsedTag = parseTopLevelTag(block.newHtml ?? "")
    // A block can be 'changed' without a `wordDiff` — e.g. a formatting-only
    // edit (computeRedline's `classifyPair`) where the text is identical and
    // there's nothing meaningful to word-diff. Splicing an empty wordDiff
    // into the tag would render it with no content, so those fall back to
    // the stacked old/new renderer below just like structured tags do.
    const isInlineDiffable = !!parsedTag && INLINE_DIFFABLE_TAGS.has(parsedTag.tag) && !!block.wordDiff

    return (
      <div className="group relative rounded-md p-2 pr-10">
        {controls}
        {rejected ? (
          <div>
            <KeptOriginalBadge />
            <div dangerouslySetInnerHTML={{ __html: block.oldHtml ?? "" }} />
          </div>
        ) : isInlineDiffable ? (
          createElement(
            parsedTag!.tag,
            { className: parsedTag!.className },
            (block.wordDiff ?? []).map((part, partIndex) => {
              if (part.kind === "same") return <span key={partIndex}>{part.text}</span>
              if (part.kind === "ins") {
                return (
                  <ins
                    key={partIndex}
                    className="bg-green-500/10 text-green-700 no-underline dark:text-green-400"
                  >
                    {part.text}
                  </ins>
                )
              }
              return (
                <del key={partIndex} className="bg-red-500/10 text-red-700 line-through dark:text-red-400">
                  {part.text}
                </del>
              )
            })
          )
        ) : (
          // Structured content (lists, tables, code blocks, …) — splicing
          // word-diff runs into the markup would break its structure, so show
          // the old and new blocks stacked instead of an inline word diff.
          <div className="space-y-1.5">
            <span className="inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              Replaced
            </span>
            <div
              className="rounded-md border-l-2 border-red-500/50 bg-red-500/10 px-2 py-1 text-red-700 line-through dark:text-red-400"
              dangerouslySetInnerHTML={{ __html: block.oldHtml ?? "" }}
            />
            <div
              className="rounded-md border-l-2 border-green-500/50 bg-green-500/10 px-2 py-1 text-green-700 dark:text-green-400"
              dangerouslySetInnerHTML={{ __html: block.newHtml ?? "" }}
            />
          </div>
        )}
      </div>
    )
  }

  if (block.type === "added") {
    return (
      <div className="group relative rounded-md p-2 pr-10">
        {controls}
        {rejected ? (
          <div>
            <KeptOriginalBadge />
            {/* No prior content exists for an added block — rejecting it means
             * the original document (without this insertion) is kept, so the
             * proposed addition is shown muted + struck through rather than
             * disappearing (it must stay visible/clickable to re-accept). */}
            <div
              className="text-muted-foreground line-through"
              dangerouslySetInnerHTML={{ __html: block.newHtml ?? "" }}
            />
          </div>
        ) : (
          <div
            className="rounded-md border-l-2 border-green-500/50 bg-green-500/10 px-2 py-1"
            dangerouslySetInnerHTML={{ __html: block.newHtml ?? "" }}
          />
        )}
      </div>
    )
  }

  // block.type === "removed"
  return (
    <div className="group relative rounded-md p-2 pr-10">
      {controls}
      {rejected ? (
        <div>
          <KeptOriginalBadge />
          <div dangerouslySetInnerHTML={{ __html: block.oldHtml ?? "" }} />
        </div>
      ) : (
        <div
          className="rounded-md border-l-2 border-red-500/50 bg-red-500/10 px-2 py-1 line-through"
          dangerouslySetInnerHTML={{ __html: block.oldHtml ?? "" }}
        />
      )}
    </div>
  )
}

/**
 * Renders a `computeRedline` result for per-block accept/reject review,
 * with a sticky footer to finish the review. EditorPane owns the `rejected`
 * set (it needs it to build the final HTML on accept); this component is
 * otherwise presentational.
 */
export function RedlineReview({
  blocks,
  rejected,
  onSetRejected,
  onAccept,
  onRejectAll,
  compact = false,
}: RedlineReviewProps) {
  const remaining = blocks.filter((b, i) => b.type !== "same" && !rejected.has(i)).length

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={compact ? "px-3 py-4" : "mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10"}>
          <div
            className={cn(
              "prose prose-sm max-w-none space-y-1 rounded-lg border bg-card shadow-sm",
              compact ? "px-4 py-5" : "px-6 py-10 sm:px-12"
            )}
          >
            {blocks.map((block, index) => (
              <RedlineBlockRow
                key={index}
                block={block}
                index={index}
                rejected={rejected.has(index)}
                onSetRejected={onSetRejected}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="sticky bottom-0 flex shrink-0 items-center justify-end gap-2 border-t bg-background px-3 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={onRejectAll}>
          Reject all
        </Button>
        <Button type="button" size="sm" onClick={onAccept}>
          {remaining} {remaining === 1 ? "change" : "changes"} · Accept remaining
        </Button>
      </div>
    </div>
  )
}
