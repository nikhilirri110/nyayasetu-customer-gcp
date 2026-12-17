/**
 * Anchored text projection of a Word document, and tracked-changes writeback.
 *
 * The problem this solves: the agent needs to edit .docx files the way Claude Code
 * edits source — targeted string replacement with a real diff — but a .docx is a ZIP
 * of XML, and the existing path (lib/document-generator/modifier.ts) converts
 * docx -> HTML -> a BRAND NEW docx. That destroys numbering, headers/footers,
 * footnotes, comments, tracked changes, section properties and all embedded media,
 * and it costs O(document) tokens because the model must re-emit the whole thing.
 *
 * The exploitable fact: in a large .docx most bytes are `word/media/`. The text in
 * `word/document.xml` is typically a few hundred KB even for a 50MB file. So:
 *
 *   1. PROJECT `word/document.xml` into a plain-text file — one block per <w:p>,
 *      each carrying a stable anchor. This is what the agent reads and edits.
 *   2. DIFF the edited projection against the original to get paragraph-level edits.
 *   3. WRITE BACK only the changed paragraphs, as Word tracked changes
 *      (<w:ins>/<w:del>), leaving every other byte of the XML untouched.
 *
 * Everything here operates on the XML as a STRING with exact offsets, deliberately
 * NOT through a DOM. A parse/serialize round-trip can reorder attributes, rewrite
 * namespace declarations, collapse self-closing tags and normalize whitespace — any
 * of which can corrupt a real Word file. Splicing by offset makes every untouched
 * region byte-identical by construction.
 *
 * Known limitation: Word frequently splits a sentence across several <w:r> runs
 * (spell-check state, formatting, rsid marks). Replacing a paragraph's text emits a
 * single run carrying the FIRST original run's properties, so mixed formatting
 * WITHIN an edited paragraph (e.g. one bolded word) is flattened. Untouched
 * paragraphs keep everything. This is a deliberate v1 tradeoff.
 */

/** Anchor prefix in the projection. Chosen to be visually distinct from content. */
const ANCHOR_MARK = '¶';

export interface DocxParagraph {
  /** 0-based ordinal among all <w:p> elements in document order. */
  index: number;
  /** Stable anchor id, e.g. "p001". */
  anchor: string;
  /** Visible text: concatenated <w:t>, with tabs/breaks rendered, deletions excluded. */
  text: string;
  /** Offset of the opening "<w:p" in the source XML. */
  start: number;
  /** Offset just past the closing "</w:p>". */
  end: number;
}

export interface ParagraphEdit {
  anchor: string;
  kind: 'replace' | 'delete' | 'insert';
  /** New text for a replace or insert. Empty for a delete. */
  text: string;
  /**
   * For an insert: the anchor of the existing paragraph this one goes after.
   * Insert anchors look like "p004+1", "p004+2" — the suffix orders multiple new
   * paragraphs after the same existing one.
   */
  after?: string;
}

/** Matches an insertion anchor ("p004+2") and splits it into base and ordinal. */
const INSERT_ANCHOR_RE = /^(p\d+)\+(\d+)$/;

export interface TrackedChangeOptions {
  /** Revision author shown in Word's review pane. */
  author?: string;
  /** ISO-8601 timestamp stamped on each revision. */
  date?: string;
  /**
   * First w:id for generated revisions. Must not collide with existing revision
   * ids in the document; `nextRevisionId` finds a safe starting point.
   */
  startId?: number;
}

export function anchorFor(index: number): string {
  return `p${String(index + 1).padStart(3, '0')}`;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&'); // last, so "&amp;lt;" survives as "&lt;"
}

/**
 * Scan for <w:p> elements, honouring nesting. Paragraphs nest for real — a text box
 * (<w:txbxContent>) holds paragraphs inside a run of an outer paragraph — so naive
 * open/close pairing mis-associates them. Depth counting keeps the outer paragraph's
 * span correct and still surfaces the inner ones.
 */
export function parseParagraphs(xml: string): DocxParagraph[] {
  const paragraphs: DocxParagraph[] = [];
  // Matches <w:p>, <w:p attr="...">, and the empty-paragraph form <w:p/>.
  const tagRe = /<w:p(?=[\s/>])([^>]*)>|<\/w:p>/g;
  const openStack: number[] = [];
  const spans: { start: number; end: number }[] = [];

  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(xml)) !== null) {
    const isClose = m[0].startsWith('</');
    if (isClose) {
      const start = openStack.pop();
      if (start !== undefined) spans.push({ start, end: m.index + m[0].length });
      continue;
    }
    // Self-closing <w:p/> is a complete (empty) paragraph.
    if (m[0].endsWith('/>')) {
      spans.push({ start: m.index, end: m.index + m[0].length });
      continue;
    }
    openStack.push(m.index);
  }

  // Depth-first close order means spans come out innermost-first; document order is
  // what anchors must follow, so sort by start offset.
  spans.sort((a, b) => a.start - b.start);

  spans.forEach((span, index) => {
    paragraphs.push({
      index,
      anchor: anchorFor(index),
      text: paragraphText(xml.slice(span.start, span.end)),
      start: span.start,
      end: span.end,
    });
  });

  return paragraphs;
}

/**
 * Visible text of one paragraph's XML. Content already marked deleted (<w:del>) is
 * excluded — it is not part of the current document — while <w:ins> content is
 * included, since an accepted-view read should show inserted text.
 */
export function paragraphText(paragraphXml: string): string {
  // Drop deleted regions wholesale before reading text runs.
  const withoutDeletions = paragraphXml.replace(/<w:del(?=[\s>])[\s\S]*?<\/w:del>/g, '');

  let out = '';
  const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>|<w:cr\s*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(withoutDeletions)) !== null) {
    if (m[1] !== undefined) out += unescapeXml(m[1]);
    else if (m[0].startsWith('<w:tab')) out += '\t';
    else out += '\n';
  }
  return out;
}

/**
 * Render the projection the agent edits. Each paragraph is one line prefixed with
 * its anchor; internal line breaks are escaped so one paragraph stays one line and
 * an ordinary line-oriented Edit can't accidentally merge two paragraphs.
 *
 * Empty paragraphs are emitted too — they carry spacing in the real document, and
 * omitting them would make anchors drift from paragraph ordinals.
 */
export function projectDocument(xml: string): string {
  const paragraphs = parseParagraphs(xml);
  const lines = [
    '# Document projection',
    '#',
    '# Each line is one paragraph of the Word document, prefixed with a stable',
    '# anchor. Edit the text AFTER the anchor; do not change, reorder, or remove',
    '# the anchors themselves — they are how edits map back into the .docx.',
    '# Delete a paragraph by clearing its text but keeping its anchor line.',
    '# Literal newlines within a paragraph appear as \\n.',
    '#',
    '# ADD a new paragraph with an anchor of the form <anchor>+<n>, e.g.',
    '#   ¶p004+1\tNew heading',
    '#   ¶p004+2\tBody text of the new section.',
    '# Those two land after p004, in that order. Use this to add a section —',
    '# do NOT append it to a neighbouring paragraph with \\n, which would restate',
    '# that whole paragraph as a tracked change.',
    '#',
    '',
  ];
  for (const p of paragraphs) {
    lines.push(`${ANCHOR_MARK}${p.anchor}\t${p.text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}`);
  }
  return lines.join('\n') + '\n';
}

/** Read a projection back into anchor -> text. Ignores comments and blank lines. */
export function parseProjection(projection: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of projection.split('\n')) {
    if (!line.startsWith(ANCHOR_MARK)) continue;
    const tab = line.indexOf('\t');
    const anchor = (tab === -1 ? line.slice(ANCHOR_MARK.length) : line.slice(ANCHOR_MARK.length, tab)).trim();
    if (!anchor) continue;
    const raw = tab === -1 ? '' : line.slice(tab + 1);
    // Unescape in one pass so "\\n" stays a literal backslash-n.
    let text = '';
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === '\\' && i + 1 < raw.length) {
        const next = raw[++i];
        text += next === 'n' ? '\n' : next === 't' ? '\t' : next === '\\' ? '\\' : next;
      } else {
        text += raw[i];
      }
    }
    out.set(anchor, text);
  }
  return out;
}

/**
 * Compare the agent's edited projection against the document's current state and
 * return only genuine changes. Anchors absent from the edited projection are left
 * alone rather than treated as deletions — a truncated or partially-written file
 * must never silently delete the rest of the document.
 */
export function diffProjection(original: DocxParagraph[], editedProjection: string): ParagraphEdit[] {
  const edited = parseProjection(editedProjection);
  const edits: ParagraphEdit[] = [];

  for (const p of original) {
    if (!edited.has(p.anchor)) continue;
    const next = edited.get(p.anchor)!;
    if (next === p.text) continue;
    edits.push({
      anchor: p.anchor,
      kind: next.trim() === '' && p.text.trim() !== '' ? 'delete' : 'replace',
      text: next,
    });
  }

  // Lines carrying an insertion anchor add a paragraph that isn't in the source.
  // Without this the agent's only way to add a section was to cram it into a
  // neighbouring paragraph with line breaks, which restated that whole paragraph
  // as a tracked change and produced a redline full of no-op edits.
  const inserts: { base: string; ordinal: number; anchor: string; text: string }[] = [];
  for (const [anchor, text] of edited) {
    const m = INSERT_ANCHOR_RE.exec(anchor);
    if (!m) continue;
    if (text.trim() === '') continue;
    inserts.push({ base: m[1], ordinal: Number(m[2]), anchor, text });
  }
  inserts.sort((a, b) => (a.base === b.base ? a.ordinal - b.ordinal : a.base.localeCompare(b.base)));
  for (const ins of inserts) {
    edits.push({ anchor: ins.anchor, kind: 'insert', after: ins.base, text: ins.text });
  }

  return edits;
}

/**
 * Highest existing revision id in the document, so generated ids never collide with
 * revisions already present (a duplicate w:id makes Word reject the file).
 */
export function nextRevisionId(xml: string): number {
  let max = 0;
  const re = /\sw:id="(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const id = Number(m[1]);
    if (Number.isFinite(id) && id > max) max = id;
  }
  return max + 1;
}

/** Extract a paragraph's <w:pPr> block, which must stay first and unwrapped. */
function splitParagraphProps(paragraphXml: string): { open: string; pPr: string; body: string; close: string } {
  const openMatch = /^<w:p(?=[\s/>])[^>]*>/.exec(paragraphXml);
  // A self-closing <w:p/> has no body at all.
  if (!openMatch || paragraphXml.endsWith('/>') && !paragraphXml.includes('</w:p>')) {
    return { open: paragraphXml, pPr: '', body: '', close: '' };
  }
  const open = openMatch[0];
  const inner = paragraphXml.slice(open.length, paragraphXml.lastIndexOf('</w:p>'));
  const close = '</w:p>';

  // <w:pPr> is the paragraph's first child *conceptually*, but producers routinely
  // emit range markup ahead of it — Word itself writes <w:bookmarkStart w:name="_GoBack"/>
  // there when the cursor sat at the start of the paragraph, and Google Docs/LibreOffice
  // exports add <w:proofErr/> and comment range markers. Anchoring this match at offset 0
  // silently missed those, leaving <w:pPr> in the body where markBodyDeleted wrapped it in
  // <w:del> — which is schema-invalid (CT_RunTrackChange admits no w:pPr, so Word prompts
  // to repair the file) and drops the paragraph's style and numbering.
  const pPrMatch = /<w:pPr(?=[\s/>])(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:pPr>)/.exec(inner);
  if (!pPrMatch) return { open, pPr: '', body: inner, close };

  // Only hoist a pPr that nothing run-level precedes. Past a run this is not the
  // paragraph's own properties block (it belongs to nested content), and moving it
  // would change the document.
  const before = inner.slice(0, pPrMatch.index);
  if (/<w:(?:r|hyperlink|sdt|smartTag|fldSimple|dir|bdo)(?=[\s/>])/.test(before)) {
    return { open, pPr: '', body: inner, close };
  }

  const pPr = pPrMatch[0];
  return {
    open,
    pPr,
    body: before + inner.slice(pPrMatch.index + pPr.length),
    close,
  };
}

/** The first run's <w:rPr>, so a replacement inherits the paragraph's character formatting. */
function firstRunProps(body: string): string {
  const runMatch = /<w:r(?=[\s>])[^>]*>([\s\S]*?)<\/w:r>/.exec(body);
  if (!runMatch) return '';
  const rPrMatch = /^<w:rPr(?:\s[^>]*)?>[\s\S]*?<\/w:rPr>|^<w:rPr\s*\/>/.exec(runMatch[1]);
  return rPrMatch ? rPrMatch[0] : '';
}

/**
 * Convert a paragraph's existing runs into deleted runs: wrap them in <w:del> and
 * rewrite <w:t> as <w:delText>, which OOXML requires for deleted text. Content
 * already inside a <w:del> is left as-is (it's deleted twice over otherwise), and
 * existing <w:ins> wrappers are unwrapped so their runs can be marked deleted.
 */
function markBodyDeleted(body: string, revision: string): string {
  if (!body.trim()) return '';
  const unwrapped = body.replace(/<w:ins(?=[\s>])[^>]*>([\s\S]*?)<\/w:ins>/g, '$1');
  const asDeleted = unwrapped
    .replace(/<w:t(\s[^>]*)?>/g, '<w:delText$1>')
    .replace(/<\/w:t>/g, '</w:delText>');
  return `<w:del ${revision}>${asDeleted}</w:del>`;
}

/** A single inserted run carrying `rPr`, wrapped as a tracked insertion. */
function insertedRun(text: string, rPr: string, revision: string): string {
  if (text === '') return '';
  // xml:space="preserve" is required or Word drops leading/trailing whitespace.
  return (
    `<w:ins ${revision}>` +
    `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>` +
    `</w:ins>`
  );
}

/**
 * Apply paragraph edits to `word/document.xml` as Word tracked changes.
 *
 * Edits are spliced back-to-front so each paragraph's recorded offsets stay valid
 * while earlier ones are still being rewritten. Every byte outside an edited
 * paragraph is preserved exactly.
 */
export function applyTrackedChanges(
  xml: string,
  edits: ParagraphEdit[],
  options: TrackedChangeOptions = {},
): { xml: string; applied: number; skipped: string[] } {
  if (edits.length === 0) return { xml, applied: 0, skipped: [] };

  const author = escapeXml(options.author ?? 'LISA');
  const date = options.date ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  let revisionId = options.startId ?? nextRevisionId(xml);

  const paragraphs = parseParagraphs(xml);
  const byAnchor = new Map(paragraphs.map((p) => [p.anchor, p]));

  const skipped: string[] = [];
  const resolved: { p: DocxParagraph; edit: ParagraphEdit }[] = [];
  for (const edit of edits) {
    // An insert is positioned relative to another paragraph, so it resolves
    // against `after` rather than its own (synthetic) anchor.
    const target = edit.kind === 'insert' ? edit.after : edit.anchor;
    const p = target ? byAnchor.get(target) : undefined;
    if (!p) {
      skipped.push(edit.anchor);
      continue;
    }
    resolved.push({ p, edit });
  }

  // Back-to-front: splicing a later paragraph never shifts an earlier one's
  // offsets. Inserts after the same paragraph are emitted in reverse ordinal so
  // that, each being spliced at the same point, they end up in ascending order.
  resolved.sort((a, b) => {
    if (a.p.start !== b.p.start) return b.p.start - a.p.start;
    const ao = INSERT_ANCHOR_RE.exec(a.edit.anchor);
    const bo = INSERT_ANCHOR_RE.exec(b.edit.anchor);
    if (ao && bo) return Number(bo[2]) - Number(ao[2]);
    // A replace of the paragraph must run before an insert after it, so the
    // insert's splice point (p.end) still refers to the rewritten paragraph.
    if (ao) return -1;
    if (bo) return 1;
    return 0;
  });

  let out = xml;
  let applied = 0;

  for (const { p, edit } of resolved) {
    if (edit.kind === 'insert') {
      const original = out.slice(p.start, p.end);
      const { pPr, body } = splitParagraphProps(original);
      const rPr = firstRunProps(body);
      const revision = `w:id="${revisionId++}" w:author="${author}" w:date="${date}"`;
      // Carry the anchor paragraph's properties so the new paragraph inherits its
      // style, and mark the paragraph mark itself inserted (rPr/ins inside pPr) —
      // without that Word shows the text as inserted but the break as original.
      const markInserted = `<w:pPr>${pPr ? pPr.replace(/^<w:pPr[^>]*>/, '').replace(/<\/w:pPr>$/, '') : ''}<w:rPr><w:ins ${revision}/></w:rPr></w:pPr>`;
      const paragraph = `<w:p>${markInserted}${insertedRun(edit.text, rPr, revision)}</w:p>`;
      out = out.slice(0, p.end) + paragraph + out.slice(p.end);
      applied++;
      continue;
    }

    const original = out.slice(p.start, p.end);
    const { open, pPr, body, close } = splitParagraphProps(original);
    if (!close) {
      // Self-closing/empty paragraph with nothing to delete — only an insert applies.
      skipped.push(edit.anchor);
      continue;
    }

    const rPr = firstRunProps(body);
    const delRevision = `w:id="${revisionId++}" w:author="${author}" w:date="${date}"`;
    const insRevision = `w:id="${revisionId++}" w:author="${author}" w:date="${date}"`;

    const deleted = markBodyDeleted(body, delRevision);
    const inserted = edit.kind === 'delete' ? '' : insertedRun(edit.text, rPr, insRevision);

    out = out.slice(0, p.start) + open + pPr + deleted + inserted + close + out.slice(p.end);
    applied++;
  }

  return { xml: out, applied, skipped };
}
