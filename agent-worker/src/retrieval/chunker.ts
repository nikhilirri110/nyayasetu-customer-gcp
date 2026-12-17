/**
 * Clause-aware chunking for legal documents.
 *
 * Generic RAG chunkers slice on a character count with a sliding overlap. On a
 * contract that is actively harmful: it cuts "Neither party shall be liable for"
 * away from "indirect, consequential or punitive damages", and it produces
 * passages a lawyer cannot cite because nothing in them says WHERE they came
 * from. Retrieval then returns a paragraph the reader has to go hunting for.
 *
 * This chunker works on the structure lawyers actually use. It walks the
 * document maintaining a clause-path stack (ARTICLE 5 > 5.3 > (b)), and packs
 * whole clauses into chunks up to a token budget, never splitting a clause
 * unless that single clause is itself over budget. Every chunk carries:
 *
 *   - `heading`   the clause path, so a citation reads "MSA, §5.3(b), p.12"
 *   - `pageFrom` / `pageTo`  exact, because we chunk from per-page text
 *
 * The "overlap" is semantic, not textual: instead of duplicating the tail of the
 * previous chunk, each chunk is prefixed with its own clause path. That carries
 * the context the model actually needs (which article am I in?) without paying
 * for the same sentences twice.
 *
 * Definition sections get special treatment — see DEFINITION_HEADING. A defined
 * term is referenced hundreds of clauses away from where it is defined, so
 * definitions are emitted one term per chunk, which makes "what does 'Permitted
 * Encumbrance' mean in this deal" a direct hit rather than a needle in a 40-page
 * Article 1.
 */

export interface PageText {
  /**
   * 1-based page number as the reader sees it, or 0 for a format with no page
   * layout (DOCX, TXT, Markdown). 0 is not a missing value — it is the honest
   * answer, and it makes `citeChunk` fall back to a section-only citation
   * instead of inventing a "p.1" the reader cannot use to find anything.
   */
  page: number;
  text: string;
}

export interface Chunk {
  index: number;
  text: string;
  /** Clause path of the FIRST clause in the chunk, e.g. "ARTICLE 5 > 5.3 > (b)". */
  heading: string;
  /**
   * Clause path of the LAST clause, when a chunk packs several. Set only when it
   * differs from `heading`, so a citation can honestly read "§5.1-5.3(b)" rather
   * than naming one clause for a passage that contains four.
   */
  headingEnd?: string;
  pageFrom: number;
  pageTo: number;
  /** Rough token estimate; used for budgeting, not billing. */
  tokenCount: number;
}

export interface ChunkOptions {
  /** Target chunk size in tokens. */
  targetTokens?: number;
  /** Hard ceiling; a single clause longer than this is split on sentence boundaries. */
  maxTokens?: number;
  /** Chunks below this are merged forward — a stray "(c)" line is not a passage. */
  minTokens?: number;
}

const DEFAULTS: Required<ChunkOptions> = { targetTokens: 320, maxTokens: 520, minTokens: 40 };

/**
 * ~4 characters per token is the standard English approximation and is close
 * enough for budgeting. Legal prose runs slightly denser (long words, few
 * contractions), so this mildly over-estimates, which is the safe direction.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Structural line kinds we recognize, most specific first. */
type LineKind =
  | { kind: 'article'; label: string; depth: 0 }
  | { kind: 'numbered'; label: string; depth: number }
  | { kind: 'lettered'; label: string; depth: number }
  | { kind: 'roman'; label: string; depth: number }
  | { kind: 'schedule'; label: string; depth: 0 }
  | { kind: 'recital'; label: string; depth: 1 }
  | null;

// "ARTICLE 5", "ARTICLE V — INDEMNIFICATION", "SECTION 12", "PART II"
const RE_ARTICLE = /^\s*((?:ARTICLE|SECTION|PART|CHAPTER|TITLE)\s+(?:[0-9]{1,3}|[IVXLC]{1,7})\b[.:—–-]?\s*.{0,80})$/i;
// "SCHEDULE 2", "EXHIBIT A", "ANNEX 1", "APPENDIX B", "SCHEDULE 2 - PRICING"
const RE_SCHEDULE = /^\s*((?:SCHEDULE|EXHIBIT|ANNEX(?:URE)?|APPENDIX)\s+(?:[0-9]{1,3}|[A-Z]{1,3})\b[.:—–-]?\s*.{0,80})$/i;
// "5.", "5.3", "5.3.1", "12.4.2.1" at line start, followed by text
const RE_NUMBERED = /^\s*(\d{1,3}(?:\.\d{1,3}){0,4})\.?\s+(?=\S)/;
// "(a)", "(iv)", "(A)" at line start
const RE_LETTERED = /^\s*\(([a-zA-Z]{1,3})\)\s+(?=\S)/;
const RE_ROMAN = /^\s*\(([ivxlcIVXLC]{1,7})\)\s+(?=\S)/;
// "WHEREAS, ..." / "RECITALS" / "NOW, THEREFORE"
const RE_RECITAL = /^\s*(WHEREAS|RECITALS?|NOW,?\s+THEREFORE|IN\s+WITNESS\s+WHEREOF)\b/i;
// "1. DEFINITIONS", "ARTICLE I - DEFINITIONS", "Definitions and Interpretation"
const DEFINITION_HEADING = /\b(DEFINITION|DEFINED\s+TERM|INTERPRETATION)/i;
// A defined term line inside a definitions article: `"Affiliate" means ...`
const RE_DEFINED_TERM = /^\s*[“"']([^”"']{2,80})[”"']\s+(?:means|shall\s+mean|has\s+the\s+meaning|includes)\b/i;

function classify(line: string): LineKind {
  const t = line.trim();
  if (!t) return null;
  if (RE_SCHEDULE.test(t)) return { kind: 'schedule', label: t.slice(0, 90), depth: 0 };
  if (RE_ARTICLE.test(t)) return { kind: 'article', label: t.slice(0, 90), depth: 0 };
  if (RE_RECITAL.test(t)) return { kind: 'recital', label: t.slice(0, 40), depth: 1 };
  const num = t.match(RE_NUMBERED);
  if (num) {
    // "5.3.1" -> depth 3. Depth 1 (a bare "5.") sits directly under an article.
    return { kind: 'numbered', label: num[1], depth: num[1].split('.').length };
  }
  const rom = t.match(RE_ROMAN);
  // Roman numerals are a strict subset of letters, so test roman first and only
  // accept it when the token has more than one character — "(i)" alone is
  // ambiguous with the letter i and is far more often the 9th lettered item.
  if (rom && rom[1].length > 1) return { kind: 'roman', label: `(${rom[1]})`, depth: 5 };
  const let_ = t.match(RE_LETTERED);
  if (let_) return { kind: 'lettered', label: `(${let_[1]})`, depth: 4 };
  return null;
}

/** One structural unit: a clause and the text under it, with its page span. */
interface Block {
  heading: string;
  text: string;
  pageFrom: number;
  pageTo: number;
  /** True when this block sits inside a definitions article. */
  isDefinition: boolean;
}

function pathToHeading(stack: { depth: number; label: string }[]): string {
  return stack.map((s) => s.label).join(' > ');
}

/** The article/schedule a clause path sits under — the packing boundary. */
function topLevelOf(heading: string): string {
  return heading.split(' > ')[0] ?? '';
}

/**
 * Split page text into structural blocks. Runs once over the whole document so
 * a clause that straddles a page break stays one block with a two-page span.
 */
function toBlocks(pages: PageText[]): Block[] {
  const blocks: Block[] = [];
  const stack: { depth: number; label: string }[] = [];
  let inDefinitions = false;

  let current: Block | null = null;
  const flush = () => {
    if (current && current.text.trim()) blocks.push(current);
    current = null;
  };

  for (const { page, text } of pages) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.replace(/\s+$/, '');
      const kind = classify(line);

      if (kind) {
        flush();
        // Pop every stack entry at or below this depth, then push.
        while (stack.length && stack[stack.length - 1].depth >= kind.depth) stack.pop();
        stack.push({ depth: kind.depth, label: kind.label });

        if (kind.depth === 0) {
          // A new article resets whether we are in the definitions section.
          inDefinitions = DEFINITION_HEADING.test(kind.label);
          // An article BANNER ("ARTICLE 5 — LIMITATION OF LIABILITY") carries no
          // operative text; it is an address, and it is already prepended to
          // every chunk beneath it. Emitting it as a block of its own would make
          // it the head of the following chunk, so a passage about §5.3(b) would
          // cite "ARTICLE 5" — true but useless. Push it on the stack and move on.
          continue;
        }
        if (!inDefinitions && kind.kind === 'numbered' && DEFINITION_HEADING.test(line)) {
          inDefinitions = true;
        }

        current = {
          heading: pathToHeading(stack),
          text: line.trim(),
          pageFrom: page,
          pageTo: page,
          isDefinition: inDefinitions,
        };
        continue;
      }

      if (!line.trim()) {
        // Blank line inside a clause is a paragraph break, not a boundary.
        if (current) current.text += '\n';
        continue;
      }

      // Inside a definitions article, a defined term starts a new block even
      // though it carries no clause number. Nothing structural marks it — the
      // line just begins with a quoted term — so without this every definition
      // in Article 1 accretes into one block and "what does 'Permitted
      // Encumbrance' mean" retrieves the whole article instead of the term.
      if (inDefinitions && RE_DEFINED_TERM.test(line)) {
        flush();
        const term = line.trim().match(RE_DEFINED_TERM)?.[1] ?? '';
        current = {
          // The term itself becomes the last path segment, so the citation
          // reads "MSA, ARTICLE 1 > "Affiliate"" rather than just the article.
          heading: [pathToHeading(stack), term ? `"${term}"` : ''].filter(Boolean).join(' > '),
          text: line.trim(),
          pageFrom: page,
          pageTo: page,
          isDefinition: true,
        };
        continue;
      }

      if (!current) {
        current = {
          heading: pathToHeading(stack) || 'Preamble',
          text: line.trim(),
          pageFrom: page,
          pageTo: page,
          isDefinition: inDefinitions,
        };
      } else {
        current.text += '\n' + line.trim();
        current.pageTo = page;
      }
    }
  }
  flush();
  return blocks;
}

/** Split an over-long block on sentence boundaries, keeping each piece under budget. */
function splitOversized(block: Block, maxTokens: number): Block[] {
  const sentences = block.text.split(/(?<=[.;:])\s+(?=[A-Z(“"])/);
  const out: Block[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf && estimateTokens(buf + ' ' + s) > maxTokens) {
      out.push({ ...block, text: buf });
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf) out.push({ ...block, text: buf });
  // A single sentence over budget (a 900-word indemnity with no full stop is a
  // real thing) still has to come out as one block — truncating it would drop
  // the operative words. Downstream storage caps the column, not us.
  return out.length ? out : [block];
}

/**
 * Chunk a document into retrievable passages.
 *
 * @param pages per-page text, in order. Pass a single entry for formats with no
 *              pagination (DOCX, TXT) — the page anchors then read "p.1", which
 *              is honest rather than invented.
 */
export function chunkDocument(pages: PageText[], options: ChunkOptions = {}): Chunk[] {
  const { targetTokens, maxTokens, minTokens } = { ...DEFAULTS, ...options };
  const blocks = toBlocks(pages.filter((p) => p.text && p.text.trim()));
  if (!blocks.length) return [];

  const chunks: Chunk[] = [];
  const emit = (
    heading: string,
    headingEnd: string,
    text: string,
    pageFrom: number,
    pageTo: number,
  ) => {
    const body = text.trim();
    if (!body) return;
    const span = headingEnd && headingEnd !== heading ? headingEnd : undefined;
    // The heading is prepended to the stored text as well as kept as a field:
    // the embedding should know it is looking at §5.3, and a passage handed to
    // the model should carry its own address.
    const withPath = heading && heading !== 'Preamble' ? `[${heading}]\n${body}` : body;
    chunks.push({
      index: chunks.length,
      text: withPath,
      heading,
      ...(span ? { headingEnd: span } : {}),
      pageFrom,
      pageTo,
      tokenCount: estimateTokens(withPath),
    });
  };

  let buf:
    | { heading: string; headingEnd: string; text: string; pageFrom: number; pageTo: number }
    | null = null;
  const flushBuf = () => {
    if (buf) emit(buf.heading, buf.headingEnd, buf.text, buf.pageFrom, buf.pageTo);
    buf = null;
  };

  for (const block of blocks) {
    // A defined term is its own retrieval unit — see the module comment.
    if (block.isDefinition && RE_DEFINED_TERM.test(block.text)) {
      flushBuf();
      for (const piece of estimateTokens(block.text) > maxTokens ? splitOversized(block, maxTokens) : [block]) {
        emit(piece.heading, piece.heading, piece.text, piece.pageFrom, piece.pageTo);
      }
      continue;
    }

    const pieces = estimateTokens(block.text) > maxTokens ? splitOversized(block, maxTokens) : [block];
    for (const piece of pieces) {
      const pieceTokens = estimateTokens(piece.text);

      // Packing is only allowed WITHIN one top-level article. A chunk headed
      // "ARTICLE 2" that also contains ARTICLE 5's text cannot be cited — the
      // address would be wrong for half of it — and an uncitable passage is
      // exactly what this chunker exists to avoid. So a new article always
      // starts a new chunk, however short the previous one was.
      const sameArticle: boolean = buf ? topLevelOf(buf.heading) === topLevelOf(piece.heading) : false;

      const start = {
        heading: piece.heading,
        headingEnd: piece.heading,
        text: piece.text,
        pageFrom: piece.pageFrom,
        pageTo: piece.pageTo,
      };

      if (!buf) {
        buf = start;
      } else if (sameArticle && estimateTokens(buf.text) + pieceTokens <= targetTokens) {
        // Keep packing. The chunk's heading stays the FIRST clause's path and
        // headingEnd tracks the last, so the citation names the real span.
        buf.text += '\n\n' + piece.text;
        buf.headingEnd = piece.heading;
        buf.pageTo = piece.pageTo;
      } else {
        flushBuf();
        buf = start;
      }

      if (buf && estimateTokens(buf.text) >= targetTokens) flushBuf();
    }
  }
  flushBuf();

  // Merge runt chunks forward so a stray "(c)" line never becomes a standalone
  // passage that scores well on nothing and clutters every result set.
  const merged: Chunk[] = [];
  for (const chunk of chunks) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      chunk.tokenCount < minTokens &&
      prev.tokenCount + chunk.tokenCount <= maxTokens &&
      // Same rule as packing: a runt may not be swept into the previous
      // ARTICLE, or the merged chunk's citation stops matching its contents.
      topLevelOf(prev.heading) === topLevelOf(chunk.heading)
    ) {
      prev.text += '\n\n' + chunk.text;
      prev.headingEnd = chunk.headingEnd ?? chunk.heading;
      prev.pageTo = Math.max(prev.pageTo, chunk.pageTo);
      prev.tokenCount = estimateTokens(prev.text);
    } else {
      merged.push({ ...chunk, index: merged.length });
    }
  }
  return merged;
}

/**
 * A human-readable citation for a chunk: "Master Services Agreement, §5.3(b), p.12".
 * This is what gets rendered next to a retrieved passage, and what makes deep
 * retrieval verifiable instead of merely confident.
 */
export function citeChunk(
  documentName: string,
  chunk: Pick<Chunk, 'heading' | 'pageFrom' | 'pageTo'> & { headingEnd?: string },
): string {
  const parts = [documentName];
  const label = (heading: string): string | null => {
    if (!heading || heading === 'Preamble') return null;
    // Turn "ARTICLE 5 — INDEMNIFICATION > 5.3 > (b)" into a compact "5.3(b)".
    const segments = heading.split(' > ');
    const numeric = segments.filter((s) => /^\d/.test(s) || /^\([a-z0-9ivx]+\)$/i.test(s));
    if (numeric.length) return `${numeric[0]}${numeric.slice(1).join('')}`;
    return segments[segments.length - 1];
  };

  const from = label(chunk.heading);
  const to = chunk.headingEnd ? label(chunk.headingEnd) : null;
  if (from) {
    // A packed chunk cites the RANGE it actually covers. Naming only its first
    // clause would send a reader to §5.1 for wording that lives in §5.3(b).
    const numeric = /^\d|^\(/.test(from);
    const span = to && to !== from ? `${from}-${to}` : from;
    parts.push(numeric ? `§${span}` : span);
  }
  // Page 0 means the source format has no pages — cite the section alone rather
  // than a page number the reader could never turn to.
  if (chunk.pageFrom > 0) {
    parts.push(chunk.pageFrom === chunk.pageTo ? `p.${chunk.pageFrom}` : `pp.${chunk.pageFrom}-${chunk.pageTo}`);
  }
  return parts.join(', ');
}
