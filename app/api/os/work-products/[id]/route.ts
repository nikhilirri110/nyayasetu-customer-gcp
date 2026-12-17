// GET /api/os/work-products/:id?format=docx|pdf|pptx|xlsx|csv|md: export work product.
// Word is rendered fresh from the current content every time, so the file always
// matches what the lawyer sees; citations become footnotes quoting the source.
// PDF is that same Word file converted by LibreOffice (Gotenberg), so the two match.
import { adminPb, requireMatter, audit, handle, HttpError } from '@/lib/os/server';
import { renderLegalDocx, type DocxCitation } from '@/lib/os/legal-docx';
import { renderLegalPptx } from '@/lib/os/legal-pptx';
import { flattenRows, renderXlsx, toCsv } from '@/lib/os/legal-xlsx';
import { KIND_LABEL } from '@/lib/os/work-kinds';

const FORMATS = new Set(['docx', 'pdf', 'pptx', 'xlsx', 'csv', 'md']);
const GOTENBERG = process.env.GOTENBERG_URL || 'http://127.0.0.1:3002';
const TYPES: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
};

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const pb0 = await adminPb();
  const wp = await pb0.collection('work_products').getOne<any>(id).catch(() => { throw new HttpError(404, 'Not found'); });
  const { user, pb, matter } = await requireMatter(req, wp.matter);
  const format = new URL(req.url).searchParams.get('format') || 'docx';
  if (!FORMATS.has(format)) throw new HttpError(400, 'Unsupported format');
  const tabular = Array.isArray(wp.data?.rows) && wp.data.rows.length > 0;
  if ((format === 'csv' || format === 'xlsx') && !tabular) throw new HttpError(400, 'This work product has no table to export');

  const kindLabel = KIND_LABEL[wp.kind] || String(wp.kind || 'Work product').replace(/_/g, ' ');
  const final = wp.status === 'approved' || wp.status === 'delivered';
  const privileged = matter.classification !== 'internal';
  const base = `${(matter.number || 'matter').replace(/[^\w.-]+/g, '')}-${String(wp.title || wp.kind).replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)}-v${wp.version || 1}`;

  let body: string | Buffer;
  if (format === 'md') body = wp.content || '';
  else if (format === 'csv') body = toCsv(flattenRows(wp));
  else if (format === 'xlsx') body = await renderXlsx(flattenRows(wp), { title: wp.title, kindLabel, matterName: matter.name, matterNumber: matter.number, version: wp.version, privileged, final });
  else {
    const [cites, partner, client] = await Promise.all([
      citationsFor(pb, matter.id, wp.content || ''),
      matter.responsible_partner ? pb.collection('users').getOne<any>(matter.responsible_partner, { fields: 'name' }).then((u) => u.name as string).catch(() => '') : Promise.resolve(''),
      matter.client ? pb.collection('clients').getOne<any>(matter.client, { fields: 'name' }).then((c) => c.name as string).catch(() => '') : Promise.resolve(''),
    ]);
    const meta = {
      kind: wp.kind, kindLabel, title: wp.title, matterName: matter.name, matterNumber: matter.number, client, partner,
      date: new Date(String(wp.updated || wp.created || Date.now()).replace(' ', 'T')), version: wp.version, final, privileged,
    };
    if (format === 'pptx') body = await renderLegalPptx(wp.content || '', meta, cites, tabular ? flattenRows(wp) : undefined);
    else {
      body = await renderLegalDocx(wp.content || '', meta, cites);
      if (format === 'pdf') body = await toPdf(body, `${base}.docx`);
    }
  }

  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'workproduct.exported', summary: `Exported ${wp.title} (v${wp.version}) as ${format.toUpperCase()}`, resourceType: 'work_product', resourceId: wp.id });
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), {
    headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename="${base}.${format}"`, 'Cache-Control': 'no-store' },
  });
});

/** Footnote text for every evidence token in the content, labelled the way the memo labels them. */
async function citationsFor(pb: Awaited<ReturnType<typeof adminPb>>, matterId: string, content: string): Promise<DocxCitation[]> {
  const ids = [...new Set([...content.matchAll(/\[\[E:([a-z0-9]+)\]\]/g)].map((m) => m[1]))];
  if (!ids.length) return [];
  const ev: any[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    ev.push(...await pb.collection('evidence').getFullList<any>({ filter: `matter = "${matterId}" && (${chunk.map((e) => `id = "${e}"`).join(' || ')})` }));
  }
  const srcIds = [...new Set(ev.map((e) => e.source).filter(Boolean))];
  const titles = new Map<string, string>();
  for (let i = 0; i < srcIds.length; i += 50) {
    const chunk = srcIds.slice(i, i + 50);
    const list = await pb.collection('sources').getFullList<any>({ filter: chunk.map((s) => `id = "${s}"`).join(' || '), fields: 'id,title' });
    for (const s of list) titles.set(s.id, s.title);
  }
  return ev.map((e) => ({
    id: e.id,
    label: e.authority_type === 'client_document' || (!e.authority_type && e.source)
      ? [titles.get(e.source) || 'Source', e.locator].filter(Boolean).join(', ')
      : e.authority_type === 'firm_precedent' ? `Client playbook${e.locator ? `, ${e.locator}` : ''}` : e.citation || 'Authority',
    quote: e.quote || '',
    verified: !!e.verified,
  }));
}

/** What a lawyer is told when PDF cannot be made; the cause goes to the server log only. */
const PDF_UNAVAILABLE = "PDF export isn't available on this site right now. Try Word.";

/** Word -> PDF through the local Gotenberg (LibreOffice) service. */
async function toPdf(docx: Buffer, name: string): Promise<Buffer> {
  const form = new FormData();
  form.append('files', new Blob([new Uint8Array(docx)]), name);
  form.append('updateIndexes', 'true'); // fill the table of contents with page numbers
  const res = await fetch(`${GOTENBERG}/forms/libreoffice/convert`, { method: 'POST', body: form, signal: AbortSignal.timeout(90_000) })
    .catch((e) => {
      console.error('[export] PDF converter unreachable (start it: docker compose -f docker-compose.v5.yml up -d gotenberg):', String(e?.message || e).slice(0, 200));
      throw new HttpError(503, PDF_UNAVAILABLE);
    });
  if (!res.ok) {
    console.error(`[export] PDF conversion failed (${res.status})`);
    throw new HttpError(502, PDF_UNAVAILABLE);
  }
  return Buffer.from(await res.arrayBuffer());
}
