// POST /api/os/conversations/:id/audio  multipart: audio (one recorded piece,
// about 15 s), seq (0, 1, 2 ... in recording order), final ("1" on the last
// piece), seconds? (the piece's length, if the recorder knows it).
// -> {segments_added, segments} (the new speaker turns, for the live transcript),
// plus {error, retrying} when the piece could not be transcribed: it is tried
// once more after this response, and its turns then appear in the record's
// segments (its audio entry loses the error). The piece is kept on the
// conversation (pilot: nothing is deleted); a piece sent twice (a retry) is
// not added twice.
import { after } from 'next/server';
import { handle, HttpError, requireUser } from '@/lib/os/server';
import { addAudio, type Background } from '@/lib/os/conversation-server';

/** The piece's second try runs after the response (outside a request, as in tests, it just runs). */
const later: Background = (fn) => {
  try { after(fn); } catch { void fn().catch(() => {}); }
};

export const maxDuration = 300;
const MAX_BYTES = 25 * 1024 * 1024;
const AUDIO = /\.(webm|weba|wav|mp3|m4a|mp4|aac|ogg|oga|opus|flac|amr|3gp)$/i;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const form = await req.formData().catch(() => { throw new HttpError(400, 'Send the audio as multipart form data'); });
  const audio = form.get('audio');
  if (!audio || typeof audio === 'string') throw new HttpError(400, 'No audio');
  if (!AUDIO.test(audio.name || '') && !/^audio\//.test(audio.type)) throw new HttpError(400, `${audio.name || 'This file'}: not an audio file`);
  if (audio.size > MAX_BYTES) throw new HttpError(413, 'This piece is over 25 MB. Send pieces of about 15 seconds.');
  const seq = Number(form.get('seq') ?? 0);
  if (!Number.isInteger(seq) || seq < 0 || seq > 100_000) throw new HttpError(400, 'seq must be 0, 1, 2 ...');
  const seconds = Number(form.get('seconds') || 0);
  const r = await addAudio(user, id, audio, { seq, final: form.get('final') === '1' || form.get('final') === 'true', seconds: Number.isFinite(seconds) && seconds > 0 && seconds < 3600 ? seconds : undefined }, later);
  return Response.json(r);
});
