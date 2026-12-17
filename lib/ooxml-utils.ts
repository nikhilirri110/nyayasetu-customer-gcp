/**
 * OOXML (Office Open XML) utilities for converting between HTML and Word document formats
 * Supports copy/paste from Word documents while preserving formatting
 */

import mammoth from 'mammoth';
import { 
  Document, 
  Packer, 
  Paragraph, 
  TextRun, 
  HeadingLevel,
  AlignmentType,
  UnderlineType,
  ExternalHyperlink,
  InternalHyperlink,
} from 'docx';

/**
 * Converts OOXML (.docx) content to HTML for TipTap editor
 * Handles paste events from Word documents
 * Also handles Word's HTML clipboard format by parsing it directly
 */
export async function ooxmlToHtml(ooxmlBlob: Blob): Promise<string> {
  try {
    // If it's HTML (Word's clipboard format), parse it directly
    if (ooxmlBlob.type === 'text/html' || ooxmlBlob.type.includes('html')) {
      const htmlText = await ooxmlBlob.text();
      // Parse Word's HTML clipboard format and clean it up
      const cleanedHtml = parseWordHtmlClipboard(htmlText);
      return normalizeHtmlForTipTap(cleanedHtml);
    }
    
    // Standard .docx file conversion using mammoth
    const arrayBuffer = await ooxmlBlob.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer });
    
    // Get HTML content
    let html = result.value;
    
    // Handle any messages (warnings about unsupported features)
    if (result.messages && result.messages.length > 0) {
      console.warn('OOXML conversion messages:', result.messages);
    }
    
    // Clean up and normalize the HTML for TipTap
    html = normalizeHtmlForTipTap(html);
    
    return html;
  } catch (error) {
    console.error('Error converting OOXML to HTML:', error);
    throw new Error(`Failed to convert OOXML to HTML: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Parses Word's HTML clipboard format and converts it to clean HTML
 * Word includes a lot of Microsoft-specific markup that we need to clean
 */
function parseWordHtmlClipboard(wordHtml: string): string {
  // Check if we're in a browser environment
  if (typeof DOMParser === 'undefined') {
    // Server-side: use regex-based cleaning
    return parseWordHtmlClipboardServer(wordHtml);
  }
  
  // Browser-side: use DOM parser for better accuracy
  const parser = new DOMParser();
  const doc = parser.parseFromString(wordHtml, 'text/html');
  
  // Extract the body content (Word often wraps content in specific divs)
  const body = doc.body;
  if (!body) {
    return '';
  }
  
  // Remove Word-specific attributes and clean up
  const cleanElement = (element: HTMLElement) => {
    // Remove Word-specific attributes
    const attrsToRemove: string[] = [];
    for (let i = 0; i < element.attributes.length; i++) {
      const attr = element.attributes[i];
      if (
        attr.name.startsWith('o:') ||
        attr.name.startsWith('w:') ||
        attr.name.startsWith('mso-') ||
        (attr.name === 'class' && attr.value.includes('Mso'))
      ) {
        attrsToRemove.push(attr.name);
      }
    }
    attrsToRemove.forEach(attr => element.removeAttribute(attr));
    
    // Convert Word-specific tags to standard HTML
    const tagName = element.tagName.toLowerCase();
    if (tagName === 'o:p') {
      // Create a new paragraph element
      const newP = document.createElement('p');
      // Copy attributes (except Word-specific ones)
      for (let i = 0; i < element.attributes.length; i++) {
        const attr = element.attributes[i];
        if (!attr.name.startsWith('o:') && !attr.name.startsWith('w:') && !attr.name.startsWith('mso-')) {
          newP.setAttribute(attr.name, attr.value);
        }
      }
      newP.innerHTML = element.innerHTML;
      element.parentNode?.replaceChild(newP, element);
      return;
    }
    
    // Process children
    const children = Array.from(element.children);
    for (const child of children) {
      cleanElement(child as HTMLElement);
    }
  };
  
  // Clean the body
  cleanElement(body);
  
  // Get cleaned HTML
  let html = body.innerHTML;
  
  // Additional cleanup: remove Word comments and conditional comments
  html = html.replace(/<!--\[if[^\]]*\]>[\s\S]*?<!\[endif\]-->/gi, '');
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  
  // Clean up Word-specific styles while preserving formatting
  html = html.replace(/style="[^"]*"/gi, (match) => {
    // Keep non-Word styles, remove Word-specific ones
    const styleContent = match.replace(/style="([^"]*)"/, '$1');
    const styles = styleContent.split(';').filter(s => {
      const trimmed = s.trim();
      return trimmed && !trimmed.toLowerCase().includes('mso-');
    });
    return styles.length > 0 ? `style="${styles.join(';')}"` : '';
  });
  
  return html;
}

/**
 * Server-side fallback for parsing Word HTML (regex-based)
 */
function parseWordHtmlClipboardServer(wordHtml: string): string {
  // Remove Word comments and conditional comments
  let html = wordHtml.replace(/<!--\[if[^\]]*\]>[\s\S]*?<!\[endif\]-->/gi, '');
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  
  // Remove Word-specific attributes
  html = html.replace(/\s+[ow]:[a-zA-Z-]+="[^"]*"/gi, '');
  html = html.replace(/\s+class="[^"]*Mso[^"]*"/gi, '');
  
  // Convert Word-specific tags
  html = html.replace(/<o:p>/gi, '<p>');
  html = html.replace(/<\/o:p>/gi, '</p>');
  
  // Clean up Word-specific styles while preserving formatting
  html = html.replace(/style="[^"]*"/gi, (match) => {
    const styleContent = match.replace(/style="([^"]*)"/, '$1');
    const styles = styleContent.split(';').filter(s => {
      const trimmed = s.trim();
      return trimmed && !trimmed.toLowerCase().includes('mso-');
    });
    return styles.length > 0 ? `style="${styles.join(';')}"` : '';
  });
  
  // Extract body content if wrapped
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (bodyMatch) {
    html = bodyMatch[1];
  }
  
  return html;
}

/**
 * Normalizes HTML from OOXML conversion to work better with TipTap
 */
function normalizeHtmlForTipTap(html: string): string {
  // Remove empty paragraphs that mammoth sometimes adds
  html = html.replace(/<p><\/p>/g, '');
  
  // Ensure paragraphs are properly formatted
  html = html.replace(/<p>\s*<\/p>/g, '');
  
  // Convert Word-style lists if needed (mammoth usually handles this, but ensure compatibility)
  // Ensure proper heading structure
  html = html.replace(/<h(\d+)>/g, (match, level) => {
    const normalizedLevel = Math.min(Math.max(parseInt(level), 1), 3); // Limit to h1-h3
    return `<h${normalizedLevel}>`;
  });
  
  return html;
}

/**
 * Converts HTML content to OOXML format for export/consistency
 * This creates a proper Word document structure from editor HTML
 */
export async function htmlToOoxml(html: string): Promise<Blob> {
  try {
    // Parse HTML and convert to docx Document structure
    const doc = parseHtmlToDocx(html);
    
    // Generate the .docx file as a Blob
    const blob = await Packer.toBlob(doc);
    
    return blob;
  } catch (error) {
    console.error('Error converting HTML to OOXML:', error);
    throw new Error(`Failed to convert HTML to OOXML: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Parses HTML and creates a docx Document structure
 */
function parseHtmlToDocx(html: string): Document {
  // Check if we're in a browser environment
  if (typeof DOMParser === 'undefined') {
    // Server-side: use a simpler approach or install a server-side HTML parser
    // For now, create a simple document with plain text extraction
    const textContent = html.replace(/<[^>]*>/g, '').trim();
    return new Document({
      sections: [{
        children: [
          new Paragraph({
            children: [new TextRun(textContent || '')],
          }),
        ],
      }],
    });
  }
  
  // Browser-side: use DOM parser
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  
  const children: Paragraph[] = [];
  
  // Process all top-level elements
  const body = doc.body;
  if (!body) {
    return new Document({ sections: [{ children: [] }] });
  }
  
  for (const node of Array.from(body.childNodes)) {
    if (node.nodeType === 1) { // Node.ELEMENT_NODE
      const element = node as HTMLElement;
      const paragraph = elementToParagraph(element);
      if (paragraph) {
        children.push(paragraph);
      }
    } else if (node.nodeType === 3 && node.textContent?.trim()) { // Node.TEXT_NODE
      // Handle standalone text nodes
      children.push(
        new Paragraph({
          children: [new TextRun(node.textContent)],
        })
      );
    }
  }
  
  // If no content, add an empty paragraph
  if (children.length === 0) {
    children.push(new Paragraph({ children: [] }));
  }
  
  return new Document({
    sections: [{ children }],
  });
}

/**
 * Converts an HTML element to a docx Paragraph
 */
function elementToParagraph(element: HTMLElement): Paragraph | null {
  const tagName = element.tagName.toLowerCase();
  
  // Handle headings
  if (tagName.match(/^h[1-6]$/)) {
    const level = parseInt(tagName.charAt(1));
    let headingLevel;
    if (level === 1) {
      headingLevel = HeadingLevel.HEADING_1;
    } else if (level === 2) {
      headingLevel = HeadingLevel.HEADING_2;
    } else {
      headingLevel = HeadingLevel.HEADING_3;
    }
    
    return new Paragraph({
      heading: headingLevel,
      children: extractTextRuns(element),
      alignment: getAlignment(element),
    });
  }
  
  // Handle paragraphs
  if (tagName === 'p') {
    return new Paragraph({
      children: extractTextRuns(element),
      alignment: getAlignment(element),
    });
  }
  
  // Handle lists (convert to paragraphs for now)
  if (tagName === 'li') {
    return new Paragraph({
      children: [
        new TextRun({
          text: '• ',
          bold: true,
        }),
        ...extractTextRuns(element),
      ],
      alignment: getAlignment(element),
    });
  }
  
  // Handle divs and other block elements as paragraphs
  if (['div', 'section', 'article'].includes(tagName)) {
    return new Paragraph({
      children: extractTextRuns(element),
      alignment: getAlignment(element),
    });
  }
  
  // For inline elements, wrap in paragraph
  if (['span', 'strong', 'em', 'u', 's', 'a'].includes(tagName)) {
    return new Paragraph({
      children: extractTextRuns(element),
      alignment: getAlignment(element),
    });
  }
  
  return null;
}

/**
 * Extracts TextRuns from an HTML element, preserving formatting
 */
function extractTextRuns(element: HTMLElement): TextRun[] {
  const runs: TextRun[] = [];
  
  const processNode = (node: Node) => {
    if (node.nodeType === 3) { // Node.TEXT_NODE
      const text = node.textContent;
      if (text && text.trim()) {
        // Get formatting from parent elements
        const parent = node.parentElement;
        if (parent) {
          runs.push(createTextRun(text, parent));
        } else {
          runs.push(new TextRun(text));
        }
      }
    } else if (node.nodeType === 1) { // Node.ELEMENT_NODE
      const el = node as HTMLElement;
      
      // Process text nodes and child elements
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === 3) { // Node.TEXT_NODE
          const text = child.textContent;
          if (text && text.trim()) {
            runs.push(createTextRun(text, el));
          }
        } else if (child.nodeType === 1) { // Node.ELEMENT_NODE
          processNode(child);
        }
      }
    }
  };
  
  processNode(element);
  
  return runs.length > 0 ? runs : [new TextRun(element.textContent || '')];
}

/**
 * Creates a TextRun with formatting based on HTML element styles
 */
function createTextRun(text: string, element: HTMLElement): TextRun {
  const styles: {
    bold?: boolean;
    italics?: boolean;
    underline?: { type: any };
    strike?: boolean;
  } = {};
  
  // Check for bold (strong, b, or bold style)
  if (
    element.tagName.toLowerCase() === 'strong' ||
    element.tagName.toLowerCase() === 'b' ||
    element.style.fontWeight === 'bold' ||
    parseInt(element.style.fontWeight) >= 600
  ) {
    styles.bold = true;
  }
  
  // Check for italic (em, i, or italic style)
  if (
    element.tagName.toLowerCase() === 'em' ||
    element.tagName.toLowerCase() === 'i' ||
    element.style.fontStyle === 'italic'
  ) {
    styles.italics = true;
  }
  
  // Check for underline (u tag or underline style)
  if (
    element.tagName.toLowerCase() === 'u' ||
    element.style.textDecoration?.includes('underline')
  ) {
    styles.underline = { type: UnderlineType.SINGLE };
  }
  
  // Check for strikethrough (s, strike, del, or line-through style)
  if (
    element.tagName.toLowerCase() === 's' ||
    element.tagName.toLowerCase() === 'strike' ||
    element.tagName.toLowerCase() === 'del' ||
    element.style.textDecoration?.includes('line-through')
  ) {
    styles.strike = true;
  }
  
  // Handle links
  if (element.tagName.toLowerCase() === 'a') {
    const href = element.getAttribute('href');
    if (href) {
      // For now, return a text run with link text
      // In a full implementation, you might want to use ExternalHyperlink
      return new TextRun({
        text,
        ...styles,
      });
    }
  }
  
  return new TextRun({
    text,
    ...styles,
  });
}

/**
 * Gets text alignment from HTML element styles
 */
function getAlignment(element: HTMLElement) {
  let textAlign: string | null = null;
  
  // Try to get text-align from inline style
  if (element.style && element.style.textAlign) {
    textAlign = element.style.textAlign;
  } else if (typeof window !== 'undefined' && window.getComputedStyle) {
    // Browser environment: use getComputedStyle
    textAlign = window.getComputedStyle(element).textAlign;
  } else {
    // Server-side: check style attribute directly
    const styleAttr = element.getAttribute('style');
    if (styleAttr) {
      const match = styleAttr.match(/text-align\s*:\s*([^;]+)/i);
      if (match) {
        textAlign = match[1].trim();
      }
    }
  }
  
  if (!textAlign) {
    return undefined;
  }
  
  switch (textAlign.toLowerCase()) {
    case 'left':
      return AlignmentType.LEFT;
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
    case 'justified':
      return AlignmentType.JUSTIFIED;
    default:
      return undefined;
  }
}

/**
 * Checks if clipboard data contains OOXML content from Word
 */
export function hasOoxmlContent(clipboardData: DataTransfer): boolean {
  // Check for Word's OOXML clipboard format
  const html = clipboardData.getData('text/html');
  
  if (!html) {
    return false;
  }
  
  // Word typically includes these markers in its HTML clipboard format
  const wordMarkers = [
    'xmlns:w',
    'xmlns:o',
    'xmlns:m',
    'mso-',
    'Microsoft Word',
    '<!--[if gte mso',
  ];
  
  return wordMarkers.some(marker => html.includes(marker));
}

/**
 * Extracts OOXML data from clipboard if available
 * Word sometimes puts OOXML data in the HTML clipboard format
 */
export function extractOoxmlFromClipboard(clipboardData: DataTransfer): Blob | null {
  try {
    // Check if there's a file item that might be a .docx
    const items = clipboardData.items;
    if (items) {
      for (const item of Array.from(items)) {
        if (
          item.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
          (item.kind === 'file' && item.type.includes('wordprocessingml'))
        ) {
          const file = item.getAsFile();
          if (file) {
            return file;
          }
        }
      }
    }
    
    // Try to extract from HTML clipboard format
    // Word embeds OOXML in the HTML clipboard data, and mammoth can parse this
    const html = clipboardData.getData('text/html');
    if (html && hasOoxmlContent(clipboardData)) {
      // Mammoth can handle Word's HTML clipboard format directly
      // We'll pass it as HTML and mammoth will parse the Word-specific markup
      return new Blob([html], { type: 'text/html' });
    }
    
    return null;
  } catch (error) {
    console.error('Error extracting OOXML from clipboard:', error);
    return null;
  }
}
