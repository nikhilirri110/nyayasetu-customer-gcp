/**
 * Remark plugin + helpers for inline, claim-level citations.
 *
 * The agent emits a citation marker immediately after a claim that rests on a
 * retrieved source:
 *
 *   A rear-end collision with a vehicle stopped at a red light establishes a
 *   prima facie case of negligence.[[@https://www.courtlistener.com/opinion/9886599/…/]]
 *
 * This plugin walks the parsed markdown (mdast) and rewrites each `[[@<url>]]`
 * token into a standard mdast `link` node carrying `data.hProperties.dataCitation`
 * so it can be detected downstream after remark→rehype→sanitize and rendered as
 * a numbered citation chip instead of a normal prose link.
 *
 * Why a `link` node (not a custom tag): streamdown sanitizes with
 * `rehype-sanitize` (default schema), which strips unknown tags/attributes. A
 * `link`→`<a>` is already allowed; we only need `allowedTags={{ a:
 * ['dataCitation'] }}` on the `<Streamdown>` instance to let our one detection
 * attribute through. See components/assistant-chat.tsx for the `components.a`
 * override that turns these into chips.
 *
 * Detection attribute: `dataCitation`. The hast element also keeps `href` (the
 * source URL) so the chip can open it.
 */
import type { Plugin } from 'unified';

/** Marker grammar: `[[@<absolute-url>]]`. Captures the URL (no spaces, no `]]`). */
const CITATION_MARKER = /\[\[@(https?:\/\/[^\s\]]+)\]\]/g;

// Bare-source URL: a citation written as a plain URL (not a [[@ ]] marker), on
// its own line or at the end of a line. Many models cite this way — e.g.
//   "...held that a sudden stop can rebut the presumption.\nhttps://www.courtlistener.com/opinion/2214438/…/"
// We match only known legal-research domains so a random link in prose doesn't
// become a citation chip. Anchored at line start (optional leading whitespace)
// OR preceded by a space, so "word.https://…" mid-prose doesn't falsely match.
const CITABLE_DOMAIN = 'indiacode\\.nic\\.in|indiankanoon\\.org|courtlistener\\.com';
const BARE_SOURCE_URL = new RegExp(
  // group 1 = the URL
  `(https?://(?:[\\w-]+\\.)?(?:${CITABLE_DOMAIN})/[^\\s)"'>\\]]+)`,
  'g',
);

/** mdast link node we emit for each marker (kept loose-typed for the plugin). */
interface CitationLinkNode {
  type: 'link';
  url: string;
  title: null;
  data?: { hProperties?: Record<string, string> };
  children: Array<{ type: 'text'; value: string }>;
}

/** Is this mdast node a link we produced (a citation), by its data flag? */
export function isCitationLink(node: unknown): boolean {
  return Boolean(
    node &&
      typeof node === 'object' &&
      (node as any).type === 'link' &&
      (node as any)?.data?.hProperties?.dataCitation === 'true',
  );
}

/** Build a citation link node for a source URL (used for both forms). */
function citationLink(url: string): CitationLinkNode {
  return {
    type: 'link',
    url,
    title: null,
    data: { hProperties: { dataCitation: 'true' } },
    // Display text is assigned by the renderer (a numbered chip); carry the
    // url so a non-overriding renderer still shows something meaningful.
    children: [{ type: 'text', value: url }],
  };
}

/**
 * Rewrite citation tokens inside a text node into citation link nodes. Handles
 * BOTH forms the models emit:
 *   1. the marker form:   "[[@https://www.courtlistener.com/…]]"  (explicit)
 *   2. the bare-url form: "https://www.courtlistener.com/…"  (plain prose URL)
 *      — only for known legal-research domains, so ordinary prose links don't
 *        turn into chips.
 * Returns the replacement children (text/link/text…), or `null` if the node has
 * neither form (caller leaves it untouched).
 */
function splitCitations(textValue: string): Array<any> | null {
  if (!textValue.includes('http')) return null;
  // Combine both patterns into one scan over the text so their ranges can't
  // overlap. Markers are matched first (they contain a URL but are wrapped).
  const out: any[] = [];
  const combined = new RegExp(
    `\\[\\[@(https?://[^\\s\\]]+)\\]\\]|(${BARE_SOURCE_URL.source})`,
    'g',
  );
  let last = 0;
  let m: RegExpExecArray | null;
  let matched = false;
  while ((m = combined.exec(textValue)) !== null) {
    matched = true;
    const before = textValue.slice(last, m.index);
    if (before) out.push({ type: 'text', value: before });
    const url = m[1] || m[2];
    out.push(citationLink(url));
    last = m.index + m[0].length;
  }
  if (!matched) return null;
  const tail = textValue.slice(last);
  if (tail) out.push({ type: 'text', value: tail });
  return out;
}

/**
 * Does a URL point at a known legal-research source? (Used to flag pre-existing
 * link nodes — e.g. markdown autolinks `<https://…>` — as citations, since the
 * text-walker only sees bare `text` nodes, not already-parsed links.)
 *
 * Also exported for the render-time verification check (see
 * lib/citations/streamdown-citations.tsx): these are exactly the domains a
 * worker tool actually fetches/verifies against (CourtListener, Indian
 * Kanoon, India Code), so a marker on one of these domains can be checked
 * against the run's real tool-returned urls — a marker for any other domain
 * (e.g. a WebFetch'd page) isn't tracked that way and is trusted as-is.
 */
const SOURCE_URL_TEST = new RegExp(
  `^https?://(?:[\\w-]+\\.)?(?:${CITABLE_DOMAIN})/`,
);
export function isSourceUrl(url: string): boolean {
  return SOURCE_URL_TEST.test(url);
}

/**
 * Recursively walk an mdast tree, splitting `text` nodes that contain citation
 * tokens into [text, citation-link, text, …] sequences in their parent's
 * `children`, AND flag any pre-existing `link`/`autolink` nodes whose URL is a
 * known source (markdown already parses `<https://…>` and `[x](https://…)`
 * into link nodes the text-walker never sees). Self-contained (no
 * unist-util-visit dependency).
 */
function walk(node: any): void {
  if (!node || typeof node !== 'object') return;
  const children = node.children;
  if (Array.isArray(children)) {
    const next: any[] = [];
    // Don't split bare URLs out of a text node that sits INSIDE a link — the
    // link already wraps the URL, and splitting would create a duplicate
    // citation (the autolink case <https://…>, or [text](https://…)).
    const parentIsLink = node.type === 'link';
    for (const child of children) {
      if (
        !parentIsLink &&
        child &&
        child.type === 'text' &&
        typeof child.value === 'string'
      ) {
        const replaced = splitCitations(child.value);
        if (replaced) {
          next.push(...replaced);
          continue;
        }
      }
      // A markdown link/autolink already wrapping a source URL → flag it so the
      // a-override renders it as a chip instead of a normal prose link.
      if (child && child.type === 'link' && typeof child.url === 'string' && isSourceUrl(child.url)) {
        child.data = child.data ?? {};
        child.data.hProperties = { ...(child.data.hProperties ?? {}), dataCitation: 'true' };
      }
      walk(child);
      next.push(child);
    }
    // GFM autolinks the URL INSIDE a [[@url]] marker before this plugin runs,
    // splitting the marker into text("[[@"), link(url), text("]]"). The brackets
    // would then render as literal text. Rejoin: if a text node ends with "[[@"
    // (possibly after prose) and is followed by a flagged citation link whose
    // trailing sibling is a text node STARTING with "]]", strip the brackets so
    // only the chip remains. Also handles bare "[[@" left when the URL link was
    // the model's only output.
    stripMarkerBrackets(next);
    node.children = next;
  }
}

/**
 * Remove the `[[@` and `]]` bracket fragments that GFM autolinking leaves around
 * a citation link (GFM autolinks the bare URL inside `[[@https://…]]`, splitting
 * it into text("[[@"), link(url), text("]]")). Mutates `children` in place:
 * trims "[[@" off the end of a text node immediately preceding a citation link,
 * and trims "]]" off the start of the text node immediately following it.
 */
function stripMarkerBrackets(children: any[]): void {
  for (let i = 0; i < children.length; i++) {
    const link = children[i];
    if (!link || link.type !== 'link' || !isCitationLink(link)) continue;
    const prev = children[i - 1];
    const after = children[i + 1];
    // Trim trailing "[[@" (and any whitespace before it) off the preceding text.
    if (prev && prev.type === 'text' && typeof prev.value === 'string' && prev.value.endsWith('[[@')) {
      prev.value = prev.value.slice(0, -3).replace(/\s+$/, '');
      if (prev.value === '') {
        children.splice(i - 1, 1);
        i--;
      }
    }
    // Trim leading "]]" off the following text.
    if (after && after.type === 'text' && typeof after.value === 'string' && after.value.startsWith(']]')) {
      after.value = after.value.slice(2);
      if (after.value === '') {
        children.splice(i + 1, 1);
      }
    }
  }
}

/** Remark plugin: transform `[[@url]]` markers into citation link nodes. */
export const remarkInlineCitations: Plugin = () => (tree: any) => {
  walk(tree);
};

/**
 * Extract the ordered, de-duplicated list of citation URLs from raw answer
 * text — i.e. the sources the agent actually cited inline. Handles BOTH forms
 * the models emit: the `[[@url]]` marker AND bare source-domain URLs written in
 * prose. Used to build the bottom "Used N sources" summary so it matches what
 * was cited at the claim level. Order = first appearance.
 */
export function extractCitationUrls(text: string): string[] {
  if (!text || !text.includes('http')) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  // One scan: marker form (group 1) OR bare source-domain URL (group 2).
  const combined = new RegExp(
    `\\[\\[@(https?://[^\\s\\]]+)\\]\\]|(${BARE_SOURCE_URL.source})`,
    'g',
  );
  let m: RegExpExecArray | null;
  while ((m = combined.exec(text)) !== null) {
    const url = m[1] || m[2];
    if (url && !seen.has(url)) {
      seen.add(url);
      out.push(url);
    }
  }
  return out;
}

/** Strip `[[@url]]` markers AND bare source URLs from text (for copy contexts). */
export function stripCitationMarkers(text: string): string {
  if (!text || !text.includes('http')) return text;
  // Strip markers first, then bare source URLs.
  const stripped = text.replace(CITATION_MARKER, '');
  return stripped.replace(BARE_SOURCE_URL, '');
}