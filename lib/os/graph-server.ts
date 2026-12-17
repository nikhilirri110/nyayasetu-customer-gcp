// Queue a matter knowledge graph build (Graph tab, voice). The engine picks up
// the queued record; only documents that changed since the last build are read again.
import { audit, HttpError } from '@/lib/os/server';
import type { MatterRecord, UserRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

export const GRAPH_OFF = 'The knowledge graph is turned off for this firm. An admin can turn it on in Admin, Model governance.';

export async function queueGraphBuild(pb: any, matter: MatterRecord, user: UserRecord, via = '') {
  const firm = await pb.collection('firms').getOne(matter.firm, { fields: 'settings' });
  if (firm.settings?.model_policy?.knowledge_graph === false) throw new HttpError(403, GRAPH_OFF);
  const existing = await pb.collection('matter_graphs').getFirstListItem(pb.filter('matter = {:m}', { m: matter.id }), { fields: 'id,status' }).catch(() => null);
  if (existing && ['queued', 'building'].includes(existing.status)) return { id: existing.id as string, status: existing.status as string };
  const patch = { status: 'queued', progress: 0, note: 'Queued', requested_by: user.id, error: '' };
  const rec = existing
    ? await pb.collection('matter_graphs').update(existing.id, patch)
    : await pb.collection('matter_graphs').create({ ...patch, firm: matter.firm, matter: matter.id });
  await audit({ firm: matter.firm, matter: matter.id, actor: user, type: 'graph.requested', summary: `${user.name} asked Nyaya Setu to ${existing ? 'refresh' : 'build'} the ${terms().matter} knowledge graph${via}`, resourceType: 'matter_graph', resourceId: rec.id });
  return { id: rec.id as string, status: 'queued' };
}
