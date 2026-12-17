// GET /api/os/addin/sample?matter=&source= — Preview mode only: the text of a
// real matter source, so the task pane can be exercised outside Office.
import { adminPb, handle, HttpError, requireMatter } from '@/lib/os/server';
import { sameOriginOnly } from '../_shared';
import { terms } from '@/lib/os/country';

export const GET = handle(async (req: Request) => {
  sameOriginOnly(req);
  const url = new URL(req.url);
  const matterId = url.searchParams.get('matter');
  if (!matterId) throw new HttpError(400, `Pick a ${terms().matter} to load a sample document`);
  await requireMatter(req, matterId);
  const pb = await adminPb();
  const sources = await pb.collection('sources').getFullList<any>({
    filter: pb.filter('matter = {:m} && folder != "playbook" && folder != "correspondence" && (status = "reviewed" || status = "indexed")', { m: matterId }),
    sort: 'folder,title', fields: 'id,title,folder',
  });
  if (!sources.length) throw new HttpError(404, `No indexed documents on this ${terms().matter} yet`);
  const want = url.searchParams.get('source');
  const pick = sources.find((s) => s.id === want)
    || sources.find((s) => /amended and restated supply agreement/i.test(s.title))
    || sources.find((s) => /supply agreement/i.test(s.title))
    || sources[0];
  const st = await pb.collection('source_texts').getFirstListItem<any>(pb.filter('source = {:s}', { s: pick.id }), { fields: 'text' }).catch(() => null);
  if (!st?.text) throw new HttpError(404, 'That document has no extracted text yet');
  return Response.json({ source: pick.id, title: pick.title, text: String(st.text), sources: sources.map((s) => ({ id: s.id, title: s.title })) });
});
