/**
 * Prepare the documents a user EXPLICITLY attached to a message so the agent reads
 * them the optimal way — the way Claude Code reads a PDF: as a NATIVE document /
 * image block in the model's input, not as pre-extracted text.
 *
 * Every attachment is now a VAULT REFERENCE — `input_message._attachedDocs =
 * [{name,id}]`. Files dragged straight onto a message are uploaded to the case
 * vault by the browser before the run is created (lib/chat-attachment-upload.ts),
 * so direct-attach and vault-pick are one path. The old inline base64 route is
 * gone: it wrote whole files into `agent_runs.input_message`, whose 5MB cap made
 * anything past ~3.6MB of attachments fail the entire send.
 *
 * Routing per file:
 *   • PDF  ≤ cap → native `document` block  (model reads pages: text + vision).
 *   • image ≤ cap → native `image` block.
 *   • PDF/image > cap → fall back to extracted/OCR'd TEXT (bounds token cost).
 *   • DOCX / TXT / other → extracted TEXT (no native block type for these).
 *
 * Native blocks go into the agent's first user message (see agent.ts); the text
 * section is injected into the prompt string as before. Anything beyond the native
 * budget is reachable through the run workspace (case/ + materialize_document)
 * rather than the prompt, which is what keeps a large case off the context window.
 */
import type PocketBase from 'pocketbase';
import { config } from '../config.js';
import { extractTextFromBuffer, looksLikeText } from './extract-document-text.js';
import { visionTranscribe } from './vision-extract.js';
import { filesDirFor, stageDocument } from './vault-files.js';

/**
 * Bound how many full documents enter the context. Every native block is re-sent on
 * EVERY agent step, so this is a per-step multiplier on input tokens, not a one-off
 * cost — 8 native PDFs is what produced the "Prompt is too long" run failures. The
 * agent reads the rest from the workspace on demand.
 */
const MAX_NATIVE_FILES = 3;
const MAX_TEXT_FILES = 8;
const MAX_CHARS_PER_FILE = 24000;

const IMAGE_MIME: Record<string, 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

/**
 * Page count of a PDF buffer via unpdf, or null if it can't be parsed. Used to
 * keep a low-byte but high-page PDF off the native path (where every page is
 * vision-rendered and would overflow the model context window). unpdf detaches
 * the ArrayBuffer it's handed, so parse a private copy and leave the caller's
 * buffer intact for the native-block / text fallback that follows.
 */
async function pdfPageCount(buffer: ArrayBuffer): Promise<number | null> {
  try {
    const { getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer.slice(0)));
    return pdf.numPages ?? null;
  } catch {
    return null;
  }
}

/** PDF, image (with media type), or null (→ must be read as text). */
function classifyNative(name: string, mime: string): { kind: 'pdf' } | { kind: 'image'; mime: string } | null {
  const n = (name || '').toLowerCase();
  const t = (mime || '').toLowerCase();
  if (n.endsWith('.pdf') || t.includes('pdf')) return { kind: 'pdf' };
  const ext = n.split('.').pop() ?? '';
  if (IMAGE_MIME[ext]) return { kind: 'image', mime: IMAGE_MIME[ext] };
  if (t.startsWith('image/')) {
    const sub = t.slice('image/'.length).split(';')[0];
    if (sub === 'jpeg' || sub === 'png' || sub === 'gif' || sub === 'webp') return { kind: 'image', mime: `image/${sub}` };
  }
  return null;
}

/** Extract a file's text (real text first, then vision/OCR) — the non-native path. */
async function toText(buffer: ArrayBuffer, name: string, mime: string): Promise<{ text: string; error?: string }> {
  const r = await extractTextFromBuffer(buffer, name, mime);
  if (r.status === 'success' && r.text.trim()) return { text: r.text.slice(0, MAX_CHARS_PER_FILE) };
  if (r.status !== 'success' && looksLikeText(buffer)) {
    try {
      const raw = new TextDecoder('utf-8').decode(buffer);
      if (raw.trim()) return { text: raw.slice(0, MAX_CHARS_PER_FILE) };
    } catch {
      /* ignore */
    }
  }
  const v = await visionTranscribe(buffer, name, mime, MAX_CHARS_PER_FILE);
  if (v.status === 'success' && v.text) return { text: v.text };
  return { text: '', error: r.error || v.error || 'could not extract text' };
}

export interface PreparedAttachments {
  /** Native document/image blocks for the agent's input message (Anthropic ContentBlockParam shape). */
  blocks: any[];
  /** Extracted-text section to inject into the prompt string (DOCX/TXT + oversized fallbacks). '' if none. */
  textSection: string;
  /** Human-readable notes (oversized fell back to text, a file was unreadable, etc.). */
  notes: string[];
  /** Files whose ORIGINAL bytes were written into the run workspace. */
  stagedPaths: Array<{ name: string; path: string }>;
}

interface Candidate {
  name: string;
  mime: string;
  buffer: ArrayBuffer;
  source: 'vault file';
}

/** Fetch a vault document's raw bytes via a short-lived signed file URL. */
async function fetchVaultBytes(pb: PocketBase, doc: any): Promise<ArrayBuffer | null> {
  const filename = typeof doc.file === 'string' ? doc.file : doc.file?.filename || doc.file?.name;
  if (!filename) return null;
  let url = `${config.pocketbaseUrl}/api/files/documents/${doc.id}/${filename}`;
  try {
    const token = await pb.files.getToken();
    if (token) url += `?token=${token}`;
  } catch {
    /* unsigned fallback */
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

/**
 * Resolve attachment references into a flat list of FILE references.
 *
 * A folder reference — which the files drawer now lets the user drag as one item
 * — expands to every file beneath it, recursively. Before this, a dropped folder
 * was discarded silently, so a user who dragged "Discovery" onto the chat got
 * nothing and no explanation.
 *
 * The whole case is listed once and walked in memory: expanding a 40-file folder
 * must not cost 40 round trips. Order is preserved and ids are deduplicated, so
 * attaching a folder and one of the files inside it does not send that file twice.
 */
export async function expandAttachmentRefs(
  pb: PocketBase,
  caseId: string | undefined,
  refs: Array<{ id: string; name?: string }>,
): Promise<Array<{ id: string; name?: string }>> {
  const out: Array<{ id: string; name?: string }> = [];
  const seen = new Set<string>();
  let all: any[] | null = null;

  const childrenOf = async (parentId: string): Promise<any[]> => {
    if (!all) {
      try {
        all = await pb.collection('documents').getFullList({
          ...(caseId ? { filter: `caseId = "${caseId}"` } : {}),
          fields: 'id,name,fileType,parent',
          $autoCancel: false,
        });
      } catch {
        all = [];
      }
    }
    return all.filter((d) => String(d.parent ?? '') === parentId);
  };

  const walk = async (id: string, depth: number): Promise<void> => {
    if (depth > 16) return;
    for (const child of await childrenOf(id)) {
      if (child.fileType === 'folder') {
        await walk(child.id, depth + 1);
      } else if (!seen.has(child.id)) {
        seen.add(child.id);
        out.push({ id: child.id, name: child.name });
      }
    }
  };

  for (const ref of refs) {
    if (!ref?.id) continue;
    let doc: any;
    try {
      doc = await pb.collection('documents').getOne(ref.id);
    } catch {
      // Unreadable record — keep the reference so the loop below reports it as a
      // note rather than the file vanishing without explanation.
      if (!seen.has(ref.id)) {
        seen.add(ref.id);
        out.push(ref);
      }
      continue;
    }
    if (doc.fileType === 'folder') {
      await walk(ref.id, 0);
    } else if (!seen.has(ref.id)) {
      seen.add(ref.id);
      out.push({ id: ref.id, name: doc.name ?? ref.name });
    }
  }

  return out;
}

/**
 * Resolve every explicitly-attached document into native blocks (PDF/image ≤ cap)
 * and an extracted-text section (everything else). Never throws — a file that
 * can't be read is surfaced as a note.
 *
 * Regardless of which of those budgets a file wins, its ORIGINAL bytes are also
 * written into the run workspace at case/files/ when a workspace is available.
 * What the user dragged in should already be in the agent's sandbox — greppable,
 * unzippable, runnable — not something it has to go and fetch.
 */
export async function prepareAttachments(
  pb: PocketBase,
  inputMessage: any,
  opts: { cwd?: string; caseId?: string } = {},
): Promise<PreparedAttachments> {
  const rawRefs: any[] = Array.isArray(inputMessage?._attachedDocs) ? inputMessage._attachedDocs : [];
  const refs = await expandAttachmentRefs(pb, opts.caseId, rawRefs);

  const blocks: any[] = [];
  const textBlocks: string[] = [];
  const notes: string[] = [];
  const stagedPaths: Array<{ name: string; path: string }> = [];
  const stageDir = opts.cwd ? filesDirFor(opts.cwd) : null;
  const stageTaken = new Set<string>();
  let stageBudget = config.attachmentStageMaxBytes;
  let stageSkipped = 0;
  let nativeCount = 0;
  let textCount = 0;

  // Fetch bytes ONE file at a time inside the loop rather than pre-loading every
  // attachment into an array first. The old shape held every buffer in memory
  // simultaneously — with the worker at 1GiB and `/tmp` also being RAM on Cloud
  // Run, a handful of large files was enough to get the container OOM-killed
  // mid-run (prod shows these as "worker instance terminated before completion").
  // Each buffer now goes out of scope as soon as its block is built.
  for (const ref of refs) {
    if (!ref?.id) continue;

    let c: Candidate;
    let stagedDoc: any = null;
    try {
      const doc: any = await pb.collection('documents').getOne(ref.id);
      // Folders were expanded away by expandAttachmentRefs; anything still marked
      // as one is bad data.
      if (doc.fileType === 'folder') continue;
      stagedDoc = doc;
      const buffer = await fetchVaultBytes(pb, doc);
      c = buffer && buffer.byteLength > 0
        ? { name: doc.name || ref.name || `document-${ref.id}`, mime: doc.fileType || '', buffer, source: 'vault file' }
        : { name: doc.name || ref.name || ref.id, mime: '', buffer: new ArrayBuffer(0), source: 'vault file' };
    } catch {
      c = { name: ref.name || ref.id, mime: '', buffer: new ArrayBuffer(0), source: 'vault file' };
    }

    if (c.buffer.byteLength === 0) {
      notes.push(`Could not load "${c.name}" (${c.source}). Tell the user it could not be read.`);
      continue;
    }

    // Put the ORIGINAL file on disk whether or not it wins a native/text slot
    // below. Failures here are non-fatal — the file is still reachable with
    // materialize_document — so this never costs the run.
    if (stageDir && stagedDoc) {
      if (stageBudget <= 0) {
        stageSkipped++;
      } else {
        const staged = await stageDocument(pb, stagedDoc, {
          dir: stageDir,
          taken: stageTaken,
          remainingBytes: stageBudget,
        });
        if (staged.ok) {
          stageBudget -= staged.bytes;
          stagedPaths.push({ name: c.name, path: staged.path });
        } else {
          stageSkipped++;
        }
      }
    }
    const native = classifyNative(c.name, c.mime);
    const overCap = c.buffer.byteLength > config.nativeDocMaxBytes;

    // A PDF can be small in bytes yet run to dozens/hundreds of pages; sent as a
    // native block every page is vision-rendered (~2-3k tokens/page), which blows
    // the model's context window and the run fails outright with "Prompt is too
    // long". Bound native PDFs by page count too — over the cap, read as extracted
    // text (always within MAX_CHARS_PER_FILE) instead of failing the whole run.
    let overPages = false;
    if (native?.kind === 'pdf' && !overCap) {
      const pages = await pdfPageCount(c.buffer);
      if (pages != null && pages > config.nativeDocMaxPages) {
        overPages = true;
        notes.push(
          `"${c.name}" is ${pages} pages — too long to attach as the full document, so it was read as extracted text (the agent can fetch_file_content for any part it needs in full).`,
        );
      }
    }

    if (native && !overCap && !overPages && nativeCount < MAX_NATIVE_FILES) {
      // The optimal path: hand the model the real document/image.
      const data = Buffer.from(c.buffer).toString('base64');
      // Label the file so the model knows which attachment is which.
      blocks.push({ type: 'text', text: `Attached ${c.source}: "${c.name}"` });
      if (native.kind === 'pdf') {
        blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } });
      } else {
        blocks.push({ type: 'image', source: { type: 'base64', media_type: native.mime, data } });
      }
      nativeCount++;
      continue;
    }

    // Non-native type, oversized, or native budget exhausted → read as text.
    if (native && overCap) {
      notes.push(`"${c.name}" is large (${Math.round(c.buffer.byteLength / 1024 / 1024)}MB) — read as extracted text rather than the full document.`);
    } else if (native && nativeCount >= MAX_NATIVE_FILES) {
      notes.push(
        `"${c.name}" was read as extracted text — only the first ${MAX_NATIVE_FILES} attachments are sent as full documents. ` +
          `Use the run workspace (case/) or materialize_document to open it in full if you need the original pages.`,
      );
    }
    if (textCount >= MAX_TEXT_FILES) {
      notes.push(
        `"${c.name}" was not inlined — too many attachments. It is listed in case/manifest.json; ` +
          `use materialize_document to open it if you need it.`,
      );
      continue;
    }
    const { text, error } = await toText(c.buffer, c.name, c.mime);
    const body = text || `(could not read this file automatically: ${error}. Tell the user it could not be read.)`;
    const truncated = text.length >= MAX_CHARS_PER_FILE ? '\n\n[truncated — file is longer]' : '';
    textBlocks.push(`### ${c.name} (${c.source})\n${body}${truncated}`);
    textCount++;
  }

  const pathSection = stagedPaths.length
    ? 'The original file(s) are already on disk in your workspace — read, grep, or run tools ' +
      'over them directly, no tool call needed to fetch them:\n' +
      stagedPaths.map((p) => `  ${p.path}   (${p.name})`).join('\n')
    : '';

  const textSection = [
    textBlocks.length
      ? `The user attached the following file(s) to their message. Here is the extracted content of each — treat it as the actual document:\n\n${textBlocks.join('\n\n')}`
      : '',
    pathSection,
  ]
    .filter(Boolean)
    .join('\n\n');

  if (stageSkipped > 0) {
    notes.push(
      `${stageSkipped} attachment(s) were not written to the workspace (byte budget reached or download failed) — ` +
        'call materialize_document with their ids if you need the original files.',
    );
  }

  return { blocks, textSection, notes, stagedPaths };
}
