// Console routes: the console role, then the super admin with the second factor.
import { requirePlatform } from '@/lib/os/platform';
import { requireConsole } from '@/lib/os/console';

export async function requireConsoleAdmin(req: Request) {
  requireConsole();
  return requirePlatform(req);
}
