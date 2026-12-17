/**
 * Table-review background job: extract every requested (row × column) cell.
 *
 * Speed design:
 *  - A continuous worker pool (runPool) keeps `reviewConcurrency` extractions
 *    in flight at once, so one slow cell never stalls the rest behind a barrier
 *    the way lockstep batching did.
 *  - Each distinct document's text is fetched + parsed ONCE per run (via
 *    createAsyncCache) and reused across all of its columns — previously the
 *    same file was downloaded and re-parsed for every cell (×columns waste).
 *  - Results stream to the tableReview record on a throttled flush, so cells
 *    appear in the UI within ~1s of completing rather than per batch of 6.
 *
 * Flushes are read-merge-write (mergeCellResults skips cells the user filled or
 * locked since) and serialized through a single chain so they never race each
 * other. Because buildWorkList skips filled cells, a retry/re-run resumes.
 */
import { generateText } from 'ai';
import type PocketBase from 'pocketbase';
import { config } from '../config.js';
import { jobModel, estimateJobCost } from './llm.js';
import { fetchDocumentText } from './documents.js';
import { createAsyncCache, runPool } from './concurrency.js';
import { buildWorkList, mergeCellResults, type WorkItem, type CellResult } from './review-cells.js';
import { PermanentJobError } from './dispatch.js';
import type { JobContext, JobResult } from './intake.js';

type DocText = Awaited<ReturnType<typeof fetchDocumentText>>;

export async function runReviewJob(ctx: JobContext): Promise<JobResult> {
  const { pb, signal } = ctx;
  const payload = (ctx.run.payload as any) || {};
  const tableId = String(payload.tableId || '');
  if (!tableId) throw new PermanentJobError('review run has no payload.tableId');

  const table: any = await pb.collection('tableReview').getOne(tableId);
  const work = buildWorkList(table.rows || [], table.columns || [], payload.columnIds, payload.rowIds);
  const link = `/dashboard/${table.caseId}/review/${tableId}`;

  const failed: Array<{ rowId: string; columnId: string; error: string }> = [];
  let completed = 0;
  ctx.progress({ total: work.length, completed, failed });
  if (!work.length) {
    return { title: 'Review extraction complete', body: 'All requested cells already had values.', link };
  }

  // Fetch + parse each document once, shared across all its cells.
  const getDoc = createAsyncCache<DocText>((documentId) => fetchDocumentText(pb, documentId));

  // Throttled, serialized streaming flush: completed cells accumulate in
  // `pending` and are written to PB on a single non-overlapping chain, at most
  // once per reviewFlushMs. A failed write requeues its cells for a later/final
  // attempt rather than dropping them.
  let pending: CellResult[] = [];
  let flushChain: Promise<void> = Promise.resolve();
  let lastFlushAt = 0;
  const queueFlush = (force: boolean) => {
    flushChain = flushChain
      .then(async () => {
        if (!pending.length) return;
        if (!force && Date.now() - lastFlushAt < config.reviewFlushMs) return;
        const batch = pending;
        pending = [];
        try {
          await flushCellResults(pb, tableId, batch);
          lastFlushAt = Date.now();
        } catch (err) {
          pending = batch.concat(pending); // requeue; final flush retries
          throw err;
        }
      })
      .catch(() => {
        /* transient chain errors are retried by later/final flushes */
      });
  };

  await runPool(
    work,
    config.reviewConcurrency,
    async (item) => {
      const doc = await getDoc(item.documentId);
      const res = await extractCell(ctx, item, doc);
      if (res.success) {
        pending.push({ rowId: item.rowId, columnId: item.columnId, value: res.value, citation: res.citation });
      } else {
        failed.push({ rowId: item.rowId, columnId: item.columnId, error: (res.error || 'extraction failed').slice(0, 500) });
      }
      completed++;
      ctx.progress({ total: work.length, completed, failed });
      queueFlush(false);
    },
    { signal },
  );

  // Drain: wait for any queued flush, then force-write whatever remains. This
  // final flush is allowed to throw so a genuine persistence failure fails the
  // run (and is retried) instead of silently losing extracted cells.
  await flushChain;
  if (pending.length) {
    const batch = pending;
    pending = [];
    await flushCellResults(pb, tableId, batch);
  }

  const succeeded = completed - failed.length;
  return {
    title: signal.aborted ? 'Review extraction stopped' : 'Review extraction complete',
    body: `${succeeded} of ${work.length} cells extracted${failed.length ? `, ${failed.length} failed` : ''}.`,
    link,
  };
}

/**
 * One cell: given the (cached) document text, ask the model for {value,
 * citation}. Never throws for model problems — returns success:false so one bad
 * cell can't sink the run. Port of extractSingle in app/api/review/extract.
 */
async function extractCell(
  ctx: JobContext,
  item: WorkItem,
  doc: DocText,
): Promise<{ success: boolean; value: string; citation: string; error?: string }> {
  const docText = doc.text || `Document: ${doc.fileName || item.documentName || item.documentId}`;

  let formatInstruction = '';
  if (item.format === 'yes-no') formatInstruction = 'Respond with exactly "Yes" or "No".';
  else if (item.format === 'date') formatInstruction = 'Respond with the date in YYYY-MM-DD format.';
  else if (item.format === 'number' || item.format === 'currency')
    formatInstruction = 'Respond with only the numeric value (no currency symbols or text).';
  else if (item.format === 'bulleted-list') formatInstruction = 'Respond with each item on a new line.';

  const systemPrompt = `You are an expert legal document analyst. Your task is to extract specific information from documents with precision.

You MUST respond in this exact JSON format:
{
  "value": "<the extracted value>",
  "citation": "<the exact quote or passage from the document that supports your answer, max 300 chars>"
}

Rules:
- "value" must contain only the extracted data, clean and concise
- "citation" must be a verbatim excerpt from the document text that supports your extraction
- If the information is not found, set value to "N/A" and citation to "Not found in document"
${formatInstruction ? `- ${formatInstruction}` : ''}
- Return ONLY valid JSON, no markdown or extra text`;

  const userPrompt = `${item.prompt}

Document content:
${docText}

File name: ${doc.fileName || item.documentName}

Extract the "${item.columnId}" from this document.`;

  try {
    const result = await generateText({
      model: jobModel(),
      system: systemPrompt,
      prompt: userPrompt,
      temperature: 0.2,
      abortSignal: ctx.signal,
    });
    ctx.addCost(estimateJobCost(config.jobAiModel, result.usage as any));

    let value = '';
    let citation = '';
    try {
      const jsonStr = result.text.trim().replace(/^```json?\s*/i, '').replace(/\s*```$/i, '').trim();
      const parsed = JSON.parse(jsonStr);
      value = String(parsed.value || '').trim();
      citation = String(parsed.citation || '').trim();
    } catch {
      value = result.text.trim();
    }
    return { success: true, value, citation };
  } catch (err) {
    return { success: false, value: 'N/A', citation: '', error: (err as Error).message };
  }
}

/**
 * Read-merge-write with retry: re-read the record so we merge onto the LATEST
 * rows (the user may have edited cells since), apply only our results into
 * still-empty cells, write back. Retried on transient PB errors.
 */
async function flushCellResults(pb: PocketBase, tableId: string, results: CellResult[]): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fresh: any = await pb.collection('tableReview').getOne(tableId);
      const { rows } = mergeCellResults(fresh.rows || [], results);
      await pb.collection('tableReview').update(tableId, { rows });
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw new Error(`failed to persist extracted cells: ${(lastErr as Error)?.message ?? lastErr}`);
}
