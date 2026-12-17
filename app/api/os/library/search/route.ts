// GET /api/os/library/search?q= — one search across firm knowledge and the
// caller's own matters. Matter documents are limited to matters where the
// caller is on the team and not behind an ethical wall (checked here, so it
// holds for integration tokens too).
import { requireUser, adminPb, handle, HttpError, listIn } from '@/lib/os/server';
import { snippet } from '../_lib/server';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 200);
  if (q.length < 2) throw new HttpError(400, 'Type at least 2 characters');
  const pb = await adminPb();
  const like = (fields: string[]) => '(' + fields.map((f) => `${f} ~ {:q}`).join(' || ') + ')';
  const firm = pb.filter('firm = {:f}', { f: user.firm });

  const [clauses, playbooks, docs, matters] = await Promise.all([
    pb.collection('clauses').getList<any>(1, 20, { filter: `${firm} && ${pb.filter(like(['title', 'body', 'guidance', 'category', 'tags']), { q })}`, fields: 'id,title,category,jurisdiction,position,body,approved', sort: '-approved,title' }),
    pb.collection('playbooks').getFullList<any>({ filter: `${firm} && ${pb.filter(like(['name', 'content', 'positions']), { q })}`, fields: 'id,name,practice,positions' }),
    pb.collection('library_documents').getList<any>(1, 20, { filter: `${firm} && ${pb.filter(like(['title', 'text', 'summary', 'practice']), { q })}`, fields: 'id,title,kind,practice,text,summary', sort: '-updated' }),
    pb.collection('matters').getFullList<any>({ filter: pb.filter('firm = {:f} && team.id ?= {:u} && status != "archived" && status != "deleted"', { f: user.firm, u: user.id }), fields: 'id,name,number,walled_users' }),
  ]);

  const visible = matters.filter((m) => !(m.walled_users || []).includes(user.id));
  let matterHits: any[] = [];
  if (visible.length) {
    // By team rather than one clause per matter (too long a filter past ~100 matters); walled matters are trimmed after.
    const seen = new Set(visible.map((m) => m.id));
    const texts = await pb.collection('source_texts').getList<any>(1, 25, { filter: pb.filter('matter.firm = {:f} && matter.team.id ?= {:u} && text ~ {:q}', { f: user.firm, u: user.id, q }), fields: 'id,source,matter,text' });
    texts.items = texts.items.filter((t) => seen.has(t.matter));
    const ids = texts.items.map((t) => t.source);
    const sources = await listIn<any>(pb, 'sources', 'id', ids, { fields: 'id,title,folder,doc_type' });
    matterHits = texts.items.map((t) => {
      const s = sources.find((x) => x.id === t.source);
      const m = visible.find((x) => x.id === t.matter);
      const sn = snippet(t.text || '', q);
      return { source: t.source, matter: t.matter, matterName: m?.name, title: s?.title || 'Document', docType: s?.doc_type || '', snippet: sn.text, start: sn.start, end: sn.end };
    });
  }

  const ql = q.toLowerCase();
  return Response.json({
    q,
    clauses: clauses.items.map((c) => ({ id: c.id, title: c.title, category: c.category, jurisdiction: c.jurisdiction, position: c.position, approved: c.approved, snippet: snippet(c.body || '', q).text })),
    positions: playbooks.flatMap((p) => (p.positions || [])
      .map((pos: any, i: number) => ({ playbook: p.id, playbookName: p.name, index: i, topic: pos.topic, severity: pos.severity, text: [pos.preferred, pos.fallback, pos.escalate].join(' · ') }))
      .filter((x: any) => `${x.topic} ${x.text}`.toLowerCase().includes(ql) || p.name.toLowerCase().includes(ql))
      .map((x: any) => ({ ...x, snippet: snippet(x.text, q).text, text: undefined }))).slice(0, 30),
    documents: docs.items.map((d) => ({ id: d.id, title: d.title, kind: d.kind, practice: d.practice, snippet: snippet(`${d.summary ? d.summary + ' ' : ''}${d.text || ''}`, q).text })),
    matterDocuments: matterHits,
    mattersSearched: visible.length,
  });
});
