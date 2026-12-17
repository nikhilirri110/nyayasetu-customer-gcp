import { extractTextItems } from 'unpdf';
import type { DocusignDeclaredAnchor } from './types.js';

interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  fontSize?: number;
}

interface PositionedAnchor {
  anchor: string;
  pageIndex: number;
  x: number;
  y: number;
}

const DOCUSIGN_ANCHOR_TOKEN = /\\[A-Za-z0-9_.:-]+\\/g;
const DOCUSIGN_ANCHOR_PRESENT = /\\[A-Za-z0-9_.:-]+\\/;
const SIGNATURE_BLOCK_MARKER = /\b(signature page|in witness whereof|signature\s*:|signed by|date signed\s*:|name\s*:|email\s*:|title\s*:|company\s*:|organization\s*:|initials\s*:)\b/i;

const KIND_LABELS: Record<string, RegExp> = {
  signature: /\b(signature|signed by)\b/i,
  'date signed': /\b(date|date signed)\b/i,
  initials: /\binitials?\b/i,
  email: /\bemail\b/i,
  'full name': /\bname\b/i,
  company: /\b(company|organization)\b/i,
  title: /\btitle\b/i,
};

const SIGNATURE_BLOCK_KINDS = new Set([
  'signature',
  'date signed',
  'initials',
  'email',
  'full name',
  'company',
  'title',
]);

function isVisibleText(item: PdfTextItem): boolean {
  return Boolean(item.str.trim()) && !DOCUSIGN_ANCHOR_PRESENT.test(item.str) && (item.fontSize ?? 10) >= 5;
}

function positionedAnchors(items: PdfTextItem[][]): PositionedAnchor[] {
  const anchors: PositionedAnchor[] = [];
  items.forEach((pageItems, pageIndex) => {
    for (const item of pageItems) {
      DOCUSIGN_ANCHOR_TOKEN.lastIndex = 0;
      const matches = [...item.str.matchAll(DOCUSIGN_ANCHOR_TOKEN)];
      for (const match of matches) {
        anchors.push({
          anchor: match[0],
          pageIndex,
          x: item.x,
          y: item.y,
        });
      }
    }
  });
  return anchors;
}

function nearbyVisibleLabel(anchor: PositionedAnchor, pageItems: PdfTextItem[], label: RegExp): boolean {
  return pageItems.some((item) => {
    if (!isVisibleText(item) || !label.test(item.str)) return false;
    return Math.abs(item.y - anchor.y) <= 95 && Math.abs(item.x - anchor.x) <= 260;
  });
}

export async function validateDocusignAnchorPlacement(
  bytes: Buffer,
  declaredAnchors: DocusignDeclaredAnchor[],
  documentName: string,
): Promise<void> {
  let pages: PdfTextItem[][];
  try {
    const result = await (extractTextItems as unknown as (
      data: Uint8Array,
      options: { mergePages: false },
    ) => Promise<{ items?: PdfTextItem[][] }>)(new Uint8Array(bytes), { mergePages: false });
    pages = (result.items ?? []) as PdfTextItem[][];
  } catch (error) {
    throw new Error(
      `Could not verify DocuSign anchor placement in "${documentName}". ` +
        `Regenerate it as a searchable PDF with a visible signature block before requesting DocuSign approval.`,
    );
  }

  if (!pages.length) {
    throw new Error(`Could not verify DocuSign anchor placement in "${documentName}" because the PDF has no extractable page layout.`);
  }

  const allAnchors = positionedAnchors(pages);
  const byAnchor = new Map<string, PositionedAnchor[]>();
  for (const anchor of allAnchors) {
    const list = byAnchor.get(anchor.anchor) ?? [];
    list.push(anchor);
    byAnchor.set(anchor.anchor, list);
  }

  for (const declared of declaredAnchors) {
    if (!SIGNATURE_BLOCK_KINDS.has(declared.kind)) continue;
    const occurrences = byAnchor.get(declared.anchor) ?? [];
    if (occurrences.length !== 1) continue;

    const occurrence = occurrences[0];
    const pageItems = pages[occurrence.pageIndex] ?? [];
    const visibleItems = pageItems.filter(isVisibleText);
    const hasSignatureBlock = visibleItems.some((item) => SIGNATURE_BLOCK_MARKER.test(item.str));
    if (!hasSignatureBlock) {
      throw new Error(
        `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
          `on page ${occurrence.pageIndex + 1}, but that page has no visible signature block. ` +
          `Move hidden signing anchors to a dedicated visible signature block or signature page.`,
      );
    }

    const expectedLabel = KIND_LABELS[declared.kind];
    if (expectedLabel && !nearbyVisibleLabel(occurrence, pageItems, expectedLabel)) {
      throw new Error(
        `"${documentName}" places DocuSign anchor ${declared.anchor} (${declared.kind}, signer ${declared.signerIndex}) ` +
          `away from a matching visible ${declared.kind} label on page ${occurrence.pageIndex + 1}. ` +
          `Hidden anchors must sit beside their visible signature/name/email/title/date fields, not inside contract clauses.`,
      );
    }
  }
}
