// Settings routes need a real signed-in session: an integration token can
// never mint new tokens, pair devices or change the profile/password.
import { HttpError, requireUser } from '@/lib/os/server';

export async function requireSession(req: Request) {
  const raw = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (raw.startsWith('cgpt')) throw new HttpError(403, 'Sign in to Nyaya Setu to manage connections');
  return requireUser(req);
}
