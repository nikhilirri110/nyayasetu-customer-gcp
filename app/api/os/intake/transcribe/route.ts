// POST /api/os/intake/transcribe: speech to text for new-matter intake.
// multipart: audio (a live-recording chunk or a whole recording), hint? (names
// to spell right), live? ("1" for chunks of a recording in progress).
// Where it is transcribed is set by TRANSCRIBE_PROVIDER (lib/os/transcribe.ts); the audio is not kept.
import { audit, handle, HttpError } from '@/lib/os/server';
import { transcribe, transcribeWhere, TranscribeUnavailable } from '@/lib/os/transcribe';
import { meterUsage } from '@/lib/os/platform-usage';
import { requireIntakeUser } from '../_shared';
import { assertAiAllowed } from '@/lib/os/license-server';

export const maxDuration = 1800;
const MAX_BYTES = 500 * 1024 * 1024;
const AUDIO = /\.(webm|weba|wav|mp3|m4a|mp4|m4v|mov|aac|ogg|oga|opus|flac|amr|3gp|wma|mkv|avi)$/i;

export const POST = handle(async (req: Request) => {
  const { user } = await requireIntakeUser(req);
  await assertAiAllowed(user.firm);
  const form = await req.formData();
  const audio = form.get('audio');
  if (!audio || typeof audio === 'string') throw new HttpError(400, 'No audio');
  const name = audio.name || 'recording.wav';
  if (!AUDIO.test(name) && !/^(audio|video)\//.test(audio.type)) throw new HttpError(400, `${name}: not an audio or video file`);
  if (audio.size > MAX_BYTES) throw new HttpError(413, `${name}: over 500 MB. Split the recording and try again.`);
  const live = form.get('live') === '1';
  try {
    const t = await transcribe(audio, name, { prompt: String(form.get('hint') || ''), timeoutMs: live ? 90_000 : undefined });
    // Every call is metered (live chunks too); whole recordings also go in the audit trail.
    await meterUsage(user.firm, 'transcribe_seconds', Number(t.duration || 0));
    if (!live) {
      await audit({ firm: user.firm, actor: user, type: 'intake.transcribed', summary: `Transcribed a ${Math.max(1, Math.round((t.duration || 0) / 60))} min recording for intake (${transcribeWhere()})`, detail: { chars: t.text.length, seconds: Math.round(t.duration || 0) } });
    }
    return Response.json(t);
  } catch (err: any) {
    if (err instanceof TranscribeUnavailable) throw new HttpError(503, err.message);
    throw new HttpError(502, err?.message || 'Transcription failed');
  }
});
