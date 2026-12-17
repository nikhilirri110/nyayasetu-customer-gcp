// GET /api/os/deployment: what this deployment really runs, and where, for the
// firm's Model governance page. The engine reports Claude and the reviewers;
// voice and transcription are configured here.
import { handle, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { country } from '@/lib/os/country';

type Region = 'US' | 'IN' | 'GLOBAL' | 'LOCAL';

function gcpRegion(location: string): Region {
  if (location === 'global') return 'GLOBAL';
  if (location === 'us' || location.startsWith('us-')) return 'US';
  if (location.startsWith('asia-south')) return 'IN';
  return 'GLOBAL';
}

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const engine = await quick<any>('deployment', user, {});
  const voiceLoc = process.env.VOICE_GCP_LOCATION || 'us-central1';
  const tp = (process.env.TRANSCRIBE_PROVIDER || 'whisper').toLowerCase();
  const tLoc = process.env.TRANSCRIBE_GCP_LOCATION || 'global';
  return Response.json({
    ...engine,
    country: country().code,
    voice: { model: 'gemini-3.8-live', where: `Google Vertex AI, ${voiceLoc}`, region: gcpRegion(voiceLoc) },
    transcription: tp === 'gemini'
      ? { model: process.env.TRANSCRIBE_MODEL || 'gemini-3.5-transcribe-preview', where: `Google Vertex AI, ${tLoc === 'global' ? 'global endpoint' : tLoc}`, region: gcpRegion(tLoc) }
      : { model: 'whisper', where: 'On this server', region: 'LOCAL' as Region },
  });
});
