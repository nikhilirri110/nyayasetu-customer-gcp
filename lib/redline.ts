import { diffWords } from 'diff';

/**
 * Block-level redlining for the "Ask LISA to edit" flow.
 *
 * PURE module — no React, no Node-only APIs. The only DOM API used is
 * `DOMParser`, which is available natively in the browser (where this runs
 * at request time) and is provided by the `jsdom` test environment via the
 * `// @vitest-environment jsdom` pragma in __tests__/redline.test.ts.
 *
 * Diff strategy: word-level diffing directly on HTML is lossy (markers land
 * inside tags), so we diff at the block level instead:
 *   1. Split old/new HTML into top-level element blocks (parseBlocks).
 *   2. Pair blocks using an LCS over normalized block text — matched pairs
 *      are unchanged ("same"); blocks between LCS anchors are paired by
 *      position ("changed") with any surplus marked "added"/"removed".
 *   3. Word-diff the text content of each changed pair (diffWords).
 */

export type WordDiffPart = {
  kind: 'same' | 'ins' | 'del';
  text: string;
};

export type RedlineBlock = {
  type: 'same' | 'changed' | 'added' | 'removed';
  oldHtml?: string;
  newHtml?: string;
  wordDiff?: WordDiffPart[];
};

function getDOMParser(): typeof DOMParser {
  const ctor = (globalThis as any).DOMParser;
  if (!ctor) {
    throw new Error('redline: DOMParser is not available in this environment');
  }
  return ctor;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Split an HTML string into a list of top-level block strings (outerHTML of
 * each top-level element). Bare text nodes at the top level (no wrapping
 * element) are wrapped in a `<p>` so every block is representable as a
 * standalone element.
 */
export function parseBlocks(html: string): string[] {
  if (!html || !html.trim()) return [];

  const DOMParserCtor = getDOMParser();
  const doc = new DOMParserCtor().parseFromString(html, 'text/html');
  const blocks: string[] = [];

  for (const node of Array.from(doc.body.childNodes)) {
    if (node.nodeType === 1 /* ELEMENT_NODE */) {
      blocks.push((node as Element).outerHTML);
    } else if (node.nodeType === 3 /* TEXT_NODE */) {
      const text = node.textContent?.trim();
      if (text) {
        blocks.push(`<p>${escapeHtml(text)}</p>`);
      }
    }
    // Comments and other node types are ignored.
  }

  return blocks;
}

function blockText(blockHtml: string): string {
  const DOMParserCtor = getDOMParser();
  const doc = new DOMParserCtor().parseFromString(blockHtml, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/** Collapses whitespace runs so two HTML strings that only differ in
 * incidental whitespace (indentation, line breaks from serialization) aren't
 * mistaken for a real markup change. Used to decide 'same' vs 'changed' for
 * a text-equal block pair — see `classifyPair`. */
function normalizeHtmlWhitespace(html: string): string {
  return html.replace(/\s+/g, ' ').trim();
}

/**
 * Classifies a text-equal block pair (either an LCS match or a trimmed
 * common prefix/suffix block) as 'same' or 'changed'. LCS pairs blocks by
 * normalized TEXT only, so a formatting-only edit (e.g. wrapping a phrase in
 * `<strong>`) produces a pair with identical text but different markup — if
 * that were classified 'same', `applyRedlineDecisions` would emit `oldHtml`
 * for it unconditionally and silently discard the formatting change. Such
 * pairs are classified 'changed' here WITHOUT a `wordDiff`: the text is
 * identical, so a word-level diff would be a no-op wall of "same" runs and
 * would also defeat the review UI's INLINE_DIFFABLE_TAGS splicing (which
 * assumes `wordDiff` runs reconstruct the tag's text content). The review UI
 * falls back to its stacked old/new renderer whenever `wordDiff` is absent. */
function classifyPair(oldBlockHtml: string, newBlockHtml: string): RedlineBlock {
  if (normalizeHtmlWhitespace(oldBlockHtml) !== normalizeHtmlWhitespace(newBlockHtml)) {
    return { type: 'changed', oldHtml: oldBlockHtml, newHtml: newBlockHtml };
  }
  return { type: 'same', oldHtml: oldBlockHtml, newHtml: newBlockHtml };
}

/** Longest-common-subsequence match indices between two string arrays. */
function lcsPairs(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

export interface ComputeRedlineOptions {
  /** The LCS DP table is O(n*m) cells over the block counts remaining after
   * common-prefix/suffix trimming. Above this many cells, skip the DP
   * entirely and fall back to a single whole-middle 'changed' block so a
   * huge, mostly-rewritten document pair can't exhaust memory. Exposed for
   * testing; production callers should rely on the default. */
  lcsCapThreshold?: number;
}

const DEFAULT_LCS_CAP_THRESHOLD = 10_000_000;

/**
 * Compute a block-level redline between two HTML documents.
 */
export function computeRedline(
  oldHtml: string,
  newHtml: string,
  options: ComputeRedlineOptions = {}
): RedlineBlock[] {
  const lcsCapThreshold = options.lcsCapThreshold ?? DEFAULT_LCS_CAP_THRESHOLD;
  const oldBlocks = parseBlocks(oldHtml);
  const newBlocks = parseBlocks(newHtml);
  const oldTexts = oldBlocks.map(blockText);
  const newTexts = newBlocks.map(blockText);

  // Trim a common prefix/suffix of text-equal blocks before touching the DP
  // table — cheap (linear scan), and it bounds the LCS below to just the
  // region that actually differs, which is what makes the memory guard below
  // effective for "huge document, small edit" cases instead of just moving
  // the O(n*m) blowup one step later.
  const minLen = Math.min(oldTexts.length, newTexts.length);
  let prefixLen = 0;
  while (prefixLen < minLen && oldTexts[prefixLen] === newTexts[prefixLen]) {
    prefixLen++;
  }
  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    oldTexts[oldTexts.length - 1 - suffixLen] === newTexts[newTexts.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const prefixSame: RedlineBlock[] = [];
  for (let k = 0; k < prefixLen; k++) {
    prefixSame.push(classifyPair(oldBlocks[k], newBlocks[k]));
  }
  const suffixSame: RedlineBlock[] = [];
  for (let k = 0; k < suffixLen; k++) {
    const oldIdx = oldBlocks.length - suffixLen + k;
    const newIdx = newBlocks.length - suffixLen + k;
    suffixSame.push(classifyPair(oldBlocks[oldIdx], newBlocks[newIdx]));
  }

  const midOldBlocks = oldBlocks.slice(prefixLen, oldBlocks.length - suffixLen);
  const midNewBlocks = newBlocks.slice(prefixLen, newBlocks.length - suffixLen);
  const midOldTexts = oldTexts.slice(prefixLen, oldTexts.length - suffixLen);
  const midNewTexts = newTexts.slice(prefixLen, newTexts.length - suffixLen);

  // Memory guard: past this many DP cells, skip the LCS altogether and
  // collapse the differing middle into one whole-doc 'changed' pair (no
  // wordDiff — a word-level diff over that much content is its own memory/
  // perf hazard, and the review UI's stacked renderer handles wordDiff-less
  // 'changed' blocks fine).
  if (midOldTexts.length * midNewTexts.length > lcsCapThreshold) {
    const middle: RedlineBlock[] =
      midOldBlocks.length === 0 && midNewBlocks.length === 0
        ? []
        : [{ type: 'changed', oldHtml: midOldBlocks.join(''), newHtml: midNewBlocks.join('') }];
    return [...prefixSame, ...middle, ...suffixSame];
  }

  const pairs = lcsPairs(midOldTexts, midNewTexts);

  const middleResult: RedlineBlock[] = [];
  let oi = 0;
  let ni = 0;

  const flushGap = (oldEnd: number, newEnd: number) => {
    const oldGap = midOldBlocks.slice(oi, oldEnd);
    const newGap = midNewBlocks.slice(ni, newEnd);
    const oldTextGap = midOldTexts.slice(oi, oldEnd);
    const newTextGap = midNewTexts.slice(ni, newEnd);
    const common = Math.min(oldGap.length, newGap.length);

    for (let k = 0; k < common; k++) {
      const diffParts = diffWords(oldTextGap[k], newTextGap[k]);
      const wordDiff: WordDiffPart[] = diffParts.map((part) => ({
        kind: part.added ? 'ins' : part.removed ? 'del' : 'same',
        text: part.value,
      }));
      middleResult.push({
        type: 'changed',
        oldHtml: oldGap[k],
        newHtml: newGap[k],
        wordDiff,
      });
    }
    for (let k = common; k < oldGap.length; k++) {
      middleResult.push({ type: 'removed', oldHtml: oldGap[k] });
    }
    for (let k = common; k < newGap.length; k++) {
      middleResult.push({ type: 'added', newHtml: newGap[k] });
    }
  };

  for (const [pi, pj] of pairs) {
    flushGap(pi, pj);
    middleResult.push(classifyPair(midOldBlocks[pi], midNewBlocks[pj]));
    oi = pi + 1;
    ni = pj + 1;
  }
  flushGap(midOldBlocks.length, midNewBlocks.length);

  return [...prefixSame, ...middleResult, ...suffixSame];
}

/**
 * Rebuild the final HTML from a set of redline blocks, honoring per-block
 * rejections. `rejected` holds indices into `blocks`:
 *   - 'same': always contributes its content.
 *   - 'changed': rejected → old content; accepted → new content.
 *   - 'added': rejected → dropped; accepted → new content.
 *   - 'removed': rejected → restored (old content); accepted → dropped.
 */
export function applyRedlineDecisions(blocks: RedlineBlock[], rejected: Set<number>): string {
  return blocks
    .map((block, index) => {
      const isRejected = rejected.has(index);
      switch (block.type) {
        case 'same':
          return block.oldHtml ?? block.newHtml ?? '';
        case 'changed':
          return isRejected ? block.oldHtml ?? '' : block.newHtml ?? '';
        case 'added':
          return isRejected ? '' : block.newHtml ?? '';
        case 'removed':
          return isRejected ? block.oldHtml ?? '' : '';
        default:
          return '';
      }
    })
    .join('');
}
