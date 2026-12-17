// GET /api/os/data/exports/:id/download?t=... : the zip, streamed from storage.
// `t` is either the one-time ticket from /link (five minutes, used once) or,
// for an offboarding export, the token emailed to the firm's admins and
// billing contact (their people are signed out). Nothing after the expiry
// date. Every download is audited.
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { expired, tokenMatches } from '@/lib/os/data-exit-server';
import { terms } from '@/lib/os/country';

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const t = new URL(req.url).searchParams.get('t') || '';
  if (!/^[a-z0-9]{1,30}$/.test(id) || !t || t.length > 200) throw new HttpError(404, 'Not found');
  const pb = await adminPb();
  const rec = await pb.collection('data_exports').getOne<any>(id).catch(() => null);
  if (!rec || rec.status !== 'ready' || !rec.file) throw new HttpError(404, 'Not found');
  if (expired(rec)) throw new HttpError(410, 'This download link has expired');

  const ticketLive = !!rec.ticket_expires && Date.parse(String(rec.ticket_expires).replace(' ', 'T')) > Date.now();
  const viaTicket = ticketLive && tokenMatches(t, rec.ticket_hash);
  const viaEmail = !viaTicket && rec.purpose === 'offboarding' && tokenMatches(t, rec.token_hash);
  if (!viaTicket && !viaEmail) throw new HttpError(404, 'Not found');
  // A ticket works once.
  if (viaTicket) await pb.collection('data_exports').update(rec.id, { ticket_hash: '', ticket_expires: '' });

  const token = await pb.files.getToken();
  const res = await fetch(pb.files.getURL(rec, rec.file, { token }), { signal: req.signal });
  if (!res.ok || !res.body) throw new HttpError(502, 'The file could not be read from storage. Try again shortly.');

  await pb.collection('data_exports').update(rec.id, { 'downloads+': 1 }).catch(() => {});
  const who = viaTicket && rec.requested_by ? await pb.collection('users').getOne<any>(rec.requested_by, { fields: 'id,name' }).catch(() => null) : null;
  await audit({
    firm: rec.firm, matter: rec.scope === 'matter' ? rec.matter : undefined, actorType: viaEmail ? 'system' : 'user',
    actorLabel: viaEmail ? 'Emailed export link' : who?.name || 'Requester', actor: who as any,
    type: 'data.export_downloaded', summary: `Export downloaded (${rec.scope === 'firm' ? 'whole firm' : terms().matter})`,
    resourceType: 'data_export', resourceId: rec.id, detail: { via: viaEmail ? 'email_link' : 'app', requested_by: rec.requested_by },
  });
  const name = String(rec.filename || 'councilgpt-export.zip').replace(/[^\w .()-]+/g, '_');
  const headers: Record<string, string> = {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(rec.filename || name)}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  const len = res.headers.get('content-length');
  if (len) headers['Content-Length'] = len;
  return new Response(res.body, { headers });
});
