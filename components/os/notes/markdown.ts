// Case notes are stored as Markdown (spec section 7) so the web editor (Tiptap)
// and the phone's editor edit the same thing. Images and files on the note
// record are referenced as `attachment:<filename>`. This module converts
// between Markdown and Tiptap's JSON document, without the editor, so it is
// pure and tested. Markdown in uses marked's lexer (already a dependency).
import { marked, type Token, type Tokens } from 'marked';

export interface PMMark { type: string; attrs?: Record<string, unknown> }
export interface PMNode { type: string; attrs?: Record<string, unknown>; content?: PMNode[]; text?: string; marks?: PMMark[] }

export const ATTACHMENT = 'attachment:';
export const isAttachmentRef = (href?: string | null) => String(href || '').startsWith(ATTACHMENT);
export const attachmentName = (href: string) => {
  const raw = String(href).slice(ATTACHMENT.length);
  try { return decodeURIComponent(raw); } catch { return raw; }
};

/** A file name safe to store and to reference in Markdown ("Scan 1 (final).jpg" -> "Scan_1_final.jpg"), unique among `taken`. */
export function safeFileName(name: string, taken: string[] = []): string {
  const m = String(name || 'file').match(/^(.*?)(\.[A-Za-z0-9]{1,8})?$/)!;
  const base = (m[1] || 'file').normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+|_+$/g, '').slice(0, 80) || 'file';
  const ext = (m[2] || '').toLowerCase();
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  let n = 1;
  let out = `${base}${ext}`;
  while (lower.has(out.toLowerCase())) out = `${base}_${++n}${ext}`;
  return out;
}

/**
 * The stored file a reference points to. PocketBase adds a random suffix when
 * it saves a file ("photo.png" is kept as "photo_k3j2h1g9f8.png"), so an exact
 * name wins and otherwise the name without that suffix.
 */
export function resolveAttachment(ref: string, files: string[] | null | undefined): string | null {
  const list = files || [];
  if (list.includes(ref)) return ref;
  const strip = (f: string) => f.replace(/_[a-z0-9]{10}(\.[^.]+)?$/i, '$1');
  return list.find((f) => strip(f) === ref) || list.find((f) => strip(f).toLowerCase() === ref.toLowerCase()) || null;
}

/** Every attachment the Markdown references, in order, once each. */
export function attachmentRefs(md: string): string[] {
  const out: string[] = [];
  const re = /\]\(\s*<?attachment:([^)>\s]+)>?\s*(?:"[^"]*")?\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md || ''))) {
    const name = attachmentName(`${ATTACHMENT}${m[1]}`);
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

// ── Markdown -> Tiptap JSON ────────────────────────────────────────────────

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENT[e] || e);

export interface ToDocOptions {
  /** The URL to show for an attachment (signed file URL); without it the image keeps the reference. */
  resolve?: (name: string) => string | null | undefined;
}

function inline(tokens: Token[] | undefined, marks: PMMark[], o: ToDocOptions): PMNode[] {
  const out: PMNode[] = [];
  const text = (s: string, m = marks) => { if (s) out.push(m.length ? { type: 'text', text: s, marks: m } : { type: 'text', text: s }); };
  for (const tk of tokens || []) {
    switch (tk.type) {
      case 'text': {
        const t = tk as Tokens.Text;
        if (t.tokens?.length) out.push(...inline(t.tokens, marks, o)); else text(decode(t.text));
        break;
      }
      case 'escape': text(decode((tk as Tokens.Escape).text)); break;
      case 'strong': out.push(...inline((tk as Tokens.Strong).tokens, [...marks, { type: 'bold' }], o)); break;
      case 'em': out.push(...inline((tk as Tokens.Em).tokens, [...marks, { type: 'italic' }], o)); break;
      case 'del': out.push(...inline((tk as Tokens.Del).tokens, [...marks, { type: 'strike' }], o)); break;
      case 'codespan': text(decode((tk as Tokens.Codespan).text), [...marks, { type: 'code' }]); break;
      case 'br': out.push({ type: 'hardBreak' }); break;
      case 'link': {
        const l = tk as Tokens.Link;
        out.push(...inline(l.tokens, [...marks, { type: 'link', attrs: { href: l.href } }], o));
        break;
      }
      case 'image': {
        const im = tk as Tokens.Image;
        const att = isAttachmentRef(im.href) ? attachmentName(im.href) : null;
        const src = att ? (o.resolve?.(att) || im.href) : im.href;
        out.push({ type: 'image', attrs: { src, alt: im.text || null, title: im.title || null, attachment: att } });
        break;
      }
      case 'html': text((tk as Tokens.HTML).text); break;
      default: if ('text' in tk && typeof tk.text === 'string') text(decode(tk.text));
    }
  }
  return out;
}

/** Adjacent text with the same marks is one text node (as the editor keeps it). */
function merge(content: PMNode[]): PMNode[] {
  const out: PMNode[] = [];
  for (const n of content) {
    const prev = out[out.length - 1];
    if (prev && prev.type === 'text' && n.type === 'text' && JSON.stringify(prev.marks || []) === JSON.stringify(n.marks || [])) {
      out[out.length - 1] = { ...prev, text: `${prev.text}${n.text}` };
    } else out.push(n);
  }
  return out;
}

/** Images are blocks in the editor: a paragraph's images move out beside it. */
function paragraphs(raw: PMNode[]): PMNode[] {
  const content = merge(raw);
  const out: PMNode[] = [];
  let run: PMNode[] = [];
  const flush = () => {
    while (run.length && run[0].type === 'hardBreak') run.shift();
    while (run.length && run[run.length - 1].type === 'hardBreak') run.pop();
    if (run.length) out.push({ type: 'paragraph', content: run });
    run = [];
  };
  for (const n of content) {
    if (n.type === 'image') { flush(); out.push(n); } else run.push(n);
  }
  flush();
  return out.length ? out : [{ type: 'paragraph' }];
}

function listItems(items: Tokens.ListItem[], task: boolean, o: ToDocOptions): PMNode[] {
  return items.map((it) => {
    const content: PMNode[] = [];
    for (const tk of it.tokens) {
      if (tk.type === 'checkbox') continue;
      if (tk.type === 'text') content.push(...paragraphs(inline((tk as Tokens.Text).tokens || [{ type: 'text', raw: (tk as Tokens.Text).text, text: (tk as Tokens.Text).text } as Token], [], o)));
      else content.push(...blocks([tk], o));
    }
    if (!content.length || content[0].type !== 'paragraph') content.unshift({ type: 'paragraph' });
    return task ? { type: 'taskItem', attrs: { checked: !!it.checked }, content } : { type: 'listItem', content };
  });
}

function blocks(tokens: Token[], o: ToDocOptions): PMNode[] {
  const out: PMNode[] = [];
  for (const tk of tokens) {
    switch (tk.type) {
      case 'space': break;
      case 'heading': {
        const h = tk as Tokens.Heading;
        const c = merge(inline(h.tokens, [], o).filter((n) => n.type !== 'image'));
        out.push({ type: 'heading', attrs: { level: Math.min(3, h.depth) }, ...(c.length ? { content: c } : {}) });
        break;
      }
      case 'paragraph': out.push(...paragraphs(inline((tk as Tokens.Paragraph).tokens, [], o))); break;
      case 'text': out.push(...paragraphs(inline((tk as Tokens.Text).tokens || [tk], [], o))); break;
      case 'blockquote': {
        const c = blocks((tk as Tokens.Blockquote).tokens, o);
        out.push({ type: 'blockquote', content: c.length ? c : [{ type: 'paragraph' }] });
        break;
      }
      case 'code': {
        const c = tk as Tokens.Code;
        out.push({ type: 'codeBlock', attrs: { language: c.lang || null }, ...(c.text ? { content: [{ type: 'text', text: c.text }] } : {}) });
        break;
      }
      case 'hr': out.push({ type: 'horizontalRule' }); break;
      case 'list': {
        const l = tk as Tokens.List;
        const task = l.items.length > 0 && l.items.every((i) => i.task);
        if (task) out.push({ type: 'taskList', content: listItems(l.items, true, o) });
        else if (l.ordered) out.push({ type: 'orderedList', attrs: { start: Number(l.start) || 1 }, content: listItems(l.items, false, o) });
        else out.push({ type: 'bulletList', content: listItems(l.items, false, o) });
        break;
      }
      case 'table': {
        // Tables are not part of notes: each row becomes a line of text.
        const t = tk as Tokens.Table;
        const row = (cells: Tokens.TableCell[]) => cells.map((c) => c.text).join(' | ');
        for (const r of [t.header, ...t.rows]) out.push({ type: 'paragraph', content: [{ type: 'text', text: decode(row(r)) }] });
        break;
      }
      case 'html': {
        const s = (tk as Tokens.HTML).text.trim();
        if (s) out.push({ type: 'paragraph', content: [{ type: 'text', text: s }] });
        break;
      }
      default: if ('text' in tk && typeof tk.text === 'string' && tk.text.trim()) out.push({ type: 'paragraph', content: [{ type: 'text', text: decode(tk.text) }] });
    }
  }
  return out;
}

export function markdownToDoc(md: string, o: ToDocOptions = {}): PMNode {
  const content = blocks(marked.lexer(String(md || ''), { gfm: true }), o);
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

// ── Tiptap JSON -> Markdown ────────────────────────────────────────────────

const escText = (s: string) => s.replace(/([\\`*_[\]<>~|])/g, '\\$1');
const escLineStart = (s: string) => s
  .replace(/^(\s*)(\d+)([.)]\s)/, (_m, sp: string, d: string, mk: string) => `${sp}${d}\\${mk}`)
  .replace(/^(\s*)(#{1,6}\s|>|[-+]\s)/, (_m, sp: string, mk: string) => `${sp}\\${mk}`);
const dest = (href: string) => (/[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, '')}>` : href);

const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'code'];
const OPEN: Record<string, string> = { bold: '**', italic: '*', strike: '~~', code: '`' };

function imageMd(n: PMNode): string {
  const a = n.attrs || {};
  const href = a.attachment ? `${ATTACHMENT}${a.attachment}` : String(a.src || '');
  if (!href || href.startsWith('blob:') || href.startsWith('data:')) return '';
  const alt = escText(String(a.alt || ''));
  return `![${alt}](${dest(href)}${a.title ? ` "${String(a.title).replace(/"/g, '')}"` : ''})`;
}

function inlineMd(nodes: PMNode[] | undefined): string {
  let out = '';
  const list = nodes || [];
  let i = 0;
  while (i < list.length) {
    const n = list[i];
    if (n.type === 'hardBreak') { out += '\\\n'; i++; continue; }
    if (n.type === 'image') { out += imageMd(n); i++; continue; }
    if (n.type !== 'text') { out += inlineMd(n.content); i++; continue; }
    const link = n.marks?.find((m) => m.type === 'link');
    if (link) {
      // A run of text sharing the same link becomes one [label](href).
      const href = String(link.attrs?.href || '');
      const run: PMNode[] = [];
      while (i < list.length && list[i].type === 'text' && list[i].marks?.some((m) => m.type === 'link' && m.attrs?.href === href)) {
        const t = list[i];
        run.push({ ...t, marks: t.marks!.filter((m) => m.type !== 'link') });
        i++;
      }
      out += `[${inlineMd(run)}](${dest(href)})`;
      continue;
    }
    const marks = (n.marks || []).filter((m) => OPEN[m.type]).sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
    const code = marks.some((m) => m.type === 'code');
    let s = code ? String(n.text || '').replace(/`/g, "'") : escText(String(n.text || ''));
    // Markdown emphasis cannot start or end on a space: keep spaces outside.
    const lead = s.match(/^\s*/)![0], trail = s.slice(lead.length).match(/\s*$/)![0];
    const core = s.slice(lead.length, s.length - trail.length);
    if (core && marks.length) {
      const open = marks.map((m) => OPEN[m.type]).join('');
      const close = marks.map((m) => OPEN[m.type]).reverse().join('');
      s = `${lead}${open}${core}${close}${trail}`;
    }
    out += s;
    i++;
  }
  return out;
}

const indent = (s: string, pad: string) => s.split('\n').map((l, i) => (i === 0 || !l ? l : pad + l)).join('\n');

function blockMd(n: PMNode): string {
  switch (n.type) {
    case 'paragraph': return escLineStart(inlineMd(n.content));
    case 'heading': return `${'#'.repeat(Math.min(6, Number(n.attrs?.level) || 1))} ${inlineMd(n.content)}`;
    case 'blockquote': return (n.content || []).map(blockMd).join('\n\n').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
    case 'codeBlock': {
      const text = (n.content || []).map((c) => c.text || '').join('');
      const fence = text.includes('```') ? '~~~' : '```';
      return `${fence}${n.attrs?.language || ''}\n${text}\n${fence}`;
    }
    case 'horizontalRule': return '---';
    case 'image': return imageMd(n);
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const start = Number(n.attrs?.start) || 1;
      return (n.content || []).map((item, idx) => {
        const marker = n.type === 'orderedList' ? `${start + idx}.` : '-';
        const box = item.type === 'taskItem' ? `[${item.attrs?.checked ? 'x' : ' '}] ` : '';
        // Tight items: a nested list follows its line directly.
        const parts = (item.content || []).map((c) => ({ c, md: blockMd(c) })).filter((p) => p.md !== '');
        const body = parts.map((p, k) => (k === 0 ? '' : /List$/.test(p.c.type) ? '\n' : '\n\n') + p.md).join('');
        return `${marker} ${box}${indent(body, ' '.repeat(marker.length + 1))}`;
      }).join('\n');
    }
    default: return n.content ? (n.content.some((c) => c.type === 'text') ? inlineMd(n.content) : n.content.map(blockMd).join('\n\n')) : '';
  }
}

export function docToMarkdown(doc: PMNode | null | undefined): string {
  const parts = (doc?.content || []).map(blockMd);
  // Drop empty paragraphs at the ends; keep one blank line between blocks.
  while (parts.length && parts[parts.length - 1] === '') parts.pop();
  while (parts.length && parts[0] === '') parts.shift();
  return parts.filter((p, i) => p !== '' || parts[i - 1] !== '').join('\n\n').replace(/\n{3,}/g, '\n\n') + (parts.length ? '\n' : '');
}

/** A one-line preview of a note body for lists (no Markdown syntax). */
export function notePreview(md: string, max = 160): string {
  const s = String(md || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-+*]|\d+[.)])\s+(\[[ xX]\]\s+)?/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\\(.)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}
