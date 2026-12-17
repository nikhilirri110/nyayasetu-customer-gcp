// DELETE /api/os/matters/:id/sources/:sourceId: remove a document (and the
// earlier versions behind it) from the matter record. Nyaya Setu stops using it at
// once. Issues, evidence and deadlines that pointed at it keep their quoted
// text; only the link is cleared. The stored text and file go with the record.
// Partners and admins on the team, or whoever uploaded it. Signed-in users only.
import { requireMatter, audit, handle, HttpError } from '@/lib/os/server';
import { versionChain } from '@/lib/os/source-delete';
import { terms } from '@/lib/os/country';

// Optional relations to sources that do not cascade: cleared so the delete can go through.
const REFS: [string, string][] = [['issues', 'source'], ['evidence', 'source'], ['deadlines', 'source'], ['sources', 'supersedes']];

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string; sourceId: string }> }) => {
  const { id, sourceId } = await ctx.params;
  if (/^Bearer\s+cgpt_/i.test(req.headers.get('authorization') || '')) throw new HttpError(403, 'Sign in to Nyaya Setu to delete documents');
  const { user, pb, matter } = await requireMatter(req, id);
  const all = await pb.collection('sources').getFullList<any>({ filter: pb.filter('matter = {:m}', { m: matter.id }), fields: 'id,title,supersedes,uploaded_by,kind,status' });
  const src = all.find((s) => s.id === sourceId);
  if (!src) throw new HttpError(404, `Document not found in this ${terms().matter}`);
  if (!['partner', 'admin'].includes(user.role) && src.uploaded_by !== user.id) {
    throw new HttpError(403, `Only a partner or admin on the ${terms().matter}, or the person who added it, can delete this document`);
  }
  // Newest first, so no remaining record still points at one being removed.
  const chain = versionChain(all, src.id);
  const gone = new Set(chain);
  for (const sid of chain) {
    for (const [col, field] of REFS) {
      const rows = await pb.collection(col).getFullList<any>({ filter: pb.filter(`matter = {:m} && ${field} = {:s}`, { m: matter.id, s: sid }), fields: 'id' });
      for (const r of rows) if (!(col === 'sources' && gone.has(r.id))) await pb.collection(col).update(r.id, { [field]: '' });
    }
  }
  for (const sid of chain) await pb.collection('sources').delete(sid);

  // Keep the document counts in the matter's health honest until the engine next recomputes it
  // (only where the engine has computed health; it fills in the rest).
  if (matter.health && typeof matter.health === 'object') {
    const left = all.filter((s) => !gone.has(s.id) && s.kind !== 'playbook' && s.kind !== 'correspondence');
    const reviewed = left.filter((s) => s.status === 'reviewed').length;
    await pb.collection('matters').update(matter.id, {
      health: { ...matter.health, sources_total: left.length, sources_reviewed: reviewed, scope_processed_pct: left.length ? Math.round((reviewed / left.length) * 100) : 0 },
    }).catch(() => {});
  }

  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: 'source.deleted', resourceType: 'source', resourceId: src.id,
    summary: `Deleted ${src.title}${chain.length > 1 ? ` and ${chain.length - 1} earlier version${chain.length > 2 ? 's' : ''}` : ''}`,
    detail: { title: src.title, ids: chain },
  });
  return Response.json({ deleted: chain });
});
