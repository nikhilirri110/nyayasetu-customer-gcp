import JSZip from 'jszip';
import type { DocusignDeclaredAnchor } from './types.js';

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

interface DocxRun {
  text: string;
  hidden: boolean;
  color?: string;
  size?: string;
}

interface DocxParagraph {
  index: number;
  text: string;
  runs: DocxRun[];
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function attr(xml: string, name: string): string | undefined {
  const match = xml.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
  return match?.[1];
}

function visibleText(text: string, anchors: string[]): string {
  return anchors.reduce((current, anchor) => current.split(anchor).join(''), text).replace(/\s+/g, ' ').trim();
}

function labelPattern(kind: string, label?: string): RegExp | null {
  if (kind === 'signature') return /\bsignature\s*:/i;
  if (kind === 'date signed') return /\bdate(?:\s+signed)?\s*:/i;
  if (kind === 'initials') return /\binitials?\s*:/i;
  if (kind === 'email') return /\bemail\s*:/i;
  if (kind === 'full name') return /\b(?:printed\s+name|name)\s*:/i;
  if (kind === 'company') return /\b(?:company|organization|company\s*\/\s*organization)\s*:/i;
  if (kind === 'title') return /\btitle\s*:/i;
  if (label) return new RegExp(`\\b${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return null;
}

function looksLikeWritableLine(text: string): boolean {
  return /_{4,}|[-—]{4,}/.test(text);
}

function runsContainingAnchor(paragraph: DocxParagraph, anchor: string): DocxRun[] {
  return paragraph.runs.filter((run) => run.text.includes(anchor));
}

// DocuSign stamps a fixed-size box starting at the anchor's position and has
// no awareness of DOCX table-cell/column widths. An anchor placed far to the
// right of its label (e.g. after a long run of blank-line underscores) lands
// near or past a narrow column's edge and the stamp bleeds into the next
// signer's block. Keep the hidden anchor essentially immediately after the
// label so it renders at the left edge of the blank line, not the far right.
const MAX_ANCHOR_LABEL_GAP = 4;

function hasSignatureSectionBefore(paragraphs: DocxParagraph[], paragraphIndex: number): boolean {
  return paragraphs
    .slice(0, paragraphIndex + 1)
    .some((p) => /\bSIGNATURE PAGE\b|\bIN WITNESS WHEREOF\b|\bexecuted this agreement\b/i.test(p.text));
}

// The `w:` prefix is the conventional one Word itself uses, but XML namespace
// prefixes are implementation-defined, not part of the standard — any tool
// that round-trips the XML through a generic serializer (e.g. Python's
// xml.etree.ElementTree, which does NOT preserve source prefixes unless the
// namespace is explicitly registered) can legally rewrite every `w:` to
// something else, such as `ns0:`. A parser hardcoded to `w:` then finds zero
// paragraphs/runs in an otherwise perfectly valid document and reports it as
// unreadable. Resolve the actual prefix bound to the WordprocessingML
// namespace URI instead of assuming it.
function wordNamespacePrefix(xml: string): string {
  const match = xml.match(/xmlns:([A-Za-z0-9_]+)=["']http:\/\/schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main["']/);
  return match?.[1] ?? 'w';
}

async function docxParagraphs(bytes: Buffer): Promise<DocxParagraph[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('The DOCX file is not readable.');
  }

  const part = await zip.file('word/document.xml')?.async('string');
  if (!part) throw new Error('The DOCX file is missing word/document.xml.');

  const p = wordNamespacePrefix(part);
  const paragraphRe = new RegExp(`<${p}:p\\b[\\s\\S]*?</${p}:p>`, 'g');
  const runRe = new RegExp(`<${p}:r\\b[\\s\\S]*?</${p}:r>`, 'g');
  const textRe = new RegExp(`<${p}:t\\b[^>]*>([\\s\\S]*?)</${p}:t>`, 'g');
  const rPrRe = new RegExp(`<${p}:rPr\\b[\\s\\S]*?</${p}:rPr>`);
  const colorRe = new RegExp(`<${p}:color\\b[^>]*>`);
  const sizeRe = new RegExp(`<${p}:sz\\b[^>]*>`);
  const vanishRe = new RegExp(`<${p}:vanish\\b`);
  const valAttr = `${p}:val`;

  const paragraphs: DocxParagraph[] = [];
  const paragraphMatches = part.matchAll(paragraphRe);
  let index = 0;
  for (const paragraphMatch of paragraphMatches) {
    index += 1;
    const paragraphXml = paragraphMatch[0];
    const runs: DocxRun[] = [];
    for (const runMatch of paragraphXml.matchAll(runRe)) {
      const runXml = runMatch[0];
      const text = [...runXml.matchAll(textRe)]
        .map((match) => decodeXmlText(match[1]))
        .join('');
      if (!text) continue;
      const properties = runXml.match(rPrRe)?.[0] ?? '';
      const colorTag = properties.match(colorRe)?.[0] ?? '';
      const sizeTag = properties.match(sizeRe)?.[0] ?? '';
      runs.push({
        text,
        hidden: vanishRe.test(properties),
        color: attr(colorTag, valAttr),
        size: attr(sizeTag, valAttr),
      });
    }
    paragraphs.push({ index, text: runs.map((run) => run.text).join(''), runs });
  }
  return paragraphs;
}

export async function extractDocxSearchText(bytes: Buffer, documentName: string): Promise<string> {
  try {
    const paragraphs = await docxParagraphs(bytes);
    return paragraphs.map((paragraph) => paragraph.text).join('\n');
  } catch {
    throw new Error(`"${documentName}" is not a readable DOCX file. Regenerate it as a valid Word document before requesting DocuSign approval.`);
  }
}

export async function validateDocusignDocxAnchorPlacement(
  bytes: Buffer,
  declaredAnchors: DocusignDeclaredAnchor[],
  documentName: string,
): Promise<void> {
  let paragraphs: DocxParagraph[];
  try {
    paragraphs = await docxParagraphs(bytes);
  } catch {
    throw new Error(`Could not verify DocuSign anchor placement in "${documentName}" because the DOCX could not be read.`);
  }

  const anchors = declaredAnchors.map((declared) => declared.anchor);
  for (const declared of declaredAnchors) {
    const paragraphIndex = paragraphs.findIndex((paragraph) => paragraph.text.includes(declared.anchor));
    if (paragraphIndex < 0) continue;

    const paragraph = paragraphs[paragraphIndex];
    const anchorRuns = runsContainingAnchor(paragraph, declared.anchor);
    if (anchorRuns.some((run) => run.hidden)) {
      throw new Error(
        `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
          'as Word hidden text. DocuSign can miss anchors hidden with the Word Hidden/vanish property during DOCX conversion. ' +
          'Use a normal plain-text run styled white or background-colored instead, so the anchor remains machine-readable after conversion.',
      );
    }

    if (!hasSignatureSectionBefore(paragraphs, paragraphIndex)) {
      throw new Error(
        `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
          'outside a final signature section. Put signing anchors only after "SIGNATURE PAGE" or "IN WITNESS WHEREOF".',
      );
    }

    const pattern = labelPattern(declared.kind, declared.label);
    if (!pattern) continue;

    const visible = visibleText(paragraph.text, anchors);
    const labelMatch = pattern.exec(visible);
    const previousVisible = paragraphIndex > 0 ? visibleText(paragraphs[paragraphIndex - 1].text, anchors) : '';
    const previousHasLabel = pattern.test(previousVisible);
    const anchorOffset = paragraph.text.indexOf(declared.anchor);

    if (!labelMatch && !previousHasLabel) {
      throw new Error(
        `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
          `without a nearby visible "${declared.kind}" label in the signature block.`,
      );
    }

    if (labelMatch && anchorOffset <= labelMatch.index + labelMatch[0].length) {
      throw new Error(
        `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
          'on or before the visible field label. Move the hidden anchor into the blank writable line/white space after the label.',
      );
    }

    if (labelMatch) {
      const rawLabelMatch = pattern.exec(paragraph.text);
      if (rawLabelMatch) {
        const gap = anchorOffset - (rawLabelMatch.index + rawLabelMatch[0].length);
        if (gap > MAX_ANCHOR_LABEL_GAP) {
          throw new Error(
            `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
              'too far to the right of its visible label (after a long blank-line run). Move the hidden anchor to the ' +
              'left edge of the blank line, immediately after the label, so the DocuSign stamp does not overflow into ' +
              'an adjacent column.',
          );
        }
      }
    }

    if (!looksLikeWritableLine(visible) && !looksLikeWritableLine(previousVisible)) {
      throw new Error(
        `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
          'without a visible blank line for the signer field. Add a real writable line and place the hidden anchor there.',
      );
    }
  }
}
