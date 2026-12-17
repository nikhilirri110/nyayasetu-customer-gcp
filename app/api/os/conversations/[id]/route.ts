// POST /api/os/conversations/:id {action, ...}
//   {action: 'relabel', speaker, role?, name?}     set a speaker's role (advocate|client|other) and/or
//                                                 name (0..80 chars, '' clears); the speaker becomes
//                                                 `edited` and Nyaya Setu keeps it as set -> {ok, speakers}
//   {action: 'answer', gap, answer}               the advocate answers a missing item (text or voice)
//   {action: 'file', target: 'existing', matter}  add it to a matter -> {matter}
//   {action: 'file', target: 'new', fields}       open a matter from it -> {matter}
//       fields: flat, by intake field name (client_name, matter_name, matter_number,
//       practice, matter_type, jurisdictions, responsible_partner, team, objective ...)
//       plus court_code, case_numbers[], client_phone, client_language, client_id?
//   {action: 'discard'}                           to Recently discarded (from recording, ready or
//                                                 failed; data kept) -> {ok, restore_until}
//   {action: 'restore'}                           back to the status it had, within 24 hours of
//                                                 Discard -> {ok, status}; 410 after that
// Reads go through PocketBase (collection `conversations`).
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, jsonBody, requireUser } from '@/lib/os/server';
import { answerGap, discardConversation, fileConversation, loadConversation, relabel, restoreConversation, SPEAKER_NAME_MAX } from '@/lib/os/conversation-server';
import { terms } from '@/lib/os/country';

const Parse = z.union([
  z.object({ action: z.literal('relabel'), speaker: z.string().min(1).max(20), role: z.enum(['advocate', 'client', 'other']).optional(), name: z.string().max(SPEAKER_NAME_MAX).optional() }),
  z.object({ action: z.literal('answer'), gap: z.string().min(1).max(60), answer: z.string().min(1).max(2000) }),
  z.object({ action: z.literal('file'), target: z.enum(['existing', 'new']), matter: z.string().max(40).optional(), fields: z.record(z.string(), z.unknown()).optional() }),
  z.object({ action: z.literal('discard') }),
  z.object({ action: z.literal('restore') }),
]);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Parse.parse(await jsonBody(req));
  const c = await loadConversation(user, id);
  switch (b.action) {
    case 'relabel': {
      const label = b.speaker.trim().toUpperCase();
      const next = relabel(c, label, { role: b.role, name: b.name });
      await (await adminPb()).collection('conversations').update(c.id, next);
      const name = next.speakers.find((s) => s.label === label)?.name;
      const what = [b.role ? `as ${b.role}` : '', b.name !== undefined ? (name ? `named ${name}` : 'without a name') : ''].filter(Boolean).join(', ');
      await audit({ firm: user.firm, matter: c.matter || undefined, actor: user, type: 'conversation.relabelled', summary: `${user.name} marked speaker ${label} ${what}`, resourceType: 'conversation', resourceId: c.id, detail: { speaker: label, ...(b.role ? { role: b.role } : {}), ...(b.name !== undefined ? { named: !!name } : {}) } });
      return Response.json({ ok: true, speakers: next.speakers });
    }
    case 'answer':
      return Response.json({ ok: true, gap: await answerGap(user, c, b.gap, b.answer) });
    case 'discard':
      return Response.json(await discardConversation(user, c));
    case 'restore':
      return Response.json(await restoreConversation(user, c));
    case 'file': {
      if (b.target === 'existing') {
        if (!b.matter) throw new HttpError(400, `Which ${terms().matter}?`);
        return Response.json(await fileConversation(user, c, { matter: b.matter }));
      }
      return Response.json(await fileConversation(user, c, { fields: b.fields || {} }));
    }
  }
});
