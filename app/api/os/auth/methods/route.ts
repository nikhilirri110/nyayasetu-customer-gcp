// GET /api/os/auth/methods (public): how people sign in on this site.
// Nyaya Setu firm instances: a code emailed to them first, a password as the
// second way in (optional when joining). Elsewhere both, as the person last chose.
import { handle } from '@/lib/os/server';
import { nsRole } from '@/lib/os/ns-role';

export const dynamic = 'force-dynamic';

export const GET = handle(async () => Response.json({ password: true, code: true, codeFirst: nsRole() === 'instance' }));
