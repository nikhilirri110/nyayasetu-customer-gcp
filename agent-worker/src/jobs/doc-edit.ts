/**
 * "Ask LISA to edit" (unified-docs spec §4): a Sonnet-tier single call that
 * revises a document per the user's instruction and returns the COMPLETE
 * revised HTML in content_json.html. The app diffs it against the current
 * content and presents a redline for accept/reject — this job never writes
 * to the document itself.
 *
 * Replaces the old OpenAI /api/editor/revise route; runs on the orchestrator
 * (Sonnet) model tier per the spec.
 */
import { config } from '../config.js';
import { claudeOneShot } from './claude-call.js';
import { PermanentJobError } from './dispatch.js';
import type { JobContext, JobResult } from './intake.js';

const MAX_HTML_CHARS = 300_000;
const MAX_INSTRUCTION_CHARS = 2_000;

const SYSTEM = `You are LISA, an expert legal-document editor. You receive an HTML document and an instruction. Apply the instruction faithfully and return the COMPLETE revised document as HTML.

Rules:
- Return ONLY the revised HTML. No prose, no markdown fences, no explanations.
- Preserve everything the instruction doesn't ask you to change — formatting, headings, lists, tables, links.
- Use the same HTML vocabulary as the input (p, h1-h6, ul/ol/li, blockquote, table, strong, em, u, s, a, span).
- Keep defined terms, cross-references, and numbering consistent after your edits.`;

export async function runDocEditJob(ctx: JobContext): Promise<JobResult> {
  const payload = (ctx.run.payload ?? {}) as { html?: string; instruction?: string };
  const html = payload.html;
  const instruction = payload.instruction?.trim();
  if (!html || !instruction) throw new PermanentJobError('doc_edit payload missing html/instruction');
  if (html.length > MAX_HTML_CHARS) throw new PermanentJobError('document too large to revise');
  if (instruction.length > MAX_INSTRUCTION_CHARS) throw new PermanentJobError('instruction too long');

  const { text, costUsd } = await claudeOneShot({
    prompt: `Instruction: ${instruction}\n\nDocument HTML:\n${html}`,
    system: SYSTEM,
    model: config.orchestratorModel, // sonnet tier
    signal: ctx.signal,
  });
  ctx.addCost(costUsd);

  // Strip accidental wrapping despite the instruction: prefer the contents of
  // a ```html fence anywhere in the reply (models sometimes prefix prose like
  // "Here is the revised document:"), else drop anything before the first tag.
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)\s*```/i);
  let revised = (fenced ? fenced[1] : text).trim();
  if (!fenced) {
    const firstTag = revised.indexOf('<');
    if (firstTag > 0) revised = revised.slice(firstTag).trim();
  }
  if (!revised) throw new PermanentJobError('model returned an empty revision');

  return {
    title: 'Document revision',
    body: 'Revision ready for review',
    link: '',
    contentJson: { html: revised },
    silent: true,
  };
}
