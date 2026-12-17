/**
 * Vault indexing as a durable background job.
 *
 * Indexing is exactly the shape this job system was built for: minutes of work,
 * an external API that can rate-limit, and a result nobody is watching a spinner
 * for. Running it here rather than in an upload handler means a 300-document
 * matter indexes reliably, retries on a transient failure, and bills its (tiny)
 * embedding cost to the same meter as everything else.
 *
 * Two shapes, chosen by payload:
 *
 *   { documentId }  index one document — enqueued right after an upload
 *   { caseId }      index everything in a matter that needs it — the
 *                   "Index this vault" button, and the backfill path for
 *                   documents that predate deep search
 *
 * Re-indexing is content-addressed (indexer.ts), so the whole-case form is cheap
 * to re-run and safe to enqueue liberally.
 */
import { PermanentJobError } from './dispatch.js';
import type { JobContext, JobResult } from './intake.js';
import { getAdmin } from '../pocketbase.js';
import { indexCase, indexDocument } from '../retrieval/indexer.js';
import { embeddingsAvailable } from '../retrieval/embeddings.js';
import { invalidateCaseIndex } from '../retrieval/search.js';

export async function runIndexVaultJob(ctx: JobContext): Promise<JobResult> {
  const payload = (ctx.run.payload ?? {}) as { documentId?: string; caseId?: string; force?: boolean };
  const caseId = payload.caseId || ctx.run.case_id || '';

  if (!embeddingsAvailable()) {
    // Not a failure: the deployment simply has no embeddings key, and deep
    // search degrades to keyword. Saying so plainly beats a red run row.
    return {
      title: 'Vault indexing skipped',
      body: 'Deep search is not configured on this server (no embeddings key).',
      link: caseId ? `/dashboard/${caseId}/vault` : '/dashboard',
      silent: true,
    };
  }

  // Indexing writes to collections with no API rules, so it needs the superuser
  // client. The AUTHORIZATION for it was done by the producer: the app only
  // enqueues this job for a case the caller can already write to.
  const admin = await getAdmin();
  if (!admin) throw new PermanentJobError('vault indexing requires a PocketBase superuser client');

  if (payload.documentId) {
    const result = await indexDocument(admin, payload.documentId, {
      force: payload.force,
      orgId: (ctx.run as { org_id?: string }).org_id,
      signal: ctx.signal,
    });
    ctx.addCost(result.costUsd);
    invalidateCaseIndex(caseId || undefined);
    return {
      title: 'Document indexed',
      body:
        result.status === 'indexed'
          ? `Indexed into ${result.chunkCount} searchable passages.`
          : `Not indexed (${result.status})${result.note ? `: ${result.note}` : ''}.`,
      link: caseId ? `/dashboard/${caseId}/vault` : '/dashboard',
      contentJson: result,
      // One document finishing is not news; the user uploaded it seconds ago and
      // is still looking at the vault.
      silent: true,
    };
  }

  if (!caseId) throw new PermanentJobError('index payload needs either documentId or caseId');

  ctx.progress({ stage: 'indexing', caseId });
  const { results, totalCostUsd } = await indexCase(admin, caseId, {
    force: payload.force,
    orgId: (ctx.run as { org_id?: string }).org_id,
    signal: ctx.signal,
  });
  ctx.addCost(totalCostUsd);
  invalidateCaseIndex(caseId);

  const indexed = results.filter((r) => r.status === 'indexed');
  const failed = results.filter((r) => r.status === 'failed');
  const unsupported = results.filter((r) => r.status === 'unsupported');
  const chunks = indexed.reduce((sum, r) => sum + r.chunkCount, 0);

  const parts = [`${indexed.length} document(s) indexed into ${chunks} passages`];
  if (results.length - indexed.length - failed.length - unsupported.length > 0) {
    parts.push(`${results.length - indexed.length - failed.length - unsupported.length} already up to date`);
  }
  if (unsupported.length) parts.push(`${unsupported.length} had no readable text`);
  if (failed.length) parts.push(`${failed.length} failed`);

  return {
    title: 'Vault indexed for deep search',
    body: parts.join(' · '),
    link: `/dashboard/${caseId}/vault`,
    contentJson: { results, totalCostUsd },
  };
}
