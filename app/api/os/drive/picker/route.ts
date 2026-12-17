// GET /api/os/drive/picker -> { token, apiKey, appId, email } or { available: false }
// What Google's file picker needs in the lawyer's own browser: a short-lived
// access token from their own connection (it carries drive.file, so the picker
// can only hand Nyaya Setu the files they choose), the picker's browser key
// (restricted to the Picker API and our domains) and the Cloud project number.
import { handle, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const apiKey = (process.env.GOOGLE_PICKER_API_KEY || '').trim();
  const clientId = (process.env.GOOGLE_CONNECTOR_CLIENT_ID || '').trim();
  if (!apiKey || !clientId) return Response.json({ available: false, reason: 'Google Drive is not set up on this site.' });
  const r = await quick<{ token: string; email?: string }>('drive_token', user, {});
  if (!r.token) return Response.json({ available: false, reason: 'Connect Google with Drive in Settings, Mail and calendar.' });
  return Response.json({ available: true, token: r.token, email: r.email || '', apiKey, appId: clientId.split('-')[0] }, { headers: { 'Cache-Control': 'no-store' } });
});
