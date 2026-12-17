# Scalable File Attachments & Agentic Document Editing — Design

**Date:** 2026-07-31
**Status:** Approved
**Supersedes (partially):** the inline-base64 attachment path (`agent-worker/src/lib/attachments.ts`),
the re-generation edit path (`lib/document-generator/modifier.ts`)

## Problem

Attaching more than a couple of files to the assistant fails in production. Diagnosis
found five stacked walls, not one bug:

1. **`agent_runs.input_message` is capped at 5,000,000 bytes** (verified in the prod PB
   schema). The browser base64-encodes every attached file into the JSON body, and base64
   + JSON escaping inflates ~1.37×, so **all direct attachments combined must stay under
   ~3.6 MB raw**. Past that `createRun` throws a PocketBase validation error and
   `/api/assistant` returns 500. Meanwhile `documents.file` allows 50 MB — a file you can
   upload to the Vault can never be attached to a message.
2. **No client-side cap.** `components/assistant-chat.tsx:2985` sets `globalDrop multiple`
   with no `maxFiles`/`maxFileSize`.
3. **Cloud Run's 32 MiB request body limit** on `/api/assistant`.
4. **"Prompt is too long"** — 6 confirmed failed runs in prod. `message-attachments.ts`
   inlines up to 8 native PDF blocks, and every block is re-sent on *every* agent step.
5. **Worker OOM.** The worker runs at 1 CPU / 1 GiB. Each file is held as an ArrayBuffer
   *and* simultaneously re-encoded to a base64 string
   (`message-attachments.ts:188`). Prod already shows runs marked
   `Run orphaned in 'running' (worker instance terminated before completion)`.

Separately, `/tmp` on Cloud Run is **tmpfs and counts against the memory limit**, so the
run workspace at `/tmp/runs/<runId>` is literally RAM.

### The deeper problem: extraction is never cached

`readDocumentText` (`agent-worker/src/tools/pocketbase-tools.ts:67`) downloads the file and
re-parses it — **and re-runs Claude vision OCR on scanned PDFs** — on *every read*.
Sampling 500 of 1,665 prod documents: **0 have cached extracted text**. An 80-document case
therefore costs 80 downloads and up to 80 vision-OCR calls *per message*. This, not
storage, is why the case-wide corpus is unreachable.

### The editing problem

`lib/document-generator/modifier.ts:7` states its own design: *"Re-generation, not XML
editing. Uses mammoth for extraction."* docx → HTML → **a brand-new docx** destroys
numbering, headers/footers, footnotes, comments, tracked changes, section properties and
all embedded media. `doc-edit.ts:31` caps at 300,000 chars and asks the model to return the
**complete** revised HTML — O(document) output tokens per edit.

## Measured context (prod, 2026-07-31)

| Metric | Value |
|---|---|
| Documents with cached extracted text | **0 of 500 sampled** |
| Total bytes (500 docs) | 318 MB — avg 650 KB, max 15 MB |
| Distinct cases | 50 |
| Largest single case | **80 documents** |
| nginx (openresty) body ceiling | **~80–85 MB** (80 MB → 400, 85 MB → 413) |
| `documents.file` maxSize | 50 MB |
| Worker Cloud Run | 1 CPU / 1 GiB, timeout 3600, maxScale 10 |

An 80-document case is ~52 MB of binary and **~3 MB of extracted text**.

## Decisions (user-approved)

1. **Target scale:** hundreds of files / the whole case vault.
2. **Direct chat attachments upload into the case Vault, visible** — one storage path for
   everything.
3. **No bucket mount.** Cloud Run GCS volume mounts are per-*revision*, not per-request, so
   a warm container would hold one static mount of the entire bucket; and PocketBase lays
   files out as `pbc_3332084752/<recordId>/<filename>`, flat by record, so there is no
   per-case prefix to scope with `only-dir` anyway. Instead, files are materialized into
   the run workspace fetched **with the user's own PocketBase token**, making PB's access
   rules the isolation boundary.
4. **Approach A — case workspace:** cache extracted text once, materialize the case's text
   corpus as real files, lazy-fetch original binaries on demand.
5. **Lazy extraction**, not an upfront backfill of the 1,665 existing documents.
6. **Word tracked changes** (`<w:ins>`/`<w:del>`) for agent edits.
7. **50 MB file limit accepted** — nginx's ceiling already clears it, so **no PocketBase
   host config change is required**.

## Architecture

Core principle: **bytes never travel through the database or the prompt.** They live in
GCS via PocketBase, are referenced by id, and become real files only inside an isolated
per-run workspace.

### 1. Upload path

On drop, the browser uploads each file **directly to PocketBase** as a `documents` record
(multipart, ~4 in parallel, per-file progress), into an auto-created "Chat attachments"
folder scoped to the case. The POST to `/api/assistant` then carries **only `{id, name}`
references** — the shape the Vault picker already sends.

- Direct-attach and Vault-attach collapse into **one** code path.
  `agent-worker/src/lib/attachments.ts` and the base64 branch of `message-attachments.ts`
  are deleted, not patched.
- `input_message` drops from megabytes to a few hundred bytes; the 5 MB cap stops
  mattering rather than being raised.
- Uploads go browser → PocketBase directly, bypassing Next.js, so **Cloud Run's 32 MiB
  limit never applies**. The ceiling becomes `documents.file` (50 MB).
- The composer gains the `maxFiles`/`maxFileSize` props it currently omits, so oversized
  files are rejected in the UI rather than failing as an opaque 500.

### 2. Extraction cache

New `document_text` collection — `document` (relation), `text`, `method` (`text`|`ocr`),
`chars`, `status`, `extracted_at`. Deliberately **not** a field on `documents`, because
PocketBase returns all fields by default and an 80-doc Vault listing would then drag ~3 MB
of text with it.

Populated two ways:
- **At upload**, as a durable background job — `kind: 'extract'` slots into the existing
  `createJobRun` machinery alongside `intake`/`review`/`doc_check`.
- **Lazily on first read** when missing — how the 1,665 existing documents warm up without
  an upfront bill.

`readDocumentText` checks the cache first, falling back to download-and-parse. An
80-document case goes from 80 downloads + up to 80 OCR calls per message to one indexed
query.

### 3. Run workspace

```
/tmp/runs/<runId>/
  .claude/skills/…          (existing)
  case/
    manifest.json           every doc: id, name, category, bytes, pages, has_text
    0001-demand-letter.txt  cached extracted text, one file per doc  (~3 MB total)
    …
  attachments/
    <docId>/                unzipped docx — document.xml, media/, styles.xml
    <docId>.md              anchored projection — what the agent edits
  out/                      work product
```

Only the current case's documents are ever written here. `manifest.json` is injected into
the prompt (~80 lines) so the agent knows what exists without reading anything;
`materialize_document(id)` pulls a single original on demand.

### 4. Agentic docx editing

The exploitable fact: **a .docx is a ZIP, and in a large one most bytes are
`word/media/`.** The text in `word/document.xml` is typically under 5 MB.

1. **Unzip** into `attachments/<docId>/`.
2. **Project** `word/document.xml` into an editable text file, one block per `<w:p>` with a
   stable anchor:
   ```
   ¶p001  IN THE SUPERIOR COURT OF THE STATE OF CALIFORNIA
   ¶p002  Plaintiff ACME CORP., by and through its attorneys, alleges:
   ¶p003  1. Defendant breached the agreement on March 3, 2025.
   ```
   Media, styles and numbering never appear in it.
3. **Agent edits the projection** with the ordinary `Edit` tool — targeted string
   replacement and a real unified diff. The file is a few hundred KB regardless of the
   source docx's size.
4. **Write back surgically** as tracked changes: each changed line resolves to its `<w:p>`,
   and the edit is written as `<w:ins>`/`<w:del>` revision markup so the lawyer opens a
   native Word redline and accepts/rejects per change. The original text survives inside
   the file — an edit is never destructive.
5. **Rezip in place** with `yauzl`/`yazl` using **raw entry passthrough**: media entries are
   copied still-compressed, never decompressed and re-deflated. Only `word/document.xml` is
   replaced.

**Fidelity:** styles, numbering, headers/footers, footnotes, images and section properties
are never regenerated — they are untouched bytes. Strictly better than the current mammoth
path at any size.

**Cost:** context scales with the document's *text*, not its byte size; an edit costs the
changed lines, not a full rewrite. This is what retires "Prompt is too long".

**Known limitation:** Word often splits a sentence across multiple `<w:r>` runs. Rewriting
an edited paragraph can flatten *intra*-paragraph mixed formatting (e.g. one bolded word)
— **in edited paragraphs only**; untouched paragraphs keep everything. Run-preserving
alignment is a follow-up refinement, not v1.

**Scope of v1 operations:** edit paragraph text, insert paragraph, delete paragraph. Table
cells contain `<w:p>` so cell edits come along for free. Structural table/section
restructuring is out of scope.

### 5. Isolation on warm containers

- Workspace keyed by `runId` — no cross-run collision.
- **Extend the `PreToolUse` hook from `Bash|Write|Edit|NotebookEdit` to also cover
  `Read|Glob|Grep`**, resolving through `fs.realpath` to close the symlink gap that
  `isInside()` documents at `hooks.ts:65`. Reads are entirely uncontained today.
- Sweep `/tmp/runs/*` on container start (crashed predecessors) plus `finally` cleanup per
  run.

### 6. Memory & timeouts

- Worker **1 GiB → 4 GiB, CPU 1 → 2**. `/tmp` is tmpfs, so an unzipped 50 MB docx is RAM.
  At 210 runs total and per-request-second billing this is a rounding error.
- Stream downloads to disk; **never base64 a whole file into a string again**.
- Bounded concurrency (~4) on materialization.
- The 300 s `maxDuration` stream drop: the run is already durable, so the client reconnects
  via the existing `[id]/stream` route instead of treating stream-end as failure.

### 7. Prompt discipline

Native document blocks capped at ~3, only for files attached to *this* message, only under
page/byte caps. Everything else is reachable through the workspace rather than the prompt.

## Testing

Vitest, against the existing `agent-worker/__tests__` setup:

- **Projection round-trip fidelity** — unzip → project → write back unchanged → assert
  byte-identical ZIP entries.
- **Tracked-changes markup validity** — `<w:ins>`/`<w:del>` well-formed, carry author/date,
  and Word-openable.
- **Anchor resolution against split runs** — a sentence spread over several `<w:r>` still
  resolves to one paragraph.
- **Workspace containment** — `Read`/`Glob` outside cwd are denied, including via symlink.
- **Cache-hit behaviour** in `readDocumentText` — a second read issues no download.
- **Upload path** — oversized file rejected client-side; `input_message` stays small.

## Out of scope

- Raising the nginx / PocketBase size ceilings (50 MB accepted).
- Signed-URL direct-to-GCS upload.
- Backfilling extracted text for the 1,665 existing documents.
- Run-preserving intra-paragraph formatting on edited paragraphs.
- GKE migration — no longer needed, since there is no bucket mount.
