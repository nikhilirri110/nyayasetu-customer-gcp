// Seed the FICTIONAL knowledge graph demo matter (State v. Raman) into the
// local v5 PocketBase and index it through the real ingestion path, then
// queue its graph build. Idempotent by matter number.
//   npx tsx scripts/seed-graph-demo.ts <firm id> <team user id>
import { db } from '../src/pb.js';
import { ingestSource } from '../src/capabilities/ingest.js';
import { DEMO_DOCS } from './graph-demo/docs.js';

const [firm, user] = process.argv.slice(2);
if (!firm || !user) { console.error('usage: seed-graph-demo.ts <firm> <user>'); process.exit(1); }
const pb = await db();
const NUMBER = 'DEMO-GRAPH-01';

let matter = await pb.collection('matters').getFirstListItem<any>(pb.filter('firm = {:f} && number = {:n}', { f: firm, n: NUMBER })).catch(() => null);
if (!matter) {
  matter = await pb.collection('matters').create({
    firm, name: 'State v. Raman (Demo)', number: NUMBER, practice: 'Litigation', matter_type: 'Traffic defense', jurisdictions: ['Georgia'], region: 'US',
    classification: 'confidential', status: 'active', phase: 'Investigation', team: [user], responsible_partner: user, created_by: user, lisa_state: 'idle',
    objective: 'Defend Priya Raman against the O.C.G.A. § 40-6-20 citation at the Recorder\'s Court of Chatham County arraignment on October 22, 2026, and preserve her injury claim against Coleman Landscaping LLC. Fictional demonstration matter.',
    summary: 'Fictional demonstration matter for the knowledge graph. Intersection collision at Abercorn St and DeRenne Ave, Savannah, on June 14, 2026.',
    execution_policy: { class_0: 'automatic', class_1: 'automatic', class_2: 'automatic', class_3: 'approval', class_4: 'blocked' },
    client_ai_policy: { ai_permitted: 'yes', residency: 'United States' },
  });
  console.log('created matter', matter.id);
}
for (const d of DEMO_DOCS) {
  let src = await pb.collection('sources').getFirstListItem<any>(pb.filter('matter = {:m} && filename = {:f}', { m: matter.id, f: d.file })).catch(() => null);
  if (!src) {
    const fd = new FormData();
    const fields: Record<string, string> = { matter: matter.id, title: d.title, filename: d.file, folder: d.folder, kind: 'litigation', doc_type: d.doc_type, summary: d.summary, status: 'queued', origin: 'upload', trust: 'untrusted', version: 'v1', version_no: '1', received_at: new Date().toISOString(), uploaded_by: user };
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append('file', new Blob([d.text], { type: 'text/markdown' }), d.file);
    src = await pb.collection('sources').create(fd);
  }
  if (src.status !== 'indexed') { const r = await ingestSource(src, firm); console.log('indexed', d.title, r.segments, 'sections'); }
}
const g = await pb.collection('matter_graphs').getFirstListItem<any>(pb.filter('matter = {:m}', { m: matter.id })).catch(() => null);
if (g) await pb.collection('matter_graphs').update(g.id, { status: 'queued', note: 'Queued' });
else await pb.collection('matter_graphs').create({ firm, matter: matter.id, status: 'queued', progress: 0, note: 'Queued', requested_by: user });
console.log('graph queued for', matter.id);
process.exit(0);
