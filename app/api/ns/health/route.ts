// GET /api/ns/health (console only): up, and which version.
import { adminPb, handle } from '@/lib/os/server';
import { requireConsoleKey } from '../_lib';

export const GET = handle(async (req: Request) => {
  requireConsoleKey(req);
  const pb = await adminPb();
  await pb.health.check();
  return Response.json({ ok: true, version: process.env.GIT_COMMIT || '' });
});
