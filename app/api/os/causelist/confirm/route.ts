// "Is this you?" for cause-list entries (round 2 spec 4; lib/os/causelist-confirm.ts).
// GET  /api/os/causelist/confirm -> { items: [{ id, date, court_code, court_hall, item_no, case_number, petitioner, respondent, bench, printed, score, matter }] }
// POST /api/os/causelist/confirm { item, answer: 'me'|'not_me'|'my_case'|'add_to', matter? }
//   -> { ok, matter?, prefill?, items }   (prefill for 'my_case': the new-matter form opens with it;
//      'add_to' adds the case number to `matter` and links the items; `items`: entries answered)
import { z } from 'zod';
import { handle, jsonBody, requireUser } from '@/lib/os/server';
import { answerItem, pendingFor } from '@/lib/os/causelist-confirm';
import type { CauselistSuggestion } from '@/lib/os/causelist';

const Body = z.object({
  item: z.string().trim().min(1).max(30),
  answer: z.enum(['me', 'not_me', 'my_case', 'add_to']),
  matter: z.string().trim().max(30).optional(),
}).strict();

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const rows = await pendingFor(user);
  return Response.json({
    items: rows.map((r) => {
      const s = (r.suggest || []).find((x: CauselistSuggestion) => x.user === user.id)!;
      return {
        id: r.id, date: String(r.date).slice(0, 10), court_code: r.court_code, court_hall: r.court_hall, item_no: r.item_no, case_number: r.case_number,
        petitioner: r.petitioner, respondent: r.respondent, bench: r.bench || [], printed: s.printed, score: s.score, matter: r.matter || '',
      };
    }),
  });
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await jsonBody(req));
  return Response.json(await answerItem(user, b.item, b.answer, b.matter));
});
