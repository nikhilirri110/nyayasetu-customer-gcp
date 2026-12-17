// POST /api/os/matters/:id/hearing-update  (round 2 spec 6: "what happened today")
// multipart:
//   hearing?      the hearing (deadline id); without it, the matter's open hearing on held_on
//   held_on?      YYYY-MM-DD (default: today, India time)
//   outcomes      one or more of lib/os/journey.ts HEARING_OUTCOMES ids (repeat the field, or a JSON array)
//   next_date?    YYYY-MM-DD ("Not given yet": leave it out); court_hall?, item_no? for it
//   note          Markdown, what happened; note_files (photos, documents); audio? (dictation, kept on the note)
//   idea?         Markdown, ideas for the case (a research note); idea_files
// -> { ok, events: [ids], next_deadline?, notes: { note?, idea? }, hearing?, hearing_note?, job?, closing }
// Saves the hearing's outcome (deadline met), the next hearing (verified,
// origin hearing_update), the notes, and the journey events; then Nyaya Setu reads
// the note for proposed tasks and deadlines (the existing hearing-note
// extraction; proposals still need approval). `closing` is true when the case
// was disposed: the screen goes on to the closing flow. Anyone on the matter
// team (a junior or clerk records it; the journey shows who).
import { adminPb, audit, handle, HttpError, requireMatter } from '@/lib/os/server';
import { queueJob } from '@/lib/os/jobs';
import { workflowOn } from '@/lib/os/workflow';
import { localDate, zonedInstant } from '@/lib/os/schedule-time';
import { findEvent, editEvent, HEARING_OUTCOME_IDS, outcomesText, upsertEvent } from '@/lib/os/journey';
import { checkFiles, createNote, formFiles, plainText } from '@/lib/os/notes';
import type { DeadlineRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const IST = 'Asia/Kolkata';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const pbTime = (d: Date) => d.toISOString().replace('T', ' ');
const long = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Start and end of a date in India, as PocketBase times. */
function istDay(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  const start = zonedInstant(y, m, d, 0, 0, IST);
  return { s: pbTime(start), e: pbTime(new Date(start.getTime() + 86400_000)) };
}

function outcomesOf(form: FormData): string[] {
  const raw = [...form.getAll('outcomes'), ...form.getAll('outcomes[]')].filter((x): x is string => typeof x === 'string');
  const list = raw.flatMap((v) => (v.trim().startsWith('[') ? (() => { try { return JSON.parse(v); } catch { return [v]; } })() : v.split(','))).map((x: unknown) => String(x).trim()).filter(Boolean);
  return [...new Set(list)];
}

/** Markdown as typed, with attachment names left out (the stored names differ from the uploaded ones). */
const sameText = (md: string) => String(md || '').replace(/attachment:[^\s)"'<>\]]+/g, 'attachment:').trim();

/**
 * The notes of an identical save in the last 10 minutes by the same person
 * (same hearing or day, same note and idea), so a retried request does not
 * write them twice. Nothing when there is none.
 */
async function sameUpdate(pb: any, q: { matter: string; author: string; hearing: string; held: string; note: string; idea: string }): Promise<{ note?: string; idea?: string; hearing_note?: string }> {
  if (!q.note.trim() && !q.idea.trim()) return {};
  const since = pbTime(new Date(Date.now() - 10 * 60_000));
  const recent: any[] = (await pb.collection('matter_notes').getList(1, 20, {
    filter: pb.filter('matter = {:m} && author = {:a} && (kind = "hearing" || kind = "idea") && created >= {:s}', { m: q.matter, a: q.author, s: since }), sort: '-created',
  }).catch(() => ({ items: [] }))).items;
  const same = (n: any, kind: string, text: string) => n.kind === kind && String(n.held_on || '').slice(0, 10) === q.held && (n.hearing || '') === q.hearing && sameText(n.body) === sameText(text);
  const note = q.note.trim() ? recent.find((n) => same(n, 'hearing', q.note)) : null;
  const idea = q.idea.trim() ? recent.find((n) => same(n, 'idea', q.idea)) : null;
  // Both parts must match what was sent (a changed idea is a new save, not a retry).
  if ((q.note.trim() && !note) || (q.idea.trim() && !idea)) return {};
  return { ...(note ? { note: note.id, ...(note.hearing_note ? { hearing_note: note.hearing_note } : {}) } : {}), ...(idea ? { idea: idea.id } : {}) };
}

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  if (matter.status === 'archived') throw new HttpError(409, `This ${terms().matter} is archived`);
  const form = await req.formData().catch(() => { throw new HttpError(400, 'Send the hearing update as a form (multipart)'); });
  const field = (k: string) => { const v = form.get(k); return typeof v === 'string' ? v.trim() : ''; };

  const held = field('held_on') || localDate(new Date(), IST);
  if (!DATE.test(held) || !Number.isFinite(Date.parse(`${held}T12:00:00Z`))) throw new HttpError(400, 'Give the hearing date as YYYY-MM-DD');
  const outcomes = outcomesOf(form);
  if (!outcomes.length) throw new HttpError(400, 'Choose what happened (at least one)');
  const bad = outcomes.find((o) => !(HEARING_OUTCOME_IDS as string[]).includes(o));
  if (bad) throw new HttpError(400, `"${bad.slice(0, 40)}" is not one of the hearing outcomes`);
  const next = field('next_date');
  if (next && (!DATE.test(next) || !Number.isFinite(Date.parse(`${next}T12:00:00Z`)))) throw new HttpError(400, 'Give the next date as YYYY-MM-DD');
  if (next && next < held) throw new HttpError(400, 'The next date is before the hearing');
  const hall = field('court_hall').slice(0, 120);
  const itemNo = field('item_no').slice(0, 40);
  // Multipart turns line breaks into CRLF: Markdown is stored with plain \n.
  const note = String(form.get('note') ?? '').replace(/\r\n?/g, '\n');
  const idea = String(form.get('idea') ?? '').replace(/\r\n?/g, '\n');
  const noteFiles = formFiles(form, 'note_files');
  const ideaFiles = formFiles(form, 'idea_files');
  const audio = formFiles(form, 'audio');
  checkFiles(noteFiles);
  checkFiles(ideaFiles);
  checkFiles(audio, { audio: true });
  if (audio.some((f) => !/\.(webm|weba|wav|mp3|m4a|mp4|aac|ogg|oga|opus|flac|amr|3gp)$/i.test(f.name))) throw new HttpError(400, 'The dictation must be an audio file');
  if (note.length > 200_000 || idea.length > 200_000) throw new HttpError(400, 'The note is too long');

  // The hearing: the one named, else the matter's open hearing that day.
  let hearing: DeadlineRecord | null = null;
  const named = field('hearing');
  if (named) {
    hearing = /^[a-z0-9]{1,30}$/.test(named) ? await pb.collection('deadlines').getOne<DeadlineRecord>(named).catch(() => null) : null;
    if (!hearing || hearing.matter !== matter.id || hearing.kind !== 'hearing') throw new HttpError(400, `That hearing is not on this ${terms().matter}`);
  } else {
    const { s, e } = istDay(held);
    const found = await pb.collection('deadlines').getList<DeadlineRecord>(1, 1, { filter: pb.filter('matter = {:m} && kind = "hearing" && status = "open" && due >= {:s} && due < {:e}', { m: matter.id, s, e }), sort: 'due' });
    hearing = found.items[0] || null;
  }

  // A retry of the same save (a phone on a slow network sends it again) reuses
  // what the first one wrote: no second note, files or extraction.
  const again = await sameUpdate(pb, { matter: matter.id, author: user.id, hearing: hearing?.id || '', held, note, idea });

  // Notes first, so the hearing and the events can point at them.
  const notes: { note?: string; idea?: string } = { ...(again.note ? { note: again.note } : {}), ...(again.idea ? { idea: again.idea } : {}) };
  let noteId = again.note || '';
  if (again.note || again.idea) {
    // Already saved by the first try.
  } else if (note.trim() || noteFiles.length || audio.length) {
    const r = await createNote(pb, {
      firm: matter.firm, matter: matter.id, author: user.id, kind: 'hearing', title: `Hearing on ${long(held)}`, body: note,
      files: [...noteFiles, ...audio], hearing: hearing?.id, held_on: `${held} 12:00:00.000Z`, outcomes, next_date: next ? `${next} 12:00:00.000Z` : '',
    });
    noteId = notes.note = r.note.id;
  }
  if (!(again.note || again.idea) && (idea.trim() || ideaFiles.length)) {
    const r = await createNote(pb, { firm: matter.firm, matter: matter.id, author: user.id, kind: 'idea', body: idea, files: ideaFiles, hearing: hearing?.id, held_on: `${held} 12:00:00.000Z` });
    notes.idea = r.note.id;
  }

  // The hearing is done: its outcome, and who recorded it.
  if (hearing) await pb.collection('deadlines').update(hearing.id, { status: 'met', outcome: outcomes, updated_by: user.id });

  // The next hearing: the one already on that date (the cause list may have it), else a new verified one.
  let nextId = '';
  if (next) {
    const { s, e } = istDay(next);
    const there = (await pb.collection('deadlines').getList<DeadlineRecord>(1, 1, { filter: pb.filter('matter = {:m} && kind = "hearing" && status = "open" && due >= {:s} && due < {:e}', { m: matter.id, s, e }), sort: 'due' })).items[0];
    if (there) {
      const patch: Record<string, unknown> = { updated_by: user.id };
      if (hall && !there.court_hall) patch.court_hall = hall;
      if (itemNo && !there.item_no) patch.item_no = itemNo;
      if (!there.verified_by) { patch.verified_by = user.id; patch.verified_at = new Date().toISOString(); }
      await pb.collection('deadlines').update(there.id, patch);
      nextId = there.id;
    } else {
      const created = await pb.collection('deadlines').create<DeadlineRecord>({
        matter: matter.id, title: 'Hearing', due: `${next} 12:00:00.000Z`, all_day: true, kind: 'hearing', status: 'open', origin: 'hearing_update',
        verified_by: user.id, verified_at: new Date().toISOString(), confirmed: true, court: hearing?.court || '', court_hall: hall || '', item_no: itemNo || '',
        note: `Next date given at the hearing on ${long(held)}`, created_by_lisa: false, updated_by: user.id,
      });
      nextId = created.id;
    }
  }

  // Nyaya Setu reads the note for tasks and deadlines (proposals the team approves), where the firm has hearing notes on.
  let hearingNote = again.hearing_note || '';
  let job = '';
  if (note.trim().length >= 10 && !again.note) {
    const firm = await (await adminPb()).collection('firms').getOne(user.firm).catch(() => null);
    if (workflowOn(firm, 'hearing_capture')) {
      const head = [`Outcome: ${outcomesText(outcomes)}.`, next ? `Next date: ${next}${hall ? `, ${hall}` : ''}${itemNo ? `, item ${itemNo}` : ''}.` : 'Next date: not given yet.'].join('\n');
      const hn = await pb.collection('hearing_notes').create({ firm: user.firm, matter: matter.id, user: user.id, hearing: hearing?.id || '', held_on: `${held} 12:00:00.000Z`, text: `${head}\n\n${plainText(note) || note}`.slice(0, 60000), origin: audio.length ? 'dictated' : 'typed', status: 'saved' });
      hearingNote = hn.id;
      if (noteId) await pb.collection('matter_notes').update(noteId, { hearing_note: hn.id });
      try {
        job = (await queueJob(user, 'hearing_extract', { matter: matter.id, ref: hn.id })).id;
        await pb.collection('hearing_notes').update(hn.id, { status: 'extracting' });
      } catch { /* Nyaya Setu is busy (10 jobs): the note is saved; extraction can be asked for later */ }
    }
  }

  // The journey: what happened, the next date, and the "possibly adjourned" suggestion settled.
  const events: string[] = [];
  const where = [hall, itemNo ? `item ${itemNo}` : ''].filter(Boolean).join(', ');
  const outcome = await upsertEvent(pb, {
    firm: matter.firm, matter: matter.id, date: held, kind: 'hearing_outcome', title: outcomesText(outcomes), detail: plainText(note).slice(0, 300),
    source: 'lawyer', status: 'confirmed', actor: user.id, dedupe: `outcome:${hearing?.id || held}`,
    refs: { ...(hearing ? { deadline: hearing.id } : {}), ...(noteId ? { note: noteId } : {}), ...(hearingNote ? { hearing_note: hearingNote } : {}) },
    data: { outcomes, next_date: next || '', court_hall: hall, item_no: itemNo },
  }, user.id);
  events.push(outcome.event.id);
  if (nextId) {
    const ev = await upsertEvent(pb, {
      firm: matter.firm, matter: matter.id, date: held, kind: 'next_date', title: `Next date: ${long(next)}${where ? `, ${where}` : ''}`,
      source: 'lawyer', status: 'confirmed', actor: user.id, dedupe: `next_date:${nextId}`, refs: { deadline: nextId }, data: { next_date: next, court_hall: hall, item_no: itemNo },
    }, user.id);
    events.push(ev.event.id);
  }
  const maybe = await findEvent(pb, matter.id, `adjourned:${held}`);
  if (maybe && maybe.status === 'suggested') {
    const adjourned = outcomes.includes('adjourned') || outcomes.includes('not_reached');
    await editEvent(pb, maybe, { status: adjourned ? 'confirmed' : 'dismissed' }, user.id);
  }

  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: 'hearing.updated',
    summary: `${user.name} recorded the hearing of ${held}: ${outcomesText(outcomes)}${next ? `; next date ${next}` : ''}`,
    resourceType: 'deadline', resourceId: hearing?.id || '', detail: { outcomes, next_date: next || null, notes, hearing_note: hearingNote || null },
  });
  return Response.json({
    ok: true, events, ...(nextId ? { next_deadline: nextId } : {}), notes, ...(hearing ? { hearing: hearing.id } : {}),
    ...(hearingNote ? { hearing_note: hearingNote } : {}), ...(job ? { job } : {}), closing: outcomes.includes('disposed'),
  });
});
