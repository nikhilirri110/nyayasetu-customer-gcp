/**
 * Put a vault document's ORIGINAL bytes on disk in the run workspace.
 *
 * `case/` (see case-workspace.ts) holds extracted TEXT, which is right for
 * grepping a whole case but useless when the agent needs the real file — running
 * pdftotext over a page range, unzipping a .docx, reading a spreadsheet with
 * python. This module is the other half: `case/files/<name>` holds the actual
 * bytes.
 *
 * Everything here streams. The worker runs at 1GiB with /tmp backed by RAM on
 * Cloud Run, so buffering a large original into memory is what produced the
 * "worker instance terminated before completion" failures documented in
 * message-attachments.ts — a whole class of bug this module must not reintroduce.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type PocketBase from 'pocketbase';
import { config } from '../config.js';

/** Workspace-relative directory holding original document bytes. */
export const FILES_DIR = 'case/files';

const MAX_NAME_LENGTH = 100;

/**
 * A filesystem-safe version of a document name that cannot escape its directory.
 * Path separators, `..`, and anything non-alphanumeric collapse to `-`; the
 * extension is preserved so file-type detection and downstream tools still work.
 */
export function safeFileName(name: string, fallback = 'document'): string {
  const raw = String(name ?? '');
  const extMatch = raw.match(/\.([a-z0-9]{1,8})$/i);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
  const stem = ext ? raw.slice(0, -ext.length) : raw;

  const cleaned = stem
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_NAME_LENGTH - ext.length);

  return `${cleaned || fallback}${ext}`;
}

/** `a.pdf` → `a-2.pdf` when `a.pdf` is already taken. Does not mutate `taken`. */
export function uniqueFileName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const extMatch = name.match(/\.([a-z0-9]{1,8})$/i);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${stem}-${n}${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${stem}-${Date.now()}${ext}`;
}

/**
 * Download URL for a document's blob, signed with a short-lived file token so
 * protected vault files can be fetched. Returns null when the record has no blob.
 */
export async function signedFileUrl(pb: PocketBase, doc: any): Promise<string | null> {
  const filename = typeof doc?.file === 'string' ? doc.file : doc?.file?.filename || doc?.file?.name;
  if (!filename) return null;
  const base = `${config.pocketbaseUrl}/api/files/documents/${doc.id}/${filename}`;
  try {
    const token = await pb.files.getToken();
    return token ? `${base}?token=${token}` : base;
  } catch {
    return base;
  }
}

export type StageResult =
  | { ok: true; path: string; bytes: number; fileName: string }
  | { ok: false; reason: string };

/**
 * Stream one document's original bytes into `dir`, which must be the absolute
 * path of the workspace's `case/files` directory.
 *
 * `taken` is the set of filenames already written to `dir`; a successful call
 * adds to it. `remainingBytes` is the caller's budget — the download is aborted
 * mid-stream and the partial file removed if it would exceed it, so a single
 * mis-sized document cannot fill the container's RAM-backed disk.
 */
export async function stageDocument(
  pb: PocketBase,
  doc: any,
  opts: { dir: string; taken: Set<string>; remainingBytes: number },
): Promise<StageResult> {
  const { dir, taken, remainingBytes } = opts;

  if (remainingBytes <= 0) return { ok: false, reason: 'workspace byte budget exhausted' };

  const url = await signedFileUrl(pb, doc);
  if (!url) return { ok: false, reason: 'this record has no file attached' };

  const fileName = uniqueFileName(safeFileName(doc.name || `document-${doc.id}`), taken);
  const absolute = join(dir, fileName);

  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    return { ok: false, reason: `download failed: ${(err as Error).message}` };
  }
  if (!res.ok || !res.body) return { ok: false, reason: `download failed: HTTP ${res.status}` };

  await mkdir(dir, { recursive: true });

  let written = 0;
  let overBudget = false;
  // Counting inside the stream rather than checking Content-Length: a chunked or
  // mis-declared response would otherwise sail past the budget, and this is the
  // budget that stands between a large vault file and an OOM-killed container.
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      written += chunk.byteLength;
      if (written > remainingBytes) {
        overBudget = true;
        controller.error(new Error('over budget'));
        return;
      }
      controller.enqueue(chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(res.body.pipeThrough(counter) as any),
      createWriteStream(absolute),
    );
  } catch (err) {
    await rm(absolute, { force: true });
    return {
      ok: false,
      reason: overBudget
        ? `file exceeds the remaining workspace byte budget (${remainingBytes} bytes left)`
        : `could not write file: ${(err as Error).message}`,
    };
  }

  taken.add(fileName);
  return { ok: true, path: `${FILES_DIR}/${fileName}`, bytes: written, fileName };
}

/** Absolute path of the workspace's original-bytes directory. */
export function filesDirFor(cwd: string): string {
  return join(cwd, FILES_DIR);
}
