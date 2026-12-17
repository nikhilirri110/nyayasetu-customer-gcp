// GET    /api/os/addin/session — who am I, my matters, playbooks, clause library.
// DELETE /api/os/addin/session — sign out: revoke this add-in token.
import { adminPb, audit, handle, requireUser } from '@/lib/os/server';
import { revokeToken, userFromToken } from '@/lib/os/tokens';
import type { MatterRecord } from '@/lib/os/types';
import { sameOriginOnly } from '../_shared';

const bearer = (req: Request) => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();

export const GET = handle(async (req: Request) => {
  sameOriginOnly(req);
  const { user } = await requireUser(req);
  const pb = await adminPb();
  const all = await pb.collection('matters').getFullList<MatterRecord & { expand?: any }>({
    filter: pb.filter('firm = {:f} && team ~ {:u} && status != "closed" && status != "archived" && status != "deleted"', { f: user.firm, u: user.id }),
    sort: '-last_activity,-updated', expand: 'client',
  });
  const matters = all.filter((m) => !(m.walled_users || []).includes(user.id)).map((m) => {
    const d: any = m.deal || {};
    const parties = [d.buyer, d.target, d.seller, m.expand?.client?.name].filter((x) => typeof x === 'string' && x) as string[];
    return {
      id: m.id, name: m.name, number: m.number, client: m.expand?.client?.name || '', region: m.region,
      playbook: m.playbook || '', parties, lisa_state: m.lisa_state,
    };
  });
  const playbooks = (await pb.collection('playbooks').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: user.firm }), sort: 'name', fields: 'id,name,practice' }))
    .map((p) => ({ id: p.id, name: p.name, practice: p.practice }));
  let clauses = false;
  try { await pb.collections.getOne('clauses'); clauses = true; } catch { /* clause library not installed */ }
  const raw = bearer(req);
  const tok = raw.startsWith('cgpt_') ? await userFromToken(raw) : null;
  return Response.json({
    user: { id: user.id, name: user.name, email: user.email, role: user.role, initials: user.initials, title: user.title },
    token: tok ? { id: tok.token.id, name: tok.token.name, expires: tok.token.expires } : null,
    matters, playbooks, clauses,
  });
});

export const DELETE = handle(async (req: Request) => {
  sameOriginOnly(req);
  const raw = bearer(req);
  const hit = raw.startsWith('cgpt_') ? await userFromToken(raw) : null;
  if (hit) {
    await revokeToken(hit.token.id, hit.user.id);
    await audit({
      firm: hit.user.firm, actor: hit.user, actorType: 'integration', actorLabel: `${hit.user.name} · ${hit.token.name}`,
      type: 'integration.revoked', summary: `${hit.user.name} signed out of the ${hit.token.name}`, resourceType: 'api_token', resourceId: hit.token.id,
    });
  }
  return Response.json({ ok: true });
});
