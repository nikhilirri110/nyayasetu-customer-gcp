// Nyaya Setu's answers in the background, shared by phone calls and the voice panel.
//
// ask_lisa takes one to four minutes. Held open as a live tool call, the
// answer was lost whenever the caller spoke while waiting (the live model
// cancels the call and the late result had nowhere to go) and the caller sat
// in silence. Now the tool returns at once ("Nyaya Setu has started"), the job runs
// here, short progress notes keep the line alive, and the answer is sent as a
// [Nyaya Setu note] the model relays. A job survives interruptions and session
// reconnects; on the phone, one still running at hang-up becomes a call back.

export const NOTE = '[Nyaya Setu note]';

export type AskJob = {
  id: string;
  question: string;
  matter: string;
  at: number;
  nudges: number;
  timer: NodeJS.Timeout | null;
  /** The lawyer asked to be phoned with this answer (voice panel call_when_ready). */
  callWhenReady?: boolean;
};

/** How often a quiet wait gets a "still reading" note, and how many at most. */
export const NUDGE_EVERY_MS = 40_000;
export const MAX_NUDGES = 6;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function sameQuestion(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

const q = (s: string) => JSON.stringify(s.length > 200 ? s.slice(0, 199) + '…' : s);

export function startedResult(job: AskJob) {
  return {
    status: 'ok',
    message: `Nyaya Setu has started on this and is reading the documents now. It usually takes a minute or two. Tell them so in one short sentence and keep them company; its answer will arrive as a ${NOTE} message. Do not call ask_lisa again for this question.`,
    job: job.id,
  };
}

export function duplicateResult(job: AskJob, now = Date.now()) {
  return {
    status: 'ok',
    message: `Nyaya Setu is already working on this question (${Math.round((now - job.at) / 1000)} seconds so far). Its answer will arrive as a ${NOTE} message. Do not ask again; keep them company.`,
  };
}

export function progressNote(job: AskJob, now = Date.now()): string {
  return `${NOTE} Nyaya Setu is still reading the documents for ${q(job.question)} (about ${Math.round((now - job.at) / 1000)} seconds so far). In a few words, let them know it is still on it, unless you are already talking about something else. Do not call ask_lisa again.`;
}

export function answerNote(job: AskJob, answer: string, phoning = false): string {
  const lead = phoning ? ` Nyaya Setu is phoning them with it now, as they asked. If they are still here, say so in one sentence and offer to go through it here instead.` : '';
  if (phoning) return `${NOTE} Nyaya Setu's answer to ${q(job.question)} is ready.${lead} Its answer:
${answer}`;
  return `${NOTE} Nyaya Setu's answer to ${q(job.question)} is ready. Tell them now, briefly and faithfully: keep every number, date, name and qualification exactly as it gave it, say which documents it comes from, and say if anything is marked not verified. Then offer more detail. Its answer:\n${answer}`;
}

export function failedNote(job: AskJob, message: string): string {
  return `${NOTE} Nyaya Setu could not finish ${q(job.question)}: ${message} Tell them briefly and offer to try again${job.matter ? ' or to look at it in the matter\'s Nyaya Setu tab' : ''}.`;
}

/** A recap line for a session reopened while Nyaya Setu is still working. */
export function stillWorkingTurn(jobs: AskJob[]): string {
  return `${NOTE} Nyaya Setu is still working on: ${jobs.map((j) => q(j.question)).join('; ')}. Its answer will arrive as a ${NOTE} message.`;
}
