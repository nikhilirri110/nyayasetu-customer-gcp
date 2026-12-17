import { describe, expect, it } from 'vitest';
import { attachmentRefs, docToMarkdown, markdownToDoc, notePreview, resolveAttachment, safeFileName } from '@/components/os/notes/markdown';

const round = (md: string) => docToMarkdown(markdownToDoc(md));

describe('notes Markdown round trip', () => {
  it('keeps headings, marks, links and breaks', () => {
    const md = '## Arguments\n\nThe **counter** was *late* and ~~ignored~~, see `s. 5` and [the order](https://tshc.gov.in/x).\\\nNext line\n';
    expect(round(md)).toBe(md);
  });

  it('keeps bullet, numbered, nested and check lists', () => {
    const md = '- one\n- two\n  - nested\n\n3. three\n4. four\n\n- [ ] collect the certified copy\n- [x] file the counter\n';
    expect(round(md)).toBe(md);
    const doc = markdownToDoc('- [x] done');
    expect(doc.content![0]).toEqual({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'done' }] }] }] });
  });

  it('keeps quotes, code and rules', () => {
    const md = '> The court said: no adjournment.\n\n```\nSection 5\n```\n\n---\n';
    expect(round(md)).toBe(md);
  });

  it('references attachments by name and shows them through the resolver', () => {
    const doc = markdownToDoc('Photo of the notice board:\n\n![board](attachment:board.jpg)\n\n[Order copy](attachment:order.pdf)', { resolve: (n) => `https://pb/files/${n}?token=t` });
    expect(doc.content![1]).toEqual({ type: 'image', attrs: { src: 'https://pb/files/board.jpg?token=t', alt: 'board', title: null, attachment: 'board.jpg' } });
    expect(docToMarkdown(doc)).toBe('Photo of the notice board:\n\n![board](attachment:board.jpg)\n\n[Order copy](attachment:order.pdf)\n');
  });

  it('moves an inline image out of its paragraph and never saves a blob URL', () => {
    const doc = markdownToDoc('Before ![x](attachment:x.png) after');
    expect(doc.content!.map((n) => n.type)).toEqual(['paragraph', 'image', 'paragraph']);
    expect(docToMarkdown({ type: 'doc', content: [{ type: 'image', attrs: { src: 'blob:http://x/1', attachment: null } }] })).toBe('');
    expect(docToMarkdown({ type: 'doc', content: [{ type: 'image', attrs: { src: 'blob:http://x/1', attachment: 'a.png' } }] })).toBe('![](attachment:a.png)\n');
  });

  it('escapes text that would read as Markdown', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '1. not a list *really* [x]' }] }] };
    const md = docToMarkdown(doc);
    expect(md).toBe('1\\. not a list \\*really\\* \\[x\\]\n');
    expect(markdownToDoc(md).content![0]).toEqual(doc.content[0]);
  });

  it('keeps spaces outside emphasis', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a ' }, { type: 'text', text: 'bold ', marks: [{ type: 'bold' }] }, { type: 'text', text: 'b' }] }] };
    expect(docToMarkdown(doc)).toBe('a **bold** b\n');
  });

  it('reads an empty note as one empty paragraph', () => {
    expect(markdownToDoc('')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(docToMarkdown(markdownToDoc(''))).toBe('');
  });
});

describe('attachments', () => {
  it('makes file names safe and unique', () => {
    expect(safeFileName('Scan 1 (final).JPG')).toBe('Scan_1_final.jpg');
    expect(safeFileName('image.png', ['image.png', 'image_2.png'])).toBe('image_3.png');
    expect(safeFileName('')).toBe('file');
  });

  it('finds the stored file behind a reference', () => {
    const files = ['board_k3j2h1g9f8.jpg', 'order.pdf'];
    expect(resolveAttachment('order.pdf', files)).toBe('order.pdf');
    expect(resolveAttachment('board.jpg', files)).toBe('board_k3j2h1g9f8.jpg');
    expect(resolveAttachment('missing.png', files)).toBeNull();
  });

  it('lists the references in a note once each', () => {
    expect(attachmentRefs('![a](attachment:a.png) [b](attachment:b.pdf) ![a](attachment:a.png) [c](https://x)')).toEqual(['a.png', 'b.pdf']);
  });

  it('previews a note without Markdown', () => {
    expect(notePreview('## Heard\n\n- [x] **Counter** filed\n![p](attachment:p.png) see [order](attachment:o.pdf)')).toBe('Heard Counter filed see order');
  });
});
