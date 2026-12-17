// GET /api/os/addin/clauses?q= — search the firm clause library (if installed).
import { adminPb, handle, requireUser } from '@/lib/os/server';
import { sameOriginOnly } from '../_shared';

export const GET = handle(async (req: Request) => {
  sameOriginOnly(req);
  const { user } = await requireUser(req);
  const pb = await adminPb();
  let col: any;
  try { col = await pb.collections.getOne('clauses'); } catch { return Response.json({ available: false, items: [] }); }
  const names = new Set<string>((col.fields || []).map((f: any) => f.name));
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 120);
  const parts: string[] = [];
  if (names.has('firm')) parts.push('firm = {:f}');
  const searchable = ['title', 'category', 'body', 'guidance'].filter((n) => names.has(n));
  if (q && searchable.length) parts.push('(' + searchable.map((n) => `${n} ~ {:q}`).join(' || ') + ')');
  const res = await pb.collection('clauses').getList<any>(1, 30, {
    filter: parts.length ? pb.filter(parts.join(' && '), { q, f: user.firm }) : '',
    sort: names.has('title') ? 'title' : '',
  });
  return Response.json({
    available: true,
    items: res.items.map((c) => ({ id: c.id, title: c.title || 'Untitled clause', category: c.category || '', body: c.body || '', guidance: c.guidance || '' })),
  });
});
