// POST /api/os/conversations/:id/suggest  "What did I miss?"
//   {} (or {action: 'generate'})           -> {questions: [{id, question, why}]}
//       3 to 6 short questions the advocate has not asked yet (English, each
//       with why it matters), from the transcript so far plus the matter if the
//       conversation is on one, merged with the stored ones: a question
//       dismissed or marked asked is not offered again (similar wording counts
//       as the same question). Nyaya Setu is asked at most once per conversation
//       every 20 s; in between, the stored open questions come back. While
//       recording, or once Nyaya Setu has read the conversation (ready).
//   {action: 'mark', id, state: 'asked'|'dismissed'|'open'} -> {ok}
// The stored list is conversations.suggestions [{id, question, why, state}].
import { z } from 'zod';
import { handle, jsonBody, requireUser } from '@/lib/os/server';
import { loadConversation } from '@/lib/os/conversation-server';
import { markSuggestion, suggestQuestions } from '@/lib/os/conversation-suggest';

export const maxDuration = 60;

const Parse = z.union([
  z.object({ action: z.literal('mark'), id: z.string().min(1).max(40), state: z.enum(['asked', 'dismissed', 'open']) }),
  z.object({ action: z.literal('generate').optional() }),
]);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Parse.parse(await jsonBody(req).catch(() => ({})));
  const c = await loadConversation(user, id);
  if (b.action === 'mark') return Response.json(await markSuggestion(user, c, b.id, b.state));
  return Response.json(await suggestQuestions(user, c));
});
