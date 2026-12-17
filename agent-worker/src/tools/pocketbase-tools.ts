/**
 * Custom in-process tools exposed to the agent as an SDK MCP server.
 *
 * These are the PocketBase-backed tools the agent needs that the built-in
 * filesystem tools (Read/Glob/Grep/Bash) can't provide — case-file search,
 * reading vault documents, and generating .docx documents into the case vault.
 *
 * Port note: field names below mirror lib/assistant/tools/shared-tools.ts in the
 * main app (documents: caseId, name, summary, file; cases: summary). Keep them in
 * sync with that file — it remains the source of truth for the schema.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename, isAbsolute, resolve } from 'node:path';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type PocketBase from 'pocketbase';
import { config } from '../config.js';
import { extractTextFromBuffer, looksLikeText } from '../lib/extract-document-text.js';
import { visionTranscribe } from '../lib/vision-extract.js';
import { getCachedText, putCachedText } from '../lib/document-text-cache.js';
import { textResult, type ToolsContext } from './tool-result.js';
import {
  buildVaultOrganizeTools,
  VAULT_READ_TOOL_NAMES,
  VAULT_WRITE_TOOL_NAMES,
} from './vault-organize-tools.js';

export type { ToolsContext } from './tool-result.js';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function mimeForFile(name: string): string {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'docx') return DOCX_MIME;
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'txt' || ext === 'md') return 'text/plain';
  return 'application/octet-stream';
}

const MAX_EXTRACT_CHARS = 200_000;

/** Build the download URL for a document's file blob, signed with a short-lived
 * file token so protected/private vault files can be fetched. Falls back to an
 * unsigned URL if token issuance isn't available. */
async function fileUrlFor(pb: PocketBase, doc: any): Promise<string | null> {
  const filename = typeof doc.file === 'string' ? doc.file : doc.file?.filename || doc.file?.name;
  if (!filename) return null;
  const base = `${config.pocketbaseUrl}/api/files/documents/${doc.id}/${filename}`;
  try {
    const token = await pb.files.getToken();
    return token ? `${base}?token=${token}` : base;
  } catch {
    return base;
  }
}

/**
 * Read a document's text, preferring the `document_text` cache. Returns the text
 * plus an explicit status so callers can distinguish "genuinely read the document"
 * from "file exists but no text could be extracted" (scanned image / unsupported /
 * OCR needed) — the latter must never be reported as an empty document.
 *
 * On a cache miss the file is downloaded and parsed (with vision OCR as the last
 * resort) and the result is written back, so each document is extracted at most
 * once. Failures are cached too: re-running OCR on every read of an unreadable
 * scan is precisely the cost this removes.
 */
async function readDocumentText(
  pb: PocketBase,
  doc: any,
  maxChars: number,
): Promise<{ text: string; truncated: boolean; extracted: boolean; note?: string }> {
  const name = doc.name || `document-${doc.id}`;
  const type = doc.fileType || '';
  const cap = Math.min(maxChars, MAX_EXTRACT_CHARS);

  const cached = await getCachedText(pb, doc.id);
  if (cached) {
    if (cached.status === 'failed') {
      return { text: '', truncated: false, extracted: false, note: cached.note };
    }
    return {
      text: cached.text.slice(0, cap),
      truncated: cached.text.length > cap,
      extracted: cached.status === 'ok',
      note: cached.note,
    };
  }

  const url = await fileUrlFor(pb, doc);
  if (!url) {
    // No file blob at all — fall back to any stored summary/content.
    const stored = doc.summary || doc.content || '';
    return stored
      ? { text: stored.slice(0, cap), truncated: stored.length > cap, extracted: false, note: 'stored summary only (no file attached)' }
      : { text: '', truncated: false, extracted: false, note: 'no file attached and no stored text' };
  }

  let buffer: ArrayBuffer;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    buffer = await res.arrayBuffer();
  } catch (err) {
    const stored = doc.summary || doc.content || '';
    if (stored) return { text: stored.slice(0, cap), truncated: stored.length > cap, extracted: false, note: `download failed (${(err as Error).message}); showing stored summary` };
    return { text: '', truncated: false, extracted: false, note: `file download failed: ${(err as Error).message}` };
  }

  // Everything below extracted text the expensive way — cache each outcome so no
  // document is ever downloaded, parsed or OCR'd twice. `MAX_EXTRACT_CHARS` bounds
  // what we store; `cap` only bounds what THIS caller sees.
  const result = await extractTextFromBuffer(buffer, name, type);
  if (result.status === 'success' && result.text.trim()) {
    const full = result.text.slice(0, MAX_EXTRACT_CHARS);
    await putCachedText(pb, { docId: doc.id, caseId: doc.caseId, text: full, status: 'ok', method: 'text' });
    return { text: full.slice(0, cap), truncated: full.length > cap, extracted: true };
  }

  // Extraction yielded nothing usable. Try a raw-text fallback for odd MIME types.
  if (result.status !== 'success' && looksLikeText(buffer)) {
    try {
      const raw = new TextDecoder('utf-8').decode(buffer);
      if (raw.trim()) {
        const full = raw.slice(0, MAX_EXTRACT_CHARS);
        await putCachedText(pb, { docId: doc.id, caseId: doc.caseId, text: full, status: 'ok', method: 'text' });
        return { text: full.slice(0, cap), truncated: full.length > cap, extracted: true };
      }
    } catch {
      /* ignore */
    }
  }

  // No text layer (scanned/photocopied PDF or an image). Have Claude read the
  // actual pages with vision and transcribe them — this is the OCR path that
  // makes photocopied documents readable, and by far the most expensive branch,
  // so caching its result is where most of the saving comes from.
  const vision = await visionTranscribe(buffer, name, type, MAX_EXTRACT_CHARS);
  if (vision.status === 'success' && vision.text) {
    const note = 'transcribed from a scanned/image file via Claude vision (OCR)';
    await putCachedText(pb, { docId: doc.id, caseId: doc.caseId, text: vision.text, status: 'ok', method: 'ocr', note });
    return {
      text: vision.text.slice(0, cap),
      truncated: vision.text.length > cap,
      extracted: true,
      note,
    };
  }

  // Vision unavailable/failed — fall back to stored summary if any, else an
  // explicit signal so the agent does not assume the document is empty. A stored
  // summary is NOT cached as extracted text: it's a different thing, and caching it
  // would mask the document if it later becomes extractable.
  const stored = doc.summary || doc.content || '';
  if (stored) {
    return { text: stored.slice(0, cap), truncated: stored.length > cap, extracted: false, note: 'could not extract file text; showing stored summary' };
  }
  const ocrNote =
    vision.status === 'too_large'
      ? `the file is too large to OCR automatically (${vision.error}). Tell the user to split or compress it.`
      : `could not extract any text from this ${type || 'file'} (${result.error || 'unknown reason'}; ` +
        `OCR: ${vision.error || 'unavailable'}). The file exists but its text is not machine-readable. ` +
        'Do NOT assume the document is empty; tell the user it could not be read.';
  // Cache the failure too — retrying OCR on every read of a genuinely unreadable
  // scan is exactly the repeated cost being removed here. Re-uploading the file
  // invalidates this via invalidateCachedText.
  await putCachedText(pb, { docId: doc.id, caseId: doc.caseId, text: '', status: 'failed', note: ocrNote });
  return { text: '', truncated: false, extracted: false, note: ocrNote };
}

export function buildPocketBaseMcpServer(ctx: ToolsContext) {
  const searchCaseFiles = tool(
    'search_case_files',
    'List or search the case vault for documents, contracts, reports, or any case-specific files. ' +
      'Call with NO query (or an empty query) to list EVERY file in the vault — do this first to ' +
      'see the full set of documents. Pass a keyword query only to narrow a large vault. ' +
      'Use this before answering questions about case documents.',
    {
      query: z
        .string()
        .optional()
        .describe('Optional keywords to filter document names and summaries. Omit to list the entire vault.'),
      limit: z.number().int().min(1).max(200).default(100).describe('Max results'),
    },
    async (args) => {
      if (!ctx.caseId) return textResult('No case selected — case file search is unavailable.', true);
      try {
        const q = (args.query ?? '').trim();
        // Empty query = enumerate the whole vault; a query narrows by name/summary.
        // Note: no `parent` filter, so files nested inside folders are included too.
        let filter = `caseId = "${ctx.caseId}"`;
        if (q) {
          const safe = q.replace(/"/g, '\\"');
          filter += ` && (name ~ "${safe}" || summary ~ "${safe}")`;
        }
        const res = await ctx.pb.collection('documents').getList(1, args.limit, {
          filter,
          sort: '-created',
        });
        if (!res.items.length) {
          return textResult(q ? `No documents matched "${q}".` : 'The case vault has no documents yet.');
        }
        const lines = res.items.map(
          (d: any) =>
            `- ${d.name} (id: ${d.id})${d.fileType === 'folder' ? ' [folder]' : ''}` +
            `${d.summary ? ` — ${String(d.summary).slice(0, 160)}` : ''}`,
        );
        // Report totalItems, not items.length, so the count is the true vault size
        // even if it exceeds `limit`.
        const shown = res.items.length;
        const header =
          res.totalItems > shown
            ? `Showing ${shown} of ${res.totalItems} document(s)${q ? ` matching "${q}"` : ''}:`
            : `Found ${res.totalItems} document(s)${q ? ` matching "${q}"` : ''}:`;
        return textResult(`${header}\n${lines.join('\n')}`);
      } catch (err) {
        return textResult(`Search failed: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  const fetchFileContent = tool(
    'fetch_file_content',
    'Read the FULL text of a specific vault document by id (from search_case_files or list_vault). ' +
      'This downloads the actual file and extracts its text live (PDF, Word, and text formats), so it ' +
      'returns the real document body — not just a summary. Scanned or photocopied PDFs and image files ' +
      'are transcribed with vision (OCR) automatically. Use to ground answers in actual document ' +
      'content. If a file still cannot be read the result says so explicitly — never treat that as the ' +
      'document being empty.',
    {
      documentId: z.string().describe('The document id returned by search_case_files or list_vault'),
      maxChars: z
        .number()
        .int()
        .min(1000)
        .max(MAX_EXTRACT_CHARS)
        .default(30000)
        .describe('Max characters of text to return (long documents are truncated to this).'),
    },
    async (args) => {
      try {
        const doc: any = await ctx.pb.collection('documents').getOne(args.documentId);
        if (doc.fileType === 'folder') {
          return textResult(`"${doc.name}" is a folder, not a document. Use list_vault to see what's inside it.`, true);
        }
        const { text, truncated, extracted, note } = await readDocumentText(ctx.pb, doc, args.maxChars);
        if (!text) {
          return textResult(`# ${doc.name}\n\n⚠️ ${note ?? 'No readable text could be extracted from this document.'}`);
        }
        const banner = extracted
          ? truncated
            ? `(showing first ${args.maxChars.toLocaleString()} characters — document is longer; request more with a higher maxChars)`
            : ''
          : `⚠️ Note: ${note}`;
        return textResult([`# ${doc.name}`, banner, '', text].filter(Boolean).join('\n'));
      } catch (err) {
        return textResult(`Could not fetch document ${args.documentId}: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  const listVault = tool(
    'list_vault',
    'List the ENTIRE case vault as a folder tree — every folder and file in the case, with how they ' +
      'are organized. Call this to understand the full structure of the vault (e.g. Pleadings, ' +
      'Discovery, Correspondence folders) and to get document ids to read with fetch_file_content. ' +
      'This is the authoritative, complete inventory; it never relies on keyword matching.',
    {},
    async () => {
      if (!ctx.caseId) return textResult('No case selected — the vault is unavailable.', true);
      try {
        const all: any[] = await ctx.pb.collection('documents').getFullList({
          filter: `caseId = "${ctx.caseId}"`,
          sort: 'fileType,name',
          fields: 'id,name,fileType,fileSize,parent,created',
        });
        if (!all.length) return textResult('The case vault is empty — no folders or files yet.');

        const folders = all.filter((d) => d.fileType === 'folder');
        const files = all.filter((d) => d.fileType !== 'folder');
        const byParent = new Map<string, any[]>();
        for (const d of all) {
          const p = d.parent || '';
          if (!byParent.has(p)) byParent.set(p, []);
          byParent.get(p)!.push(d);
        }

        const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
        const lines: string[] = [];
        const seen = new Set<string>();
        const walk = (parentId: string, depth: number) => {
          const children = (byParent.get(parentId) || []).sort((a, b) => {
            if ((a.fileType === 'folder') !== (b.fileType === 'folder')) return a.fileType === 'folder' ? -1 : 1;
            return String(a.name).localeCompare(String(b.name));
          });
          for (const d of children) {
            if (seen.has(d.id)) continue; // guard against cyclic/orphaned parents
            seen.add(d.id);
            const indent = '  '.repeat(depth);
            if (d.fileType === 'folder') {
              lines.push(`${indent}📁 ${d.name}/ (folder id: ${d.id})`);
              walk(d.id, depth + 1);
            } else {
              lines.push(`${indent}📄 ${d.name} (id: ${d.id}, ${fmtSize(d.fileSize || 0)})`);
            }
          }
        };
        walk('', 0);
        // Surface any files whose parent folder is missing/orphaned so nothing is hidden.
        const orphans = all.filter((d) => !seen.has(d.id));
        for (const d of orphans) {
          lines.push(
            d.fileType === 'folder'
              ? `📁 ${d.name}/ (folder id: ${d.id}) [orphaned]`
              : `📄 ${d.name} (id: ${d.id}, ${fmtSize(d.fileSize || 0)}) [in a missing folder]`,
          );
        }

        const header = `Case vault: ${files.length} file(s) in ${folders.length} folder(s).`;
        return textResult(`${header}\n\n${lines.join('\n')}`);
      } catch (err) {
        return textResult(`Could not list the vault: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  const saveToVault = tool(
    'save_to_vault',
    'Upload a document file you have ALREADY created in the workspace (e.g. a .docx built with the docx skill) into the case vault. Build the file first, then call this with its path. Returns a JSON result the chat renders as a downloadable file card. If this document is intended for DocuSign routing, save the routable DOCX or searchable PDF with requiresReviewBeforeDocusign=true, then self-test it by requesting docusign_create_draft while the document is still unapproved. If that self-test reports only "has not been approved yet", STOP and ask the user to preview and approve the document. Fix any other DocuSign preflight error before asking for approval.',
    {
      filePath: z.string().describe('Path to the finished file in the workspace, e.g. "Motion_to_Dismiss.docx".'),
      title: z.string().describe('Human-readable document title, e.g. "Motion to Dismiss".'),
      summary: z.string().max(2000).optional().describe('1–3 sentence summary so the document is searchable later.'),
      requiresReviewBeforeDocusign: z.boolean().default(false).describe('Set true when this saved DOCX or searchable PDF must be explicitly reviewed and approved by the user before any DocuSign routing request.'),
    },
    async (args) => {
      if (!ctx.caseId) return textResult('No case selected — cannot save a document.', true);
      try {
        const abs = isAbsolute(args.filePath) ? args.filePath : resolve(ctx.cwd ?? process.cwd(), args.filePath);
        const buffer = await readFile(abs);
        const filename = basename(abs);
        const mime = mimeForFile(filename);

        const file = new File([new Uint8Array(buffer)], filename, { type: mime });
        const form = new FormData();
        form.append('file', file);
        form.append('name', filename);
        form.append('caseId', ctx.caseId);
        if (ctx.userId) form.append('uploadedBy', ctx.userId);
        form.append('fileType', mime);
        form.append('fileSize', String(buffer.length));
        form.append('parent', ''); // case root, so it shows in the vault folder view
        if (args.summary) {
          form.append('summary', args.summary);
          form.append('content', args.summary); // keep search_case_files able to find it
        }

        const doc: any = await ctx.pb.collection('documents').create(form);
        const url =
          typeof doc.file === 'string' ? `${config.pocketbaseUrl}/api/files/documents/${doc.id}/${doc.file}` : '';
        const sizeKB = Math.max(1, Math.round(buffer.length / 1024));

        return textResult(
          JSON.stringify({
            status: 'success',
            message: 'Document saved to the case vault.',
            document: {
              title: args.title,
              id: doc.id,
              url,
              filename,
              contentType: mime,
              size: sizeKB,
              sizeLabel: `${sizeKB} KB`,
              requiresReviewBeforeDocusign: args.requiresReviewBeforeDocusign,
            },
          }),
        );
      } catch (err) {
        return textResult(JSON.stringify({ status: 'error', message: (err as Error).message }), true);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Word editing: open_document_for_editing -> (agent uses Edit on the projection)
  // -> save_document_edits. The agent never sees the OOXML or the embedded media;
  // it edits a plain-text projection, and the writeback rewrites only the changed
  // paragraphs as Word tracked changes. See lib/docx-projection.ts.
  // ---------------------------------------------------------------------------
  const openDocumentForEditing = tool(
    'open_document_for_editing',
    'Open a Word (.docx) document from the case vault for editing. Writes a plain-text projection of the document into the workspace where each line is one paragraph prefixed with a stable anchor (¶p001). Edit that file with the normal Edit tool — change only the text after each anchor, never the anchors themselves — then call save_document_edits. Your edits are saved into the real .docx as Word tracked changes, so the lawyer sees a native redline. Formatting, images, headers and numbering are preserved.',
    {
      documentId: z.string().describe('Id of the .docx document in the case vault.'),
    },
    async (args) => {
      try {
        const doc: any = await ctx.pb.collection('documents').getOne(args.documentId);
        const url = await fileUrlFor(ctx.pb, doc);
        if (!url) return textResult(JSON.stringify({ status: 'error', message: 'that document has no file attached' }), true);

        const res = await fetch(url);
        if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
        const bytes = new Uint8Array(await res.arrayBuffer());

        const { openDocx, mediaBytes } = await import('../lib/docx-file.js');
        const { parseParagraphs, projectDocument } = await import('../lib/docx-projection.js');

        const container = await openDocx(bytes);
        const paragraphs = parseParagraphs(container.documentXml);
        const projection = projectDocument(container.documentXml);

        const dir = resolve(ctx.cwd ?? process.cwd(), 'attachments');
        await mkdir(dir, { recursive: true });
        const projectionPath = resolve(dir, `${args.documentId}.md`);
        // Keep the original bytes beside the projection so save_document_edits
        // rewrites the exact container the projection was taken from, rather than
        // re-downloading a file that may have changed underneath us.
        const sourcePath = resolve(dir, `${args.documentId}.source.docx`);
        await writeFile(projectionPath, projection, 'utf-8');
        await writeFile(sourcePath, bytes);

        const media = await mediaBytes(container.zip);
        return textResult(
          JSON.stringify({
            status: 'success',
            documentId: args.documentId,
            name: doc.name,
            projectionPath: `attachments/${args.documentId}.md`,
            paragraphs: paragraphs.length,
            fileBytes: bytes.byteLength,
            embeddedMediaBytes: media,
            message:
              `Edit "attachments/${args.documentId}.md" with the Edit tool, changing only the text after each ¶anchor. ` +
              `To delete a paragraph, clear its text but keep its anchor line. When done, call save_document_edits with this documentId.`,
          }),
        );
      } catch (err) {
        return textResult(JSON.stringify({ status: 'error', message: (err as Error).message }), true);
      }
    },
  );

  const saveDocumentEdits = tool(
    'save_document_edits',
    'Save the edits you made to a document projection back into the real .docx as Word tracked changes, and store it in the case vault as a new version. Call this after editing the projection file that open_document_for_editing created.',
    {
      documentId: z.string().describe('The same documentId passed to open_document_for_editing.'),
      summary: z.string().max(2000).optional().describe('1-2 sentence description of what you changed.'),
    },
    async (args) => {
      if (!ctx.caseId) return textResult('No case selected — cannot save a document.', true);
      try {
        const dir = resolve(ctx.cwd ?? process.cwd(), 'attachments');
        const projectionPath = resolve(dir, `${args.documentId}.md`);
        const sourcePath = resolve(dir, `${args.documentId}.source.docx`);

        let edited: string;
        let sourceBytes: Buffer;
        try {
          [edited, sourceBytes] = await Promise.all([
            readFile(projectionPath, 'utf-8'),
            readFile(sourcePath),
          ]);
        } catch {
          return textResult(
            JSON.stringify({
              status: 'error',
              message: 'no open editing session for that document — call open_document_for_editing first',
            }),
            true,
          );
        }

        const { openDocx, writeDocx } = await import('../lib/docx-file.js');
        const { parseParagraphs, diffProjection, applyTrackedChanges, projectDocument } = await import(
          '../lib/docx-projection.js'
        );

        const container = await openDocx(new Uint8Array(sourceBytes));
        const paragraphs = parseParagraphs(container.documentXml);
        const edits = diffProjection(paragraphs, edited);

        if (edits.length === 0) {
          return textResult(
            JSON.stringify({ status: 'no_changes', message: 'The projection is unchanged — nothing was saved.' }),
          );
        }

        const { xml, applied, skipped } = applyTrackedChanges(container.documentXml, edits, {
          author: 'LISA',
        });
        const out = await writeDocx(container, xml);

        const doc: any = await ctx.pb.collection('documents').getOne(args.documentId);
        const filename = doc.name?.toLowerCase().endsWith('.docx') ? doc.name : `${doc.name || 'document'}.docx`;

        const form = new FormData();
        form.append('file', new File([out], filename, { type: DOCX_MIME }));
        form.append('name', filename);
        form.append('caseId', ctx.caseId);
        if (ctx.userId) form.append('uploadedBy', ctx.userId);
        form.append('fileType', DOCX_MIME);
        form.append('fileSize', String(out.byteLength));
        form.append('parent', doc.parent || '');
        if (args.summary) {
          form.append('summary', args.summary);
          form.append('content', args.summary);
        }

        // The edit lands on a NEW vault record so the original stays intact and
        // reviewable. But only the FIRST save of an editing session creates it —
        // every later save updates that same record. Creating one per save left a
        // vault full of near-identical copies and gave the open viewer a document
        // id that was stale the moment the next save landed.
        const derivedPath = resolve(dir, `${args.documentId}.derived`);
        let derivedId = '';
        try {
          derivedId = (await readFile(derivedPath, 'utf-8')).trim();
        } catch {
          derivedId = '';
        }

        let saved: any;
        if (derivedId) {
          try {
            saved = await ctx.pb.collection('documents').update(derivedId, form);
          } catch {
            // The derived record is gone (deleted between saves) — fall back to
            // creating a fresh one rather than losing the edit.
            saved = await ctx.pb.collection('documents').create(form);
          }
        } else {
          saved = await ctx.pb.collection('documents').create(form);
        }
        await writeFile(derivedPath, String(saved.id), 'utf-8');

        // Rebase the session onto what was just saved. `paragraphText` reads a
        // tracked document as its accepted view, so the next round's projection
        // shows these edits as ordinary text and further changes stack on top.
        // Without this every save diffed against the ORIGINAL baseline, so a
        // second edit silently reverted the first.
        await writeFile(sourcePath, out);
        await writeFile(projectionPath, projectDocument(xml), 'utf-8');
        // The derived record keeps the same id and filename across saves, so its
        // URL no longer changes when the bytes do. Stamp the revision on it or a
        // viewer that already fetched the previous version serves it from cache.
        const version = encodeURIComponent(String(saved.updated ?? Date.now()));
        const url =
          typeof saved.file === 'string'
            ? `${config.pocketbaseUrl}/api/files/documents/${saved.id}/${saved.file}?v=${version}`
            : '';
        const sizeKB = Math.max(1, Math.round(out.byteLength / 1024));

        return textResult(
          JSON.stringify({
            status: 'success',
            message:
              `Saved ${applied} tracked change${applied === 1 ? '' : 's'} into the document. ` +
              `The edited copy is document ${saved.id} — further saves in this task update that ` +
              `same record, and any LATER request to edit this document must open ${saved.id}, ` +
              `not the original, or those changes will be lost.`,
            paragraphsChanged: applied,
            ...(skipped.length ? { skippedAnchors: skipped } : {}),
            document: {
              title: filename,
              id: saved.id,
              url,
              filename,
              contentType: DOCX_MIME,
              size: sizeKB,
              sizeLabel: `${sizeKB} KB`,
              // Lets the chat re-point an open viewer that is showing the document
              // this edit came from, instead of leaving it on stale content.
              sourceDocumentId: args.documentId,
            },
          }),
        );
      } catch (err) {
        return textResult(JSON.stringify({ status: 'error', message: (err as Error).message }), true);
      }
    },
  );

  // present_plan: for a complex, multi-step task the agent calls this BEFORE doing
  // any work to surface a structured plan the user approves. It does nothing but
  // echo the plan back as a structured result the chat renders as an approval card
  // (mirrors save_to_vault's card pattern). The returned message tells the agent to
  // stop and wait — approval dispatches a separate execution run. Read-only.
  const presentPlan = tool(
    'present_plan',
    'Present a structured execution plan to the user for approval BEFORE doing any work. ' +
      'Use this for a COMPLEX, multi-step task — e.g. multi-document review, a regulatory ' +
      'gap analysis, drafting that depends on research, or anything that needs 3+ distinct ' +
      'steps. First do only the lightweight read-only research needed to scope the work ' +
      '(read key documents, identify what is affected), THEN call this once with the plan. ' +
      'After calling it, STOP — do not execute any step until the user approves. For a simple ' +
      'request (a direct question, a quick lookup, a one-shot draft), do NOT call this; just ' +
      'answer or do the task directly.',
    {
      title: z
        .string()
        .describe('Short, specific plan title, e.g. "EU AML Regulation — Gap Analysis & Policy Update".'),
      summary: z
        .string()
        .describe('1–3 sentence description of the objective and the approach you will take.'),
      todos: z
        .array(
          z.object({
            title: z.string().describe('Concise step label, e.g. "Read AMLD4 for comparison".'),
            detail: z.string().optional().describe('Optional one-line detail of what the step entails.'),
          }),
        )
        .min(1)
        .max(20)
        .describe('Ordered list of the concrete steps you will carry out once approved.'),
    },
    async (args) => {
      const plan = { title: args.title, summary: args.summary, todos: args.todos };
      return textResult(
        JSON.stringify({
          status: 'awaiting_approval',
          plan,
          message:
            'Plan presented to the user for approval. STOP now — do not execute any step. ' +
            'End your turn with a single short sentence telling them the plan is ready to review.',
        }),
      );
    },
    { annotations: { readOnlyHint: true } },
  );

  return createSdkMcpServer({
    name: 'councilgpt',
    version: '0.1.0',
    tools: [
      listVault,
      searchCaseFiles,
      fetchFileContent,
      saveToVault,
      openDocumentForEditing,
      saveDocumentEdits,
      presentPlan,
      ...buildVaultOrganizeTools(ctx),
    ],
  });
}

/** Fully-qualified tool names for the allowlist (mcp__<server>__<tool>). */
export const POCKETBASE_TOOL_NAMES = [
  'mcp__councilgpt__list_vault',
  'mcp__councilgpt__search_case_files',
  'mcp__councilgpt__fetch_file_content',
  'mcp__councilgpt__save_to_vault',
  'mcp__councilgpt__open_document_for_editing',
  'mcp__councilgpt__save_document_edits',
  ...VAULT_READ_TOOL_NAMES,
  ...VAULT_WRITE_TOOL_NAMES,
];

export { VAULT_READ_TOOL_NAMES, VAULT_WRITE_TOOL_NAMES };

/**
 * The plan-proposal tool, gated separately from POCKETBASE_TOOL_NAMES: it is only
 * added to the allowlist during a PLANNING run (auto-plan on, not executing an
 * already-approved plan), so the agent can't re-plan while executing.
 */
export const PLAN_TOOL_NAME = 'mcp__councilgpt__present_plan';
