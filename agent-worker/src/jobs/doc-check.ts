/**
 * Proactive document check (unified-docs spec §4): a cheap Haiku pass over an
 * editable doc when it's opened. Flags inconsistent defined terms, missing
 * standard clauses for the document type, odd dates/amounts, and unresolved
 * placeholders. Result lands in the run's content_json:
 *   { issues: [{severity, title, detail, quote}], contentHash }
 * The app dedupes by contentHash so a doc is only re-checked when it changed.
 */
import { generateText, type JSONContent } from '@tiptap/core';
import { config } from '../config.js';
import { getCollabExtensions } from '../collab-extensions.js';
import { claudeOneShot, parseModelJson } from './claude-call.js';
import { PermanentJobError } from './dispatch.js';
import type { JobContext, JobResult } from './intake.js';

const MAX_DOC_CHARS = 60_000;

export interface DocCheckIssue {
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  /** Short verbatim quote from the doc locating the issue (may be ''). */
  quote: string;
}

const SYSTEM = `You are LISA, a meticulous legal document reviewer. You receive the plain text of a legal document a lawyer just opened. Scan it for concrete, actionable problems:

- inconsistent or undefined defined terms (used but never defined, defined twice, capitalization drift)
- clauses a document of this type would normally contain but that are missing
- suspicious dates, amounts, or cross-references (impossible dates, mismatched numbers, references to sections that don't exist)
- unresolved placeholders ([●], [NAME], TBD, lorem ipsum, template braces)
- obvious internal contradictions

Reply with ONLY a JSON object, no prose:
{"issues": [{"severity": "high"|"medium"|"low", "title": "<short>", "detail": "<1-2 sentences>", "quote": "<short verbatim quote from the document, or empty string>"}]}

At most 8 issues, most important first. If the document looks clean, return {"issues": []}. Never invent issues to fill space.`;

export async function runDocCheckJob(ctx: JobContext): Promise<JobResult> {
  const payload = (ctx.run.payload ?? {}) as { docId?: string; contentHash?: string };
  const docId = payload.docId;
  if (!docId) throw new PermanentJobError('doc_check payload missing docId');

  // User-scoped read — collection rules stay the authorization boundary.
  const doc = await ctx.pb.collection('editor_docs').getOne(docId);
  let text = '';
  try {
    text = generateText(doc.content as JSONContent, getCollabExtensions());
  } catch {
    throw new PermanentJobError('document content could not be parsed');
  }
  if (!text.trim()) {
    return {
      title: 'Document check',
      body: 'Document is empty',
      link: '',
      contentJson: { issues: [], contentHash: payload.contentHash ?? '' },
      silent: true,
    };
  }

  const { text: raw, costUsd } = await claudeOneShot({
    prompt: `Document title: ${doc.title}\n\nDocument text:\n"""\n${text.slice(0, MAX_DOC_CHARS)}\n"""`,
    system: SYSTEM,
    model: config.subagentModel, // haiku tier
    signal: ctx.signal,
  });
  ctx.addCost(costUsd);

  let issues: DocCheckIssue[] = [];
  try {
    const parsed = parseModelJson<{ issues?: DocCheckIssue[] }>(raw);
    issues = (parsed.issues ?? [])
      .filter((i) => i && typeof i.title === 'string')
      .slice(0, 8)
      .map((i) => ({
        severity: i.severity === 'high' || i.severity === 'medium' ? i.severity : 'low',
        title: String(i.title).slice(0, 200),
        detail: String(i.detail ?? '').slice(0, 600),
        quote: String(i.quote ?? '').slice(0, 300),
      }));
  } catch (err) {
    throw new PermanentJobError(`doc check returned unparseable output: ${(err as Error).message}`);
  }

  return {
    title: 'Document check',
    body: issues.length ? `${issues.length} issue(s) found` : 'No issues found',
    link: '',
    contentJson: { issues, contentHash: payload.contentHash ?? '' },
    silent: true, // the user is looking at the doc — no push notification
  };
}
