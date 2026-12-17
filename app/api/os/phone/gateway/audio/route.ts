// POST /api/os/phone/gateway/audio: the voice gateway's recording of a call Nyaya Setu
// placed to a client (a WAV file, raw body). Signed with VOICE_SECRET over the
// call id and the bytes (x-gateway-ts, x-gateway-sig, x-call). Kept with the
// client call for the matter; never deleted. Lawyer phone-line calls are not recorded.
import { handle, HttpError } from '@/lib/os/server';
import { verifyGatewayBytes } from '@/lib/os/phone/server';
import { saveClientCallAudio } from '@/lib/os/phone/client-calls';

const MAX_BYTES = 25 * 1024 * 1024;

export const POST = handle(async (req: Request) => {
  const call = String(req.headers.get('x-call') || '').slice(0, 80);
  const body = new Uint8Array(await req.arrayBuffer());
  if (!verifyGatewayBytes(req, call, body)) throw new HttpError(401, 'Unsigned');
  if (body.length < 44 || body.length > MAX_BYTES) throw new HttpError(400, 'Not a recording');
  return Response.json(await saveClientCallAudio(call, body));
});
