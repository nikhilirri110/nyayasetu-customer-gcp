// (server-only) The advocate's case notes (round 2 spec 7): many per matter,
// Markdown with attachments on the same record, so web and phone edit one
// thing. A Markdown body points at its files as `attachment:<filename>`
// (for example `![Order](attachment:order.jpg)`); PocketBase stores each file
// under a new name (order_k3j9x0aa1b.jpg), so after an upload the body's
// references are rewritten to the stored names. Deleting is soft: deleted_at
// hides the note (the read rule) and the record and files are kept.
import type PocketBase from 'pocketbase';
import { HttpError } from './server';
import { isSourceFile, MAX_SOURCE_BYTES, SOURCE_TYPES_LABEL } from './file-types';
import { addEvent, editEvent, findEvent } from './journey';
import type { MatterNoteRecord } from './types';

import { NOTE_KINDS } from './round2-wire';

export { NOTE_KINDS };
export type NoteKind = (typeof NOTE_KINDS)[number];
export const MAX_NOTE_CHARS = 200_000;
export const MAX_NOTE_FILES = 100;
/** Dictation kept beside a hearing note (spec 6: "saved as text and the audio kept"). */
export const AUDIO_FILE = /\.(webm|weba|wav|mp3|m4a|mp4|aac|ogg|oga|opus|flac|amr|3gp)$/i;

/** Every `attachment:<name>` the Markdown refers to (decoded). */
export function attachmentRefs(md: string): string[] {
  const out = new Set<string>();
  for (const m of String(md || '').matchAll(/attachment:([^\s)"'<>\]]+)/g)) {
    try { out.add(decodeURIComponent(m[1])); } catch { out.add(m[1]); }
  }
  return [...out];
}

/** Point `attachment:<uploaded name>` (as typed, or URL-encoded) at the stored names. */
export function rewriteAttachmentRefs(md: string, map: Map<string, string>): string {
  if (!map.size) return md;
  return String(md || '').replace(/attachment:([^\s)"'<>\]]+)/g, (all, raw: string) => {
    let name = raw;
    try { name = decodeURIComponent(raw); } catch { /* as typed */ }
    const stored = map.get(name) || map.get(raw);
    return stored ? `attachment:${stored}` : all;
  });
}

/**
 * The stored name of each uploaded file: PocketBase appends new files in
 * upload order and keeps the name's stem (sanitised) before a random suffix.
 */
export function storedNames(before: string[], after: string[], uploaded: string[]): { name: string; stored: string }[] {
  const fresh = after.filter((n) => !before.includes(n));
  const stem = (n: string) => n.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const used = new Set<string>();
  return uploaded.map((name, i) => {
    const byOrder = fresh[i];
    const pick = byOrder && !used.has(byOrder) && (byOrder === name || byOrder.toLowerCase().startsWith(stem(name).slice(0, 20))) ? byOrder
      : fresh.find((f) => !used.has(f) && (f === name || f.toLowerCase().startsWith(stem(name).slice(0, 20)))) || byOrder || name;
    used.add(pick);
    return { name, stored: pick };
  });
}

/** Files a note may carry: what the matter accepts, same size limit; audio only where `audio` allows it. */
export function checkFiles(files: File[], opts: { audio?: boolean } = {}) {
  for (const f of files) {
    if (!(isSourceFile(f.name) || (opts.audio && AUDIO_FILE.test(f.name)))) throw new HttpError(400, `${f.name}: unsupported type. Use ${SOURCE_TYPES_LABEL}`);
    if (f.size > MAX_SOURCE_BYTES) throw new HttpError(400, `${f.name}: over 50 MB`);
  }
}

export const formFiles = (form: FormData, field: string) => form.getAll(field).filter((f): f is File => typeof f !== 'string' && typeof (f as any)?.arrayBuffer === 'function');

export interface NewNote {
  firm: string; matter: string; author: string; kind: NoteKind; title?: string; body: string;
  files?: File[]; pinned?: boolean; hearing?: string; held_on?: string; outcomes?: string[]; next_date?: string; hearing_note?: string;
}

const titleFrom = (body: string, kind: NoteKind) => {
  const first = String(body || '').split('\n').map((l) => l.replace(/^[#>*\-\s\d.[\]x]+/i, '').replace(/[*_`]/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim()).find(Boolean);
  return (first || (kind === 'idea' ? 'Ideas for the case' : kind === 'hearing' ? 'Hearing note' : 'Note')).slice(0, 120);
};

/** Create a note with its files; the body's attachment references follow the stored names. */
export async function createNote(pb: PocketBase, n: NewNote): Promise<{ note: MatterNoteRecord; files: { name: string; stored: string }[] }> {
  if (n.body.length > MAX_NOTE_CHARS) throw new HttpError(400, 'The note is too long');
  const files = n.files || [];
  if (files.length > MAX_NOTE_FILES) throw new HttpError(400, `At most ${MAX_NOTE_FILES} files on a note`);
  const form = new FormData();
  const fields: Record<string, string> = {
    firm: n.firm, matter: n.matter, author: n.author, updated_by: n.author, kind: n.kind, title: (n.title || titleFrom(n.body, n.kind)).slice(0, 300), body: n.body,
    pinned: n.pinned ? 'true' : 'false', hearing: n.hearing || '', held_on: n.held_on || '', next_date: n.next_date || '', outcomes: JSON.stringify(n.outcomes || []), hearing_note: n.hearing_note || '',
  };
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const f of files) form.append('files', f, f.name);
  let note = await pb.collection('matter_notes').create<MatterNoteRecord>(form);
  const map = storedNames([], arrOf(note.files), files.map((f) => f.name));
  const body = rewriteAttachmentRefs(n.body, new Map(map.map((x) => [x.name, x.stored])));
  if (body !== n.body) note = await pb.collection('matter_notes').update<MatterNoteRecord>(note.id, { body });
  return { note, files: map };
}

const arrOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);

/** Add and remove files on a note, and set its body (references rewritten to the stored names). */
export async function updateNote(pb: PocketBase, note: MatterNoteRecord, by: string, change: { title?: string; body?: string; add?: File[]; remove?: string[] }): Promise<{ note: MatterNoteRecord; files: { name: string; stored: string }[] }> {
  const add = change.add || [];
  const remove = (change.remove || []).filter((x) => arrOf(note.files).includes(x));
  if (arrOf(note.files).length - remove.length + add.length > MAX_NOTE_FILES) throw new HttpError(400, `At most ${MAX_NOTE_FILES} files on a note`);
  if (change.body !== undefined && change.body.length > MAX_NOTE_CHARS) throw new HttpError(400, 'The note is too long');
  const form = new FormData();
  form.append('updated_by', by);
  if (change.title !== undefined) form.append('title', change.title.slice(0, 300));
  if (change.body !== undefined) form.append('body', change.body);
  for (const r of remove) form.append('files-', r);
  for (const f of add) form.append('files+', f, f.name);
  const before = arrOf(note.files).filter((x) => !remove.includes(x));
  let next = await pb.collection('matter_notes').update<MatterNoteRecord>(note.id, form);
  const map = storedNames(before, arrOf(next.files), add.map((f) => f.name));
  const body = change.body ?? next.body;
  const rewritten = rewriteAttachmentRefs(body, new Map(map.map((x) => [x.name, x.stored])));
  if (rewritten !== next.body) next = await pb.collection('matter_notes').update<MatterNoteRecord>(note.id, { body: rewritten });
  return { note: next, files: map };
}

/** A pinned note is on the case journey; unpinned or deleted, its event is dismissed (kept, with history). */
export async function syncNoteEvent(pb: PocketBase, note: MatterNoteRecord, by: string, on: boolean) {
  const key = `note:${note.id}`;
  const cur = await findEvent(pb, note.matter, key);
  if (on) {
    if (!cur) {
      await addEvent(pb, {
        firm: note.firm, matter: note.matter, date: String(note.held_on || note.created || new Date().toISOString()), kind: 'note',
        title: note.title || 'Note', detail: plainText(note.body).slice(0, 300), source: 'lawyer', status: 'confirmed', actor: by, refs: { note: note.id }, dedupe: key,
      });
    } else if (cur.status !== 'confirmed' || cur.title !== (note.title || 'Note')) {
      await editEvent(pb, cur, { status: 'confirmed', title: note.title || 'Note', detail: plainText(note.body).slice(0, 300) }, by);
    }
  } else if (cur && cur.status !== 'dismissed') {
    await editEvent(pb, cur, { status: 'dismissed' }, by);
  }
}

/** Markdown as plain text for a one-line detail (attachments by name). */
export function plainText(md: string): string {
  return String(md || '')
    .replace(/!?\[([^\]]*)\]\(attachment:[^)]*\)/g, (_m, alt) => (alt ? `[${alt}]` : '[attachment]'))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\s]+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/^\s*[-*]\s+\[[ x]\]\s*/gim, '')
    .replace(/\s+/g, ' ')
    .trim();
}
