// Firm switch for the matter knowledge graph (Admin, Model governance):
// settings.model_policy.knowledge_graph, on unless an admin turns it off.
import { db } from '../pb.js';

export async function graphEnabled(firmId: string): Promise<boolean> {
  const pb = await db();
  const firm = await pb.collection('firms').getOne<any>(firmId, { fields: 'settings' }).catch(() => null);
  return firm?.settings?.model_policy?.knowledge_graph !== false;
}

export const GRAPH_OFF = 'The knowledge graph is turned off for this firm. An admin can turn it on in Admin, Model governance.';
