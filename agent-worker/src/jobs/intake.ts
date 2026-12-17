/**
 * Intake background job: turn an intakeSessions record's raw source (audio /
 * uploaded documents / pasted text) into a transcript + structured summary,
 * then refresh the case-level merged summary. Stages are idempotent — a Cloud
 * Tasks redelivery or user Retry skips work whose output is already persisted
 * (transcript present → no re-transcription).
 */
import { generateObject, generateText } from 'ai';
import type PocketBase from 'pocketbase';
import type { AgentRun } from '../runs.js';
import { config } from '../config.js';
import { jobModel, transcriptionModel, estimateJobCost } from './llm.js';
import { extractTextFromBuffer } from './documents.js';
import { PermanentJobError } from './dispatch.js';
import {
  summarySchema,
  combinedCaseSummarySchema,
  summaryPrompt,
  mergePrompt,
  buildCaseSummary,
  buildNextSteps,
  parseTranscriptIntoSegments,
  TRANSCRIBE_PROMPT,
  type TranscriptSegment,
} from './intake-content.js';
import { resolveSummaryCitations, deriveIntakeItems } from './intake-items.js';

// Allow optional schema fields: OpenAI strict json_schema mode requires every
// property to be `required`, which the intake schemas (many optionals + nested
// optional citations) violate. Shared by the summary and merge calls.
const INTAKE_PROVIDER_OPTIONS = { openai: { strictJsonSchema: false } } as const;

// cases.summary has a 5000-char DB constraint; the formatted rollup can exceed
// it (esp. when merging multiple sessions). Truncate on a paragraph boundary
// so the write always succeeds — the per-session summaries keep the full detail.
const CASE_SUMMARY_MAX = 5000;
function capCaseSummary(text: string): string {
  if (text.length <= CASE_SUMMARY_MAX) return text;
  const slice = text.slice(0, CASE_SUMMARY_MAX - 2);
  const lastBreak = slice.lastIndexOf('\n\n');
  return `${(lastBreak > CASE_SUMMARY_MAX * 0.6 ? slice.slice(0, lastBreak) : slice).trimEnd()}…`;
}

export interface JobContext {
  run: AgentRun;
  runId: string;
  /** User-scoped (run.auth_token) — collection rules are the authorization boundary. */
  pb: PocketBase;
  signal: AbortSignal;
  progress: (p: Record<string, unknown>) => void;
  addCost: (usd: number) => void;
}

export interface JobResult {
  title: string;
  body: string;
  link: string;
  /** Stored on the run's content_json (doc_check/doc_edit results). */
  contentJson?: unknown;
  /** Skip the completion push — the user is watching the surface live. */
  silent?: boolean;
}

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

function checkAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error('cancelled');
}

export async function runIntakeJob(ctx: JobContext): Promise<JobResult> {
  const { pb, signal } = ctx;
  const sessionId = String((ctx.run.payload as any)?.sessionId || '');
  if (!sessionId) throw new PermanentJobError('intake run has no payload.sessionId');

  const session: any = await pb.collection('intakeSessions').getOne(sessionId);
  try {
    return await processSession(ctx, session);
  } catch (err) {
    // Mirror the failure onto the session so the UI shows a Retry affordance
    // even if the user never looks at the run row. Cancellation is not an error.
    if (!signal.aborted) {
      await pb.collection('intakeSessions').update(sessionId, { status: 'error' }).catch(() => {});
    }
    throw err;
  }
}

async function processSession(ctx: JobContext, session: any): Promise<JobResult> {
  const { pb, signal } = ctx;

  let caseType = '';
  if (session.caseId) {
    try {
      caseType = ((await pb.collection('cases').getOne(session.caseId)) as any)?.caseType || '';
    } catch {
      /* non-fatal */
    }
  }

  // ── Stage 1: ensure a transcript (idempotent — skipped when present) ──
  let segments: TranscriptSegment[] = Array.isArray(session.transcript) ? session.transcript : [];
  if (!segments.length) {
    if ((session.sourceType === 'audio_upload' || session.sourceType === 'recording') && session.audioFile) {
      ctx.progress({ stage: 'transcribing' });
      segments = await transcribeAudio(ctx, session);
    } else if (session.sourceType === 'document') {
      ctx.progress({ stage: 'extracting' });
      segments = await extractDocuments(ctx, session);
    }
    if (segments.length) {
      await pb.collection('intakeSessions').update(session.id, { transcript: segments, status: 'processing' });
    }
  }
  if (!segments.length) throw new PermanentJobError('No transcript or source content available for this session');
  checkAborted(signal);

  // ── Stage 2: structured summary ──
  ctx.progress({ stage: 'summarizing' });
  // Cap the prompt: sessions can carry up to 20×50MB documents whose extracted
  // text would blow the model's context window — a guaranteed failure Cloud
  // Tasks would then uselessly retry. ~600k chars ≈ 150k tokens, well within
  // every model tier we run this on.
  const MAX_TRANSCRIPT_CHARS = 600_000;
  let transcriptText = segments.map((s) => s.text).join(' ');
  if (transcriptText.length > MAX_TRANSCRIPT_CHARS) {
    console.warn(`[intake ${session.id}] transcript truncated ${transcriptText.length} → ${MAX_TRANSCRIPT_CHARS} chars for summarization`);
    transcriptText = `${transcriptText.slice(0, MAX_TRANSCRIPT_CHARS)}\n\n[Transcript truncated for length — summarize what is present.]`;
  }
  const result = await generateObject({
    model: jobModel(),
    schema: summarySchema,
    prompt: summaryPrompt(caseType, transcriptText),
    abortSignal: signal,
    // The intake schema is deep and full of optional fields (client details,
    // per-item citations). OpenAI's strict json_schema mode rejects any
    // optional property; disable it so optionals are allowed (the AI SDK still
    // validates the response against the zod schema and retries on mismatch).
    providerOptions: INTAKE_PROVIDER_OPTIONS,
  });
  ctx.addCost(estimateJobCost(config.jobAiModel, result.usage as any));

  // Resolve each model-supplied citation quote to a transcript segment
  // (timestamp + index) so the UI can jump to the source moment.
  const summaryObj = resolveSummaryCitations(result.object as any, segments);
  await pb.collection('intakeSessions').update(session.id, { summary: summaryObj });
  checkAborted(signal);

  // ── Stage 2b: materialize actionable artifacts (intake_items) ──
  // Idempotent: only derive when the session has none yet, so a user's
  // check-off state is never clobbered by a redelivery/Retry. Best-effort —
  // a failure here (e.g. collection not set up) never fails the run.
  try {
    const existing = await pb
      .collection('intake_items')
      .getList(1, 1, { filter: `sessionId = "${session.id}"` });
    if (existing.totalItems === 0) {
      const items = deriveIntakeItems(summaryObj, {
        sessionId: session.id,
        caseId: session.caseId ?? '',
        userId: session.userId ?? ctx.run.user_id,
      });
      for (const item of items) {
        await pb.collection('intake_items').create(item as unknown as Record<string, unknown>);
      }
      if (items.length) console.log(`[intake ${session.id}] derived ${items.length} action item(s)`);
    }
  } catch (err) {
    console.warn(`[intake ${session.id}] intake_items derivation skipped:`, (err as Error).message);
  }
  checkAborted(signal);

  // ── Stage 3: merged case-level summary ──
  // Best-effort: the case-level rollup writes to the shared `cases` record,
  // which can fail for reasons unrelated to this session (e.g. the processor
  // is a case collaborator without update rights, or a field constraint). The
  // session's own summary + action items are already persisted, so a rollup
  // failure must not drop the session into 'error'.
  if (session.caseId) {
    ctx.progress({ stage: 'merging' });
    try {
      await updateCaseSummary(ctx, session.caseId, caseType, session.id);
    } catch (err) {
      const detail = (err as { data?: unknown })?.data;
      console.warn(
        `[intake ${session.id}] case summary rollup failed (session still completes):`,
        (err as Error).message,
        detail ? JSON.stringify(detail) : '',
      );
    }
  }

  // Flip status to completed after merge stage (whether or not it ran)
  await pb.collection('intakeSessions').update(session.id, { status: 'completed' });
  ctx.progress({ stage: 'done' });
  const overview = (result.object as any)?.overview || 'Summary ready.';
  return {
    title: 'Intake processing complete',
    body: overview,
    link: `/dashboard/${session.caseId}/intake/${session.id}`,
  };
}

async function transcribeAudio(ctx: JobContext, session: any): Promise<TranscriptSegment[]> {
  const { pb } = ctx;
  const audioUrl = pb.files.getURL(session, session.audioFile);
  const res = await fetch(audioUrl);
  if (!res.ok) throw new Error(`Failed to download audio file (HTTP ${res.status})`);
  const audioBase64 = Buffer.from(await res.arrayBuffer()).toString('base64');
  const ext = String(session.audioFile).split('.').pop()?.toLowerCase() || 'webm';

  const result = await generateText({
    model: transcriptionModel(),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'file', data: audioBase64, mediaType: AUDIO_MIME[ext] || 'audio/webm' },
          { type: 'text', text: TRANSCRIBE_PROMPT },
        ],
      },
    ],
    abortSignal: ctx.signal,
  });
  ctx.addCost(estimateJobCost(config.transcribeModel, result.usage as any));
  return parseTranscriptIntoSegments(result.text);
}

async function extractDocuments(ctx: JobContext, session: any): Promise<TranscriptSegment[]> {
  const { pb } = ctx;
  const files: string[] = Array.isArray(session.documents)
    ? session.documents
    : session.documents
      ? [session.documents]
      : [];
  if (!files.length) throw new Error('No documents attached to this session');

  const texts: string[] = [];
  for (const fileName of files) {
    checkAborted(ctx.signal);
    try {
      const res = await fetch(pb.files.getURL(session, fileName));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const extracted = await extractTextFromBuffer(await res.arrayBuffer(), fileName, '');
      texts.push(`--- ${fileName} ---\n${extracted.text || '[Error: Could not extract text from this file]'}`);
    } catch (err) {
      console.error(`[intake] failed to extract ${fileName}:`, (err as Error).message);
      texts.push(`--- ${fileName} ---\n[Error: Could not extract text from this file]`);
    }
  }

  const fullText = texts.join('\n\n');
  const paragraphs = fullText.split(/\n\n+/).filter((p) => p.trim());
  await pb
    .collection('intakeSessions')
    .update(session.id, { metadata: { ...(session.metadata || {}), documentNames: files, documentCount: files.length } })
    .catch(() => {});
  return paragraphs.map((text, i) => ({ text: text.trim(), timestamp: 0, chunkIndex: i }));
}

/**
 * Port of updateCaseSummary from the former app/api/intake/summary/route.ts
 * (routes removed in this branch; prompts/schemas now live here) — merge all
 * completed sessions of the case into cases.summary / cases.nextSteps.
 */
/**
 * `includeSessionId` pins the session currently being processed into the merge:
 * its status is still 'processing' at merge time (it flips to 'completed' only
 * after this stage so the UI can show the merging step), so the status filter
 * alone would exclude the very summary that was just written.
 */
async function updateCaseSummary(ctx: JobContext, caseId: string, caseType: string, includeSessionId?: string): Promise<void> {
  const { pb } = ctx;
  const sessions = await pb.collection('intakeSessions').getFullList({
    filter: includeSessionId
      ? `caseId = "${caseId}" && (status = "completed" || id = "${includeSessionId}")`
      : `caseId = "${caseId}" && status = "completed"`,
    sort: 'created',
    fields: 'id,title,summary,created,duration',
  });
  const completed = sessions.filter((s: any) => s.summary);
  if (!completed.length) return;

  if (completed.length === 1) {
    const only = completed[0] as any;
    await pb.collection('cases').update(caseId, {
      summary: capCaseSummary(buildCaseSummary(only.summary, only.title, only.created)),
      nextSteps: buildNextSteps(only.summary.nextSteps || []),
    });
    return;
  }

  const sessionBlocks = completed.map((s: any, i: number) => {
    const formatted = buildCaseSummary(s.summary, s.title, s.created);
    return `=== INTAKE SESSION ${i + 1}: "${s.title}" (${new Date(s.created).toLocaleDateString()}) ===\n${formatted}`;
  });
  const combined = await generateObject({
    model: jobModel(),
    schema: combinedCaseSummarySchema,
    prompt: mergePrompt(caseType, completed.length, sessionBlocks),
    abortSignal: ctx.signal,
    providerOptions: INTAKE_PROVIDER_OPTIONS,
  });
  ctx.addCost(estimateJobCost(config.jobAiModel, combined.usage as any));
  const merged = combined.object as any;

  const sections: string[] = [];
  sections.push(`UNIFIED CASE SUMMARY (${completed.length} intake sessions)\n${merged.overview}`);

  if (merged.sessions.length > 0) {
    sections.push(`INTAKE SESSIONS:\n${merged.sessions.map((s: any) => `- ${s.title} (${s.date}): ${s.keyContribution}`).join('\n')}`);
  }

  if (merged.clientInfo) {
    sections.push(`CLIENT: ${merged.clientInfo}`);
  }

  if (merged.allParties.length > 0) {
    sections.push(`ALL PARTIES:\n${merged.allParties.map((p: string) => `- ${p}`).join('\n')}`);
  }

  if (merged.unifiedTimeline.length > 0) {
    sections.push(`UNIFIED TIMELINE:\n${merged.unifiedTimeline.map((t: string) => `- ${t}`).join('\n')}`);
  }

  if (merged.allKeyFacts.length > 0) {
    sections.push(`KEY FACTS (ALL SESSIONS):\n${merged.allKeyFacts.map((f: string) => `- ${f}`).join('\n')}`);
  }

  if (merged.allEvidence.length > 0) {
    sections.push(`EVIDENCE:\n${merged.allEvidence.map((e: string) => `- ${e}`).join('\n')}`);
  }

  if (merged.allFinancials.length > 0) {
    sections.push(`FINANCIALS:\n${merged.allFinancials.map((f: string) => `- ${f}`).join('\n')}`);
  }

  if (merged.allLegalIssues.length > 0) {
    sections.push(`LEGAL ISSUES:\n${merged.allLegalIssues.map((i: string) => `- ${i}`).join('\n')}`);
  }

  if (merged.clientObjectives.length > 0) {
    sections.push(`CLIENT OBJECTIVES:\n${merged.clientObjectives.map((o: string) => `- ${o}`).join('\n')}`);
  }

  if (merged.allMissingInfo.length > 0) {
    sections.push(`STILL MISSING:\n${merged.allMissingInfo.map((m: string) => `- ${m}`).join('\n')}`);
  }

  if (merged.resolvedFromPrior.length > 0) {
    sections.push(`RESOLVED FROM EARLIER SESSIONS:\n${merged.resolvedFromPrior.map((r: string) => `- ${r}`).join('\n')}`);
  }

  if (merged.discrepancies.length > 0) {
    sections.push(`⚠ DISCREPANCIES BETWEEN SESSIONS:\n${merged.discrepancies.map((d: string) => `- ${d}`).join('\n')}`);
  }

  if (merged.allDeadlines.length > 0) {
    sections.push(`DEADLINES:\n${merged.allDeadlines.map((d: string) => `- ${d}`).join('\n')}`);
  }

  sections.push(`RISK ASSESSMENT: ${merged.riskAssessment}`);

  if (merged.allNextSteps.length > 0) {
    sections.push(`NEXT STEPS:\n${merged.allNextSteps.map((s: string) => `- ${s}`).join('\n')}`);
  }

  await pb.collection('cases').update(caseId, {
    summary: capCaseSummary(sections.join('\n\n')),
    nextSteps: merged.allNextSteps.join('\n'),
  });
}
