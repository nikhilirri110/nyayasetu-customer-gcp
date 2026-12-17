'use client';
// Office host adapters for the Nyaya Setu task panes.
// Each pane talks to a small interface (DocAdapter / MailAdapter) with two
// implementations: the real Office.js host, and a Preview adapter that runs in
// an ordinary browser tab over the text of a real matter source, so every
// flow can be exercised without Word or Outlook.
import * as React from 'react';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const Office: any;
declare const Word: any;

export type HostKind = 'word' | 'outlook';
export type Mode = 'loading' | 'office' | 'preview';

// ── Office.js bootstrap ────────────────────────────────────────────────────
// office.js replaces history.pushState/replaceState with null in some hosts,
// which breaks the Next router. Capture them before it loads; restore after.
const savedHistory = typeof window !== 'undefined'
  ? { push: window.history.pushState, replace: window.history.replaceState }
  : null;

export function restoreHistory() {
  if (!savedHistory) return;
  if (typeof window.history.pushState !== 'function') window.history.pushState = savedHistory.push;
  if (typeof window.history.replaceState !== 'function') window.history.replaceState = savedHistory.replace;
}

export const OFFICE_JS = 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js';

export function forcedPreview() {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('preview') === '1';
}

/** Resolve whether we are inside Office. Call after office.js has loaded (or failed). */
export function detectOffice(timeoutMs = 1500): Promise<'office' | 'preview'> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (m: 'office' | 'preview') => { if (!done) { done = true; restoreHistory(); resolve(m); } };
    setTimeout(() => finish(typeof Office !== 'undefined' && Office?.context?.host ? 'office' : 'preview'), timeoutMs);
    if (typeof Office === 'undefined' || !Office?.onReady) return finish('preview');
    try {
      Office.onReady((info: any) => finish(info?.host ? 'office' : 'preview'));
    } catch {
      finish('preview');
    }
  });
}

export function openExternal(url: string) {
  try {
    if (typeof Office !== 'undefined' && Office?.context?.ui?.openBrowserWindow) {
      Office.context.ui.openBrowserWindow(url);
      return;
    }
  } catch { /* fall through */ }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function supports(set: string, version: string) {
  try { return typeof Office !== 'undefined' && !!Office?.context?.requirements?.isSetSupported(set, version); } catch { return false; }
}

// ── Text anchoring shared by both adapters ────────────────────────────────
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Find a quote in text, tolerant of whitespace differences. */
export function locate(hay: string, needle: string): { start: number; end: number } | null {
  const n = needle.trim();
  if (!n) return null;
  const exact = hay.indexOf(n);
  if (exact >= 0) return { start: exact, end: exact + n.length };
  const words = n.split(/\s+/).filter(Boolean).map((w) => escRe(w.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')).replace(/'/g, "['‘’]").replace(/"/g, '["“”]'));
  if (!words.length) return null;
  try {
    const m = new RegExp(words.join('\\s+'), 'i').exec(hay);
    if (m) return { start: m.index, end: m.index + m[0].length };
  } catch { /* pathological input */ }
  // Fall back to the opening words (the model may have trimmed the tail).
  if (words.length > 10) {
    const m = new RegExp(words.slice(0, 10).join('\\s+'), 'i').exec(hay);
    if (m) return { start: m.index, end: m.index + m[0].length };
  }
  return null;
}

/** Word search accepts ≤255 chars within one paragraph; build head/tail probes. */
function probes(quote: string) {
  const lines = quote.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!lines.length) return null;
  const clip = (s: string, fromEnd = false) => {
    if (s.length <= 200) return s;
    if (fromEnd) { const t = s.slice(-200); const i = t.indexOf(' '); return i > 0 && i < 40 ? t.slice(i + 1) : t; }
    const t = s.slice(0, 200); const i = t.lastIndexOf(' '); return i > 120 ? t.slice(0, i) : t;
  };
  const first = lines[0];
  const last = lines[lines.length - 1];
  const head = clip(first);
  const tail = lines.length > 1 ? clip(last, true) : first.length > 200 ? clip(first, true) : null;
  return { head, tail, short: first.split(' ').slice(0, 8).join(' ') };
}

const wordEsc = (s: string) => s.replace(/\^/g, '^^');

// ── Word ───────────────────────────────────────────────────────────────────
export interface DocAdapter {
  kind: 'office' | 'preview';
  title(): Promise<string>;
  text(): Promise<string>;
  selection(): Promise<string>;
  /** Select the quote in the document. */
  reveal(quote: string): Promise<boolean>;
  comment(quote: string, text: string): Promise<boolean>;
  /** Replace `find` with `replace` as a tracked change. */
  replace(find: string, replace: string): Promise<boolean>;
  insert(text: string): Promise<void>;
  file(): Promise<File>;
  capabilities: { comments: boolean; tracking: boolean };
}

async function wordFind(ctx: any, quote: string): Promise<any | null> {
  const p = probes(quote);
  if (!p) return null;
  const body = ctx.document.body;
  const opts = { matchCase: false, ignoreSpace: true };
  const head = body.search(wordEsc(p.head), opts);
  head.load('items');
  const tail = p.tail ? body.search(wordEsc(p.tail), opts) : null;
  tail?.load('items');
  await ctx.sync();
  let start = head.items[0];
  if (!start) {
    const short = body.search(wordEsc(p.short), opts);
    short.load('items');
    await ctx.sync();
    start = short.items[0];
    if (!start) return null;
  }
  if (tail?.items?.length) {
    // The first tail occurrence after the head.
    for (const t of tail.items) {
      const cmp = start.compareLocationWith(t);
      await ctx.sync();
      if (cmp.value === 'Before' || cmp.value === 'AdjacentBefore' || cmp.value === 'OverlapsBefore' || cmp.value === 'Equal' || cmp.value === 'InsideStart' || cmp.value === 'ContainsStart') {
        return start.expandTo(t);
      }
    }
  }
  return start;
}

function fileTitleFromUrl(url: string) {
  const base = decodeURIComponent((url || '').split(/[\\/]/).pop() || '').replace(/\?.*$/, '');
  return base || 'Untitled document.docx';
}

async function readText(ctx: any, target: any): Promise<string> {
  if (supports('WordApi', '1.4') && typeof target.getReviewedText === 'function') {
    try {
      const r = target.getReviewedText('Current');
      await ctx.sync();
      return String(r.value || '').replace(/\r\n?/g, '\n');
    } catch { /* fall back to .text */ }
  }
  target.load('text');
  await ctx.sync();
  return String(target.text || '').replace(/\r\n?/g, '\n');
}

export function officeWord(): DocAdapter {
  const comments = supports('WordApi', '1.4');
  return {
    kind: 'office',
    capabilities: { comments, tracking: comments },
    async title() { return fileTitleFromUrl(Office.context.document.url).replace(/\.(docx?|dotx?)$/i, ''); },
    // With tracked changes present, read the document as it reads with them
    // accepted (WordApi 1.4); plain .text would include deleted runs.
    text() {
      return Word.run(async (ctx: any) => readText(ctx, ctx.document.body));
    },
    selection() {
      return Word.run(async (ctx: any) => readText(ctx, ctx.document.getSelection()));
    },
    reveal(quote) {
      return Word.run(async (ctx: any) => { const r = await wordFind(ctx, quote); if (!r) return false; r.select(); await ctx.sync(); return true; });
    },
    comment(quote, text) {
      return Word.run(async (ctx: any) => {
        const r = await wordFind(ctx, quote);
        if (!r) return false;
        r.insertComment(text);
        r.select();
        await ctx.sync();
        return true;
      });
    },
    replace(find, replace) {
      return Word.run(async (ctx: any) => {
        if (comments) ctx.document.changeTrackingMode = Word.ChangeTrackingMode.trackAll;
        const r = await wordFind(ctx, find);
        if (!r) return false;
        if (replace) r.insertText(replace, 'Replace'); else r.delete();
        await ctx.sync();
        return true;
      });
    },
    insert(text) {
      return Word.run(async (ctx: any) => {
        const s = ctx.document.getSelection();
        s.load('isEmpty');
        await ctx.sync();
        const r = s.insertText(text, s.isEmpty ? 'Replace' : 'After');
        r.select('End');
        await ctx.sync();
      });
    },
    file() {
      return new Promise<File>((resolve, reject) => {
        Office.context.document.getFileAsync(Office.FileType.Compressed, { sliceSize: 4 * 1024 * 1024 }, (res: any) => {
          if (res.status !== Office.AsyncResultStatus.Succeeded) return reject(new Error(res.error?.message || 'Word could not export this document'));
          const f = res.value;
          const parts: Uint8Array[] = [];
          const next = (i: number) => {
            if (i >= f.sliceCount) {
              f.closeAsync();
              const name = fileTitleFromUrl(Office.context.document.url);
              return resolve(new File(parts as BlobPart[], /\.docx$/i.test(name) ? name : `${name.replace(/\.[^.]+$/, '')}.docx`, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
            }
            f.getSliceAsync(i, (s: any) => {
              if (s.status !== Office.AsyncResultStatus.Succeeded) { f.closeAsync(); return reject(new Error('Word could not read the file')); }
              parts.push(new Uint8Array(s.value.data));
              next(i + 1);
            });
          };
          next(0);
        });
      });
    },
  };
}

// ── Preview document (in-memory, rendered by <PreviewDocument/>) ───────────
export interface PreviewEdit { id: number; start: number; end: number; insert: string }
export interface PreviewComment { id: number; start: number; end: number; text: string }
export interface PreviewState {
  title: string;
  text: string;
  source?: string;
  sources: { id: string; title: string }[];
  edits: PreviewEdit[];
  comments: PreviewComment[];
  highlight: { start: number; end: number } | null;
  selectionText: string;
  cursor: number | null;
  status: 'empty' | 'loading' | 'ready' | 'error';
  error?: string;
}

type Listener = () => void;
export function createPreviewStore(initial?: Partial<PreviewState>) {
  let state: PreviewState = { title: '', text: '', sources: [], edits: [], comments: [], highlight: null, selectionText: '', cursor: null, status: 'empty', ...initial };
  const ls = new Set<Listener>();
  let seq = 1;
  const set = (patch: Partial<PreviewState>) => { state = { ...state, ...patch }; ls.forEach((l) => l()); };
  const store = {
    get: () => state,
    set,
    subscribe(l: Listener) { ls.add(l); return () => { ls.delete(l); }; },
    nextId: () => seq++,
  };
  return store;
}
export type PreviewStore = ReturnType<typeof createPreviewStore>;

export function usePreview(store: PreviewStore) {
  return React.useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** The document as it reads with tracked changes accepted (for re-reading). */
function acceptedText(s: PreviewState) {
  let out = s.text;
  for (const e of [...s.edits].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.insert + out.slice(e.end);
  return out;
}

export function previewWord(store: PreviewStore): DocAdapter {
  const wait = () => new Promise((r) => setTimeout(r, 120));
  return {
    kind: 'preview',
    capabilities: { comments: true, tracking: true },
    async title() { return store.get().title || 'Preview document'; },
    async text() { return acceptedText(store.get()); },
    async selection() { return store.get().selectionText; },
    async reveal(quote) {
      await wait();
      const hit = locate(store.get().text, quote);
      store.set({ highlight: hit });
      return !!hit;
    },
    async comment(quote, text) {
      await wait();
      const hit = locate(store.get().text, quote);
      if (!hit) return false;
      store.set({ comments: [...store.get().comments, { id: store.nextId(), ...hit, text }], highlight: hit });
      return true;
    },
    async replace(find, replace) {
      await wait();
      const s = store.get();
      const hit = locate(s.text, find);
      if (!hit) return false;
      if (s.edits.some((e) => e.start < hit.end && hit.start < e.end)) return true; // already changed
      store.set({ edits: [...s.edits, { id: store.nextId(), ...hit, insert: replace }], highlight: null });
      return true;
    },
    async insert(text) {
      const s = store.get();
      const at = s.cursor ?? s.highlight?.end ?? s.text.length;
      store.set({ edits: [...s.edits, { id: store.nextId(), start: at, end: at, insert: text }] });
    },
    async file() {
      const s = store.get();
      return new File([acceptedText(s)], `${(s.title || 'document').slice(0, 80).replace(/[\\/:*?"<>|]+/g, ' ')}.txt`, { type: 'text/plain' });
    },
  };
}

// ── Outlook ─────────────────────────────────────────────────────────────────
export interface MailAttachment { id: string; name: string; size: number; contentType: string }
export interface MailItem {
  mode: 'read' | 'compose';
  from: string;
  fromEmail: string;
  to: string[];
  cc: string[];
  subject: string;
  date: string;
  body: string;
  attachments: MailAttachment[];
}
export interface MailAdapter {
  kind: 'office' | 'preview';
  read(): Promise<MailItem>;
  attachment(a: MailAttachment): Promise<File | null>;
  openReply(text: string): Promise<void>;
  setBody(text: string): Promise<void>;
  onItemChanged(cb: () => void): () => void;
  capabilities: { attachments: boolean };
}

export function toHtml(text: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return text.trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

const asyncCall = <T,>(fn: (cb: (r: any) => void) => void) => new Promise<T>((resolve, reject) => {
  fn((r: any) => (r.status === Office.AsyncResultStatus.Succeeded ? resolve(r.value) : reject(new Error(r.error?.message || 'Outlook could not complete that'))));
});

const addr = (a: any) => (a ? (a.displayName && a.emailAddress ? `${a.displayName} <${a.emailAddress}>` : a.emailAddress || a.displayName || '') : '');

export function officeMail(): MailAdapter {
  return {
    kind: 'office',
    capabilities: { attachments: supports('Mailbox', '1.8') },
    async read() {
      const item = Office.context.mailbox.item;
      const compose = typeof item.subject !== 'string';
      const body = await asyncCall<string>((cb) => item.body.getAsync(Office.CoercionType.Text, cb));
      if (compose) {
        const subject = await asyncCall<string>((cb) => item.subject.getAsync(cb)).catch(() => '');
        const to = await asyncCall<any[]>((cb) => item.to.getAsync(cb)).catch(() => []);
        return { mode: 'compose', from: '', fromEmail: '', to: to.map(addr), cc: [], subject, date: '', body, attachments: [] };
      }
      return {
        mode: 'read',
        from: item.from?.displayName || item.from?.emailAddress || '',
        fromEmail: item.from?.emailAddress || '',
        to: (item.to || []).map(addr),
        cc: (item.cc || []).map(addr),
        subject: item.subject || '',
        date: item.dateTimeCreated ? new Date(item.dateTimeCreated).toISOString() : '',
        body,
        attachments: (item.attachments || []).filter((a: any) => !a.isInline && a.attachmentType === 'file')
          .map((a: any) => ({ id: a.id, name: a.name, size: a.size, contentType: a.contentType || '' })),
      };
    },
    async attachment(a) {
      const item = Office.context.mailbox.item;
      if (!item.getAttachmentContentAsync) return null;
      const v = await asyncCall<any>((cb) => item.getAttachmentContentAsync(a.id, cb));
      if (v.format !== 'base64') return null;
      const bin = atob(v.content);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new File([bytes], a.name, { type: a.contentType || 'application/octet-stream' });
    },
    async openReply(text) {
      Office.context.mailbox.item.displayReplyForm(toHtml(text));
    },
    async setBody(text) {
      await asyncCall((cb) => Office.context.mailbox.item.body.setAsync(toHtml(text), { coercionType: Office.CoercionType.Html }, cb));
    },
    onItemChanged(cb) {
      try { Office.context.mailbox.addHandlerAsync(Office.EventType.ItemChanged, cb); } catch { /* not pinnable */ }
      return () => { try { Office.context.mailbox.removeHandlerAsync(Office.EventType.ItemChanged); } catch { /* ignore */ } };
    },
  };
}

export interface PreviewMailState {
  mode: 'read' | 'compose';
  item: MailItem | null;
  draft: string;
  reply: string | null;
  status: 'empty' | 'loading' | 'ready' | 'error';
  error?: string;
}
export function createMailStore() {
  let state: PreviewMailState = { mode: 'read', item: null, draft: '', reply: null, status: 'empty' };
  const ls = new Set<Listener>();
  return {
    get: () => state,
    set(patch: Partial<PreviewMailState>) { state = { ...state, ...patch }; ls.forEach((l) => l()); },
    subscribe(l: Listener) { ls.add(l); return () => { ls.delete(l); }; },
  };
}
export type MailStore = ReturnType<typeof createMailStore>;
export function useMailPreview(store: MailStore) {
  return React.useSyncExternalStore(store.subscribe, store.get, store.get);
}

export function previewMail(store: MailStore): MailAdapter {
  const listeners = new Set<() => void>();
  let lastMode = store.get().mode;
  store.subscribe(() => { if (store.get().mode !== lastMode) { lastMode = store.get().mode; listeners.forEach((l) => l()); } });
  return {
    kind: 'preview',
    capabilities: { attachments: false },
    async read() {
      const s = store.get();
      if (!s.item) throw new Error('No sample email loaded');
      return s.mode === 'compose'
        ? { ...s.item, mode: 'compose', from: '', fromEmail: '', subject: `Re: ${s.item.subject}`, body: s.draft, attachments: [] }
        : s.item;
    },
    async attachment() { return null; },
    async openReply(text) { store.set({ reply: text }); },
    async setBody(text) { store.set({ draft: text }); },
    onItemChanged(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
}
