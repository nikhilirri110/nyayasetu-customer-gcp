/**
 * Materialize a case's document corpus into the run workspace as real files.
 *
 * The agent needs to work over a whole case the way Claude Code works over a repo:
 * grep across everything, read what matters, pipe results through a shell. Feeding
 * hundreds of documents through the prompt cannot do that — it blows the context
 * window ("Prompt is too long" in production) and costs per agent step.
 *
 * Instead each run gets a `case/` directory containing the CACHED EXTRACTED TEXT of
 * the case's documents, one file each, plus a `manifest.json` index. The largest
 * real case in production is 80 documents — roughly 52MB of binary but only ~3MB of
 * text — so the corpus is small enough to write in full and search locally for free.
 * Original bytes are fetched only on demand, per document.
 *
 * Isolation: documents are read through the caller's PocketBase client, which is
 * authenticated as the USER. PocketBase's own access rules therefore decide what
 * can be materialized — the worker cannot reach a case the user cannot. There is no
 * bucket mount and no shared filesystem, so a warm container carries nothing from
 * one run into the next beyond what cleanup removes.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type PocketBase from 'pocketbase';
import { getCachedTextBatch } from './document-text-cache.js';

/** Cap on documents indexed into one workspace. Well above the largest real case. */
const MAX_DOCUMENTS = 500;

/** Per-document text written to disk. Bounds a pathological single file. */
const MAX_TEXT_BYTES = 400_000;

export interface ManifestEntry {
  id: string;
  name: string;
  category?: string;
  fileType?: string;
  bytes?: number;
  /** Workspace-relative path to this document's text, if it has any cached. */
  textPath?: string;
  /** False when the document has no cached text yet (never read, or unreadable). */
  hasText: boolean;
  /** Why text is unavailable, when it is. */
  note?: string;
}

export interface CaseWorkspaceResult {
  /** Documents indexed, whether or not their text was available. */
  documents: number;
  /** Documents whose text was written to disk. */
  withText: number;
  /** Total text bytes written. */
  textBytes: number;
  /** Truncated because the case exceeded MAX_DOCUMENTS. */
  truncated: boolean;
}

/** Filesystem-safe, stable, readable filename for a document's text. */
export function textFileName(index: number, name: string): string {
  const base = (name || 'document')
    .replace(/\.[a-z0-9]{1,5}$/i, '') // drop the original extension
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase();
  return `${String(index + 1).padStart(4, '0')}-${base || 'document'}.txt`;
}

/**
 * Build `case/` in the workspace: one text file per document that has cached text,
 * plus `manifest.json` listing every document (including those without text, so the
 * agent knows they exist and can materialize them).
 *
 * Never throws — a case that can't be listed yields an empty corpus and the agent
 * falls back to its search tools.
 */
export async function materializeCaseCorpus(opts: {
  pb: PocketBase;
  caseId: string;
  cwd: string;
}): Promise<CaseWorkspaceResult> {
  const { pb, caseId, cwd } = opts;
  const caseDir = join(cwd, 'case');
  const empty: CaseWorkspaceResult = { documents: 0, withText: 0, textBytes: 0, truncated: false };

  let docs: any[] = [];
  try {
    docs = await pb.collection('documents').getFullList({
      filter: `caseId = "${caseId}"`,
      sort: 'name',
      // Deliberately excludes the file blob field's contents — this is an index
      // query, not a download.
      fields: 'id,name,category,fileType,fileSize,parent',
      $autoCancel: false,
    });
  } catch (err) {
    console.warn(`[case-workspace] could not list documents for ${caseId}:`, (err as Error).message);
    return empty;
  }

  const files = docs.filter((d) => d.fileType !== 'folder');
  const truncated = files.length > MAX_DOCUMENTS;
  const selected = truncated ? files.slice(0, MAX_DOCUMENTS) : files;
  if (selected.length === 0) return empty;

  // One batched lookup rather than a request per document — the whole point of
  // the cache is that assembling a case costs a query, not N downloads.
  const cached = await getCachedTextBatch(pb, selected.map((d) => d.id));

  await mkdir(caseDir, { recursive: true });

  const manifest: ManifestEntry[] = [];
  let withText = 0;
  let textBytes = 0;

  for (let i = 0; i < selected.length; i++) {
    const doc = selected[i];
    const entry: ManifestEntry = {
      id: doc.id,
      name: doc.name || `document-${doc.id}`,
      category: doc.category || undefined,
      fileType: doc.fileType || undefined,
      bytes: typeof doc.fileSize === 'number' ? doc.fileSize : Number(doc.fileSize) || undefined,
      hasText: false,
    };

    const text = cached.get(doc.id);
    if (text && text.status !== 'failed' && text.text) {
      const fileName = textFileName(i, entry.name);
      const body = text.text.slice(0, MAX_TEXT_BYTES);
      try {
        await writeFile(join(caseDir, fileName), body, 'utf-8');
        entry.textPath = `case/${fileName}`;
        entry.hasText = true;
        withText++;
        textBytes += Buffer.byteLength(body, 'utf-8');
        if (text.text.length > MAX_TEXT_BYTES) {
          entry.note = 'text truncated in the workspace — use fetch_file_content for the full document';
        }
      } catch (err) {
        entry.note = `could not write text: ${(err as Error).message}`;
      }
    } else if (text?.status === 'failed') {
      entry.note = text.note || 'text could not be extracted from this file';
    } else {
      entry.note = 'text not extracted yet — use fetch_file_content to read it (it will be cached)';
    }

    manifest.push(entry);
  }

  try {
    await writeFile(
      join(caseDir, 'manifest.json'),
      JSON.stringify(
        {
          caseId,
          documents: manifest.length,
          withText,
          ...(truncated ? { truncated: true, totalInCase: files.length } : {}),
          files: manifest,
        },
        null,
        2,
      ),
      'utf-8',
    );
  } catch (err) {
    console.warn('[case-workspace] could not write manifest:', (err as Error).message);
  }

  return { documents: manifest.length, withText, textBytes, truncated };
}

/**
 * The prompt section describing the workspace. Kept SHORT on purpose — it is the
 * index, not the content: the agent greps `case/` for the rest. Returns '' when
 * nothing was materialized, so a caseless run gains no prompt weight.
 */
export function describeCaseCorpus(result: CaseWorkspaceResult): string {
  if (result.documents === 0) return '';

  const lines = [
    `CASE WORKSPACE — this case's documents are on disk in your working directory.`,
    ``,
    `  case/manifest.json  index of all ${result.documents} document(s): id, name, category, size, and text path`,
    `  case/*.txt          extracted text, one file per document (${result.withText} available)`,
    `  case/files/         ORIGINAL files — those attached to this message, plus any you materialize`,
    ``,
    `Search the case with ordinary tools — Grep/Glob over case/, or ripgrep via Bash.`,
    `This is far cheaper and more complete than reading documents one at a time.`,
    `Cite findings by the document NAME from the manifest, not the .txt filename.`,
  ];

  if (result.withText < result.documents) {
    lines.push(
      ``,
      `${result.documents - result.withText} document(s) have no text on disk yet — the manifest says why.`,
      `Use fetch_file_content with the document id to read one (its text is cached afterwards).`,
    );
  }
  if (result.truncated) {
    lines.push(``, `Only the first ${result.documents} documents were indexed; use search_case_files for the rest.`);
  }

  lines.push(
    ``,
    `Need the real file rather than its text — page ranges from a PDF, a spreadsheet, a zip?`,
    `Call materialize_document with the document id; it lands in case/files/.`,
  );

  return lines.join('\n');
}
