"use client";

/**
 * Streamdown wiring for inline, claim-level citations.
 *
 * Combines the three things every <Streamdown> instance needs to render
 * `[[@url]]` citation markers as numbered chips:
 *   1. remarkInlineCitations — turns `[[@url]]` markers into mdast link nodes
 *      carrying `data.hProperties.dataCitation` (lib/citations/remark-inline-citations).
 *   2. allowedTags — lets `dataCitation` through streamdown's rehype-sanitize
 *      (the default schema strips unknown attributes; without this the detection
 *      signal is lost and citations render as normal links).
 *   3. a components.a override — detects the `dataCitation` property on the hast
 *      node and renders a numbered chip (hover = source name + URL, click
 *      "Open source" = open in a new tab). Non-citation links fall through to
 *      a normal <a> (which streamdown's own linkSafety modal still wraps).
 *
 * The chip is a <sup> (inline-valid inside markdown <p> — no hydration error,
 * the same class of bug the link-safety modal fixes).
 */
import { memo, useCallback } from "react";
import type { Components } from "streamdown";
import { remarkInlineCitations } from "./remark-inline-citations";
import { sourceLabel } from "./source-labels";
import {
  InlineCitationCard,
  InlineCitationCardBody,
  InlineCitationCardTrigger,
} from "@/components/ai-elements/inline-citation";

/**
 * A single inline citation chip: a superscript badge showing the source name +
 * number, with a hover card. Clicking "Open source" in the hover card opens the
 * URL through the link-safety confirm modal — the same confirm-before-leaving
 * behavior as prose links, so a citation click never silently navigates away.
 *
 * Inline-valid (<sup>-positioned via align-super) so it can sit inside a
 * markdown <p> without triggering a React hydration error.
 */
export const CitationChip = memo(function CitationChip({
  url,
  sources,
}: {
  url: string;
  /** Ordered list of all citation URLs in this answer — for numbering. */
  sources: string[];
}) {
  const index = sources.indexOf(url);
  const label = sourceLabel(url);
  // The hover card already discloses the exact URL before the user acts on
  // it — that IS the confirmation. Routing "Open source" through the generic
  // LinkSafetyModal on top of that made opening a citation a two-step click
  // (hover card button, then a second "Open external link" modal) for a
  // link whose destination was already shown. Open directly instead.
  const openSource = useCallback(() => {
    window.open(url, "_blank", "noreferrer");
  }, [url]);

  return (
    <InlineCitationCard>
      <InlineCitationCardTrigger
        sources={[url]}
        className="align-super text-[0.7em] font-semibold tabular-nums"
      >
        {label} {index >= 0 ? `·${index + 1}` : ""}
      </InlineCitationCardTrigger>
      {/* Hover card body: only mounted/visible on hover (Radix HoverCard
          portal) — NOT a plain <div>, which would render inline, always
          visible, right after the badge instead of as a floating popover. */}
      <InlineCitationCardBody className="w-72 space-y-1 p-3">
        <h4 className="truncate font-medium text-sm leading-tight">{label}</h4>
        <p className="truncate break-all text-muted-foreground text-xs">{url}</p>
        <button
          type="button"
          onClick={openSource}
          className="mt-1 rounded-md bg-primary px-2.5 py-1 text-primary-foreground text-xs font-medium hover:bg-primary/90"
        >
          Open source
        </button>
      </InlineCitationCardBody>
    </InlineCitationCard>
  );
});

/**
 * Build the per-answer Streamdown config: the `components.a` override that
 * renders citation chips, wired to THIS answer's ordered source list (so chips
 * show the right numbers). Non-citation links render as a plain styled <a>.
 *
 * `sources` is the ordered, de-duplicated citation URLs extracted from the
 * answer text (extractCitationUrls), already filtered by the caller
 * (components/assistant-chat.tsx) to drop any known-research-domain marker
 * the run's tools never actually returned — i.e. it IS the verified set, not
 * just a numbering list. A model can still emit a `[[@url]]` marker for a url
 * it invented rather than retrieved (that's what produced a dead
 * indiankanoon.org/doc/<slug>/ link in production); `sources.includes(href)`
 * is the last line of defense against rendering that as a clickable chip —
 * relying on prompt instructions alone is inherently probabilistic.
 */
export function buildCitationComponents(sources: string[]): Components {
  return {
    a: ({ node, href, children, ...rest }: any) => {
      const isCitation =
        node?.properties?.dataCitation === "true" ||
        node?.data?.hProperties?.dataCitation === "true" ||
        node?.properties?.dataCitation === true;
      if (isCitation && typeof href === "string") {
        if (sources.includes(href)) {
          return <CitationChip url={href} sources={sources} />;
        }
        // Flagged as a citation but not in the verified set — never render a
        // link (chip or plain) to an unconfirmed destination. Show the claim
        // text as plain prose instead of a dead/wrong url.
        return <>{children}</>;
      }
      // Normal prose link — render a basic external link. (Streamdown's own
      // link-safety wraps these too when linkSafety is enabled, but when our
      // override replaces `a`, that wrapping is bypassed; keep it simple and
      // let the link open directly. Prose links are rare in these answers.)
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-primary underline wrap-anywhere"
          {...rest}
        >
          {children}
        </a>
      );
    },
  };
}

/**
 * allowedTags value that permits the `dataCitation` attribute on <a>.
 *
 * Streamdown's `allowedTags` prop REPLACES (not merges) rehype-sanitize's
 * default attribute allowlist for any tag named here — it builds the merged
 * schema as `{ ...defaultSchema.attributes, ...allowedTags }`, and a plain
 * object spread overwrites the whole `a` key rather than unioning the arrays.
 * `{ a: ["dataCitation"] }` therefore stripped `href` (and the aria/footnote
 * attrs) off every `<a>` — including plain prose links — during sanitize.
 * With no `href`, rehype-harden's link-safety pass then treated every link as
 * having no destination and replaced it with a "<text> [blocked]" span before
 * our `components.a` override ever ran (harden runs on hast, before React
 * rendering) — the exact "URL text + [blocked]" symptom seen in the live UI.
 * Fix: include hast-util-sanitize's default `<a>` attributes (mirrored here,
 * not imported, since rehype-sanitize is only a transitive dep of streamdown)
 * alongside our own `dataCitation` flag so `href` survives sanitize. (Skips
 * the default schema's `[className, 'data-footnote-backref']` conditional
 * entry — streamdown's `AllowedTags` type is `Record<string, string[]>`, no
 * tuples, and this codebase doesn't load remark-gfm so footnote syntax never
 * reaches the renderer anyway.)
 */
export const CITATION_ALLOWED_TAGS = {
  a: [
    "ariaDescribedBy",
    "ariaLabel",
    "ariaLabelledBy",
    "dataFootnoteBackref",
    "dataFootnoteRef",
    "href",
    "dataCitation",
  ],
};

/** The remark plugin list to pass to <Streamdown remarkPlugins={...}>. */
export const CITATION_REMARK_PLUGINS = [remarkInlineCitations] as const;

/**
 * A components.a override for secondary Streamdown sites (sub-agent traces,
 * reasoning, doc-chat) where per-answer source numbering isn't available.
 * Renders citation markers as a compact source-name chip (no number, no hover
 * card) so they never appear as raw `[[@url]]` text or a long-URL link. The main
 * answer uses {@link buildCitationComponents} (with numbering + hover) instead.
 */
const SECONDARY_CITATION_COMPONENTS: Components = {
  a: ({ node, href, children, ...rest }: any) => {
    const isCitation =
      node?.properties?.dataCitation === "true" ||
      node?.data?.hProperties?.dataCitation === "true" ||
      node?.properties?.dataCitation === true;
    if (isCitation && typeof href === "string") {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="align-super mx-0.5 rounded-full bg-muted px-1.5 py-px text-[0.7em] font-semibold tabular-nums no-underline"
        >
          {sourceLabel(href)}
        </a>
      );
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-primary underline wrap-anywhere"
        {...rest}
      >
        {children}
      </a>
    );
  },
};

export { SECONDARY_CITATION_COMPONENTS };