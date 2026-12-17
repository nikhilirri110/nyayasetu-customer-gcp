// POST /api/os/addin/:op — Nyaya Setu's quick capabilities for the Word and Outlook
// task panes. op ∈ review | redline | ask | draft | email.
// The lawyer is authenticated first; when a matter is named the matter
// boundary is enforced here and the engine re-checks AI / residency policy
// and writes the audit event.
import { handle, HttpError, requireMatter, requireUser } from '@/lib/os/server';
import { quick, type QuickOp } from '@/lib/os/engine';
import { sameOriginOnly } from '../_shared';
import { terms } from '@/lib/os/country';

const OPS = new Set(['review', 'redline', 'ask', 'draft', 'email']);
const LIMIT = 1_500_000; // characters of document text forwarded in one call

export const maxDuration = 300;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ op: string }> }) => {
  sameOriginOnly(req);
  const { op } = await ctx.params;
  if (!OPS.has(op)) throw new HttpError(404, 'Unknown action');
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Expected a JSON body');
  const matter = typeof body.matter === 'string' && body.matter ? body.matter : undefined;
  const { user } = matter ? await requireMatter(req, matter) : await requireUser(req);
  for (const k of ['text', 'body', 'context', 'template']) {
    if (typeof body[k] === 'string' && body[k].length > LIMIT) {
      throw new HttpError(413, 'This document is too long for one pass. Select a section and try again.');
    }
  }
  // Never let the client override identity fields the engine trusts.
  delete body.firm; delete body.user;
  const surface = body.surface === 'outlook' ? 'outlook' : 'word';
  try {
    return Response.json(await quick(op as QuickOp, user, { ...body, matter, surface }));
  } catch (err: any) {
    if (err?.status === 403) throw new HttpError(403, `Blocked by this ${terms().matter}'s policy. ${err.message}`);
    throw err;
  }
});
