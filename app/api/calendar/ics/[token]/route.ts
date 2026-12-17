// GET /api/calendar/ics/{userId}.{token}: the private calendar feed a lawyer
// subscribed to in their calendar app. The token is the only credential, so it
// is long, random, compared by hash and rotatable; a disabled account, a
// suspended firm or a firm with Calendar off gets nothing.
import { timingSafeEqual } from 'node:crypto';
import { adminPb, sha256 } from '@/lib/os/server';
import { loadCalendar } from '@/lib/os/calendar-server';
import { toIcs } from '@/lib/os/ics';
import { workflowOn } from '@/lib/os/workflow';

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const [uid, secret] = String(token || '').replace(/\.ics$/, '').split('.');
  const nope = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  if (!uid || !secret || !/^[a-z0-9]{5,30}$/.test(uid) || secret.length < 20) return nope();
  try {
    const pb = await adminPb();
    const u = await pb.collection('users').getOne<any>(uid, { fields: 'id,firm,name,role,disabled,ics_token_hash,ics_redact' }).catch(() => null);
    if (!u?.ics_token_hash || u.disabled) return nope();
    const a = Buffer.from(sha256(secret)), b = Buffer.from(String(u.ics_token_hash));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return nope();
    const firm = await pb.collection('firms').getOne<any>(u.firm).catch(() => null);
    if (!firm || firm.status === 'suspended' || firm.status === 'cancelled' || !workflowOn(firm, 'calendar')) return nope();
    const now = Date.now();
    const items = await loadCalendar(u, { from: new Date(now - 30 * 86400_000), to: new Date(now + 180 * 86400_000), view: 'mine' });
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || new URL(req.url).host;
    return new Response(toIcs(items, { name: 'Nyaya Setu', redact: !!u.ics_redact, host }), {
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=900', 'Content-Disposition': 'inline; filename="councilgpt.ics"', 'X-Robots-Tag': 'noindex' },
    });
  } catch {
    return new Response('Unavailable', { status: 503 });
  }
}
