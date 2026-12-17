// POST /api/os/intake/narrative {text, matter?}: the advocate tells Nyaya Setu about
// a matter in their own words (typed, or dictated in the wizard's "Tell Nyaya Setu
// about it" box, or said to the voice layer). Nyaya Setu returns the intake result
// (fields with quotes, parties, facts, dates, questions) plus the court, case
// type, case numbers and client phone, and the existing matter it matches
// ({matter, score, reasons} when the score is at least 0.80, else null, with
// the near candidates). Nothing is created.
import { z } from 'zod';
import { audit, handle, jsonBody, teamMatter } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { intakeContext, requireIntakeUser } from '../_shared';
import { terms } from '@/lib/os/country';

export const maxDuration = 300;

const Body = z.object({
  text: z.string().trim().min(10, { error: () => `Tell Nyaya Setu a little more about the ${terms().matter} first` }).max(60_000),
  matter: z.string().max(40).optional(),
});

export const POST = handle(async (req: Request) => {
  const { user, userPb } = await requireIntakeUser(req);
  const body = Body.parse(await jsonBody(req));
  if (body.matter) await teamMatter(user, body.matter);
  const { input } = await intakeContext(user, userPb);
  const out = await quick('narrative', user, { ...input, text: body.text, ...(body.matter ? { matter: body.matter } : {}) });
  await audit({ firm: user.firm, matter: body.matter, actor: user, type: 'intake.narrative', summary: `Nyaya Setu read ${user.name}'s account of a ${terms().matter} (${body.text.length} characters)${out?.match?.matter ? `, matched an existing ${terms().matter}` : ''}`, detail: { chars: body.text.length, match: out?.match?.matter || '', score: out?.match?.score || 0 } });
  return Response.json(out);
});
