// (server-only) "What did I miss?" in listening mode: questions the advocate
// has not asked yet, from the transcript so far (and the matter, if the
// conversation is on one). The engine phrases them (quick/conversation_suggest,
// the engine's normal model routing); here they are merged into
// conversations.suggestions so a question the advocate dismissed or marked
// asked is never offered again (similar wording counts as the same question),
// and the model is asked at most once every 20 s per conversation (in between,
// the stored open questions are returned).
import { randomBytes } from 'node:crypto';
import { adminPb, HttpError } from './server';
import { quick } from './engine';
import { loadConversation, serial } from './conversation-server';
import type { ConversationRecord, ConversationSuggestion, SuggestionState, UserRecord } from './types';
import { terms } from '@/lib/os/country';

export const SUGGEST_THROTTLE_MS = 20_000;
/** How long the route waits for the engine before giving up. */
export const SUGGEST_WAIT_MS = 25_000;
export const SUGGEST_STATUSES = ['recording', 'ready'] as const;
const KEEP_MAX = 60;

const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'do', 'does', 'did', 'to', 'of', 'in', 'on', 'at', 'for', 'and', 'or', 'with', 'by', 'from', 'any', 'this', 'that', 'it', 'its', 'she', 'he', 'they', 'her', 'his', 'their', 'them', 'you', 'your', 'client', 'clients', 'advocate', 'there', 'please', 'also', 'ask', 'exactly']);

/** The words that carry a question's meaning: lower case, no punctuation or filler, plurals folded. */
export function questionWords(q: string): Set<string> {
  const words = String(q || '').toLowerCase().normalize('NFKC').replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w)).map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  return new Set(words);
}

/**
 * Two questions ask the same thing: most of their words are shared (Jaccard
 * 0.6), or the shorter one (three words or more) is almost all inside the other.
 */
export function similarQuestion(a: string, b: string): boolean {
  const x = questionWords(a), y = questionWords(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  const union = x.size + y.size - both;
  if (both / union >= 0.6) return true;
  const small = Math.min(x.size, y.size);
  return small >= 3 && both / small >= 0.85;
}

const newId = () => `q${randomBytes(5).toString('hex')}`;

/**
 * New questions into the stored list: one that matches a stored question (any
 * state) is the same question, and keeps its id and state; the rest are added
 * as open. Newest open questions first after the kept ones, at most 60 kept.
 */
export function mergeSuggestions(existing: ConversationSuggestion[], incoming: { question: string; why: string }[], id: () => string = newId): ConversationSuggestion[] {
  const out = existing.map((s) => ({ ...s }));
  for (const q of incoming) {
    const question = String(q.question || '').trim();
    if (!question || out.some((s) => similarQuestion(s.question, question))) continue;
    out.push({ id: id(), question, why: String(q.why || '').trim(), state: 'open' });
  }
  // Drop the oldest closed ones first when the list grows long.
  while (out.length > KEEP_MAX) {
    const i = out.findIndex((s) => s.state !== 'open');
    out.splice(i >= 0 ? i : 0, 1);
  }
  return out;
}

export const openQuestions = (list: ConversationSuggestion[] | null | undefined) =>
  (list || []).filter((s) => s.state === 'open').map(({ id, question, why }) => ({ id, question, why }));

const when = (iso?: string) => Date.parse(String(iso || '').replace(' ', 'T'));

/**
 * The open questions, asking Nyaya Setu for new ones unless she was asked in the
 * last 20 s. While recording, or once Nyaya Setu has read the conversation (ready).
 */
export async function suggestQuestions(user: UserRecord, conv: ConversationRecord, now = () => Date.now()) {
  if (!(SUGGEST_STATUSES as readonly string[]).includes(conv.status)) throw new HttpError(409, 'Nyaya Setu suggests questions while you are recording, or once she has read the conversation.');
  return serial(`suggest:${conv.id}`, async () => {
    const pb = await adminPb();
    const c = await pb.collection('conversations').getOne<ConversationRecord>(conv.id);
    const stored = c.suggestions || [];
    const last = when(c.suggestions_at);
    if (Number.isFinite(last) && now() - last < SUGGEST_THROTTLE_MS) return { questions: openQuestions(stored) };
    if (!(c.segments || []).some((s) => String(s.text || '').trim())) return { questions: openQuestions(stored) };
    // Claimed before the model call: another server asked at the same moment returns what is stored.
    await pb.collection('conversations').update(c.id, { suggestions_at: new Date(now()).toISOString() });
    let got: { questions?: { question: string; why: string }[] };
    try {
      got = await quick<{ questions: { question: string; why: string }[] }>('conversation_suggest', user, {
        conversation: c.id, asked: stored.map((s) => ({ question: s.question, state: s.state })),
      }, { timeoutMs: SUGGEST_WAIT_MS });
    } catch (err: any) {
      // Let the next tap ask again straight away.
      await pb.collection('conversations').update(c.id, { suggestions_at: c.suggestions_at || '' }).catch(() => {});
      if (err?.status === 403) throw new HttpError(403, String(err.message || `Not permitted on this ${terms().matter}`));
      throw new HttpError(502, 'Nyaya Setu could not think of questions just now. Try again.');
    }
    const merged = mergeSuggestions(stored, Array.isArray(got?.questions) ? got.questions : []);
    await pb.collection('conversations').update(c.id, { suggestions: merged });
    return { questions: openQuestions(merged) };
  });
}

/** The advocate asked it, swiped it away, or brought it back. */
export async function markSuggestion(user: UserRecord, conv: ConversationRecord, id: string, state: SuggestionState) {
  return serial(`suggest:${conv.id}`, async () => {
    const c = await loadConversation(user, conv.id);
    const list = [...(c.suggestions || [])];
    const at = list.findIndex((s) => s.id === id);
    if (at < 0) throw new HttpError(400, 'Unknown question');
    list[at] = { ...list[at], state };
    await (await adminPb()).collection('conversations').update(c.id, { suggestions: list });
    return { ok: true as const };
  });
}
