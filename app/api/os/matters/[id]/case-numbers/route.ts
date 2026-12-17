// POST /api/os/matters/:id/case-numbers { court_code, case_numbers[] } -> { court_code, case_numbers }
// The High Court and case numbers a matter is listed under. Each number is
// stored normalised (TYPE/NUM/YEAR, lib/os/causelist.ts) so the engine finds the
// matter on the court's daily cause list. Anyone on the matter team.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser, teamMatter } from '@/lib/os/server';
import { normaliseCaseNumber } from '@/lib/os/causelist';
import { linkCaseItems } from '@/lib/os/causelist-confirm';

const Body = z.object({
  court_code: z.enum(['TSHC', 'APHC', 'other', '']),
  case_numbers: z.array(z.string().trim().max(80)).max(20, 'At most 20 case numbers'),
}).strict();

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const m = await teamMatter(user, id);
  const b = Body.parse(await req.json());
  const numbers: string[] = [];
  for (const raw of b.case_numbers) {
    if (!raw) continue;
    const n = normaliseCaseNumber(raw);
    if (!n) throw new HttpError(400, `"${raw.slice(0, 60)}" is not a case number Nyaya Setu can read. Write it as on the cause list, for example WP 1234/2026 or W.P.No.1234 of 2026.`);
    if (!numbers.includes(n)) numbers.push(n);
  }
  const pb = await adminPb();
  await pb.collection('matters').update(m.id, { court_code: b.court_code, case_numbers: numbers });
  // Entries already read for a new number join the matter now, not at the next read of the list.
  if (b.court_code === 'TSHC' || b.court_code === 'APHC') {
    const before = new Set(m.case_numbers || []);
    for (const n of numbers.filter((x) => !before.has(x))) await linkCaseItems(user.firm, m, b.court_code, n).catch(() => []);
  }
  await audit({ firm: user.firm, matter: m.id, actor: user, type: 'matter.case_numbers', summary: `${user.name} set the case numbers${numbers.length ? `: ${numbers.join(', ')}` : ' (none)'}`, resourceType: 'matter', resourceId: m.id, detail: { court_code: b.court_code, case_numbers: numbers } });
  return Response.json({ court_code: b.court_code, case_numbers: numbers });
});
