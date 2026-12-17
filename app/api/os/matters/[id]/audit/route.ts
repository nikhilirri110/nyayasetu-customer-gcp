// GET /api/os/matters/:id/audit?format=json|csv — export the matter's audit trail
// with per-event hash verification (tamper evidence).
import { requireMatter, handle, chainHash, audit } from '@/lib/os/server';

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const events = await pb.collection('events').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matter.id }), sort: 'created,id' });
  const rows = events.map((e) => {
    const ok = chainHash(e.prev_hash || '', { type: e.type, summary: e.summary, actor_label: e.actor_label, matter: e.matter, resource_id: e.resource_id, detail: e.detail }) === e.hash;
    return { at: e.created, actor: e.actor_label, actor_type: e.actor_type, type: e.type, summary: e.summary, model: e.model, cost_usd: e.cost_usd, resource: `${e.resource_type}:${e.resource_id}`, hash: e.hash, integrity: ok ? 'verified' : 'MISMATCH' };
  });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'audit.exported', summary: `Exported the audit trail (${rows.length} events)` });
  const url = new URL(req.url);
  if (url.searchParams.get('format') === 'csv') {
    const head = Object.keys(rows[0] || { at: '' });
    const csv = [head.join(','), ...rows.map((r: any) => head.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    return new Response(csv, { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="${matter.number}-audit-trail.csv"` } });
  }
  const bad = rows.filter((r) => r.integrity !== 'verified').length;
  return Response.json({ matter: { id: matter.id, name: matter.name, number: matter.number }, events: rows.length, integrity: bad ? `${bad} event(s) failed verification` : 'All events verified', rows });
});
