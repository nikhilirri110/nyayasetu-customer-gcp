// Public demo-request intake for the marketing site (brief §29).
// Unauthenticated by design: validates with zod, drops honeypot hits, applies a
// small per-IP rate limit and stores to the LOCAL PocketBase `demo_requests`
// collection (all API rules null → superuser-only read/write).
import { z } from 'zod';
import { adminPb } from '@/lib/os/server';
import { allSlots, slotKey, PRACTICES, TEAM_SIZES, REGIONS } from '@/lib/demo-slots';

const trimmed = (max: number) => z.string().trim().max(max);

const Body = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email({ message: 'Enter a valid work email.' })),
  name: trimmed(120).min(1, 'Enter your name.'),
  organization: trimmed(160).min(1, 'Enter your organization.'),
  role: trimmed(120).min(1, 'Enter your role.'),
  practice: z.enum(PRACTICES, { message: 'Choose a practice or use case.' }),
  team_size: z.union([z.enum(TEAM_SIZES), z.literal('')]).optional(),
  region: z.enum(REGIONS, { message: 'Choose a region.' }),
  message: trimmed(2000).optional(),
  source: trimmed(60).optional(),
  slot_start: z.string().trim().max(40).optional(),
  slot_tz: trimmed(64).optional(),
  website: z.string().optional(), // honeypot
});

// Best-effort in-memory limiter: 5 requests / 10 minutes per client IP.
const WINDOW_MS = 10 * 60 * 1000;
const LIMIT = 5;
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > LIMIT;
}

/** Booked demo times over the booking horizon. Times only, never who booked them. */
export async function GET() {
  try {
    const pb = await adminPb();
    const slots = allSlots();
    const rows = await pb.collection('demo_requests').getFullList({
      filter: pb.filter("slot_start >= {:from} && status != 'cancelled'", { from: slots[0]?.replace('T', ' ') || new Date().toISOString() }),
      fields: 'slot_start',
    });
    return Response.json({ taken: rows.map((r: any) => r.slot_start).filter(Boolean).map(slotKey) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[demo-request:slots]', err);
    return Response.json({ taken: [], unavailable: true }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
  if (limited(ip)) {
    return Response.json({ error: 'Too many requests. Please try again in a few minutes.' }, { status: 429 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!fields[key]) fields[key] = issue.message;
    }
    return Response.json({ error: 'Please check the highlighted fields.', fields }, { status: 400 });
  }

  const d = parsed.data;
  // Honeypot filled → pretend success, store nothing.
  if (d.website) return Response.json({ ok: true });

  let slot = '';
  if (d.slot_start) {
    const want = (() => { try { return slotKey(d.slot_start!); } catch { return ''; } })();
    if (!want || !allSlots().includes(want)) {
      return Response.json({ error: 'That time is no longer available. Please choose another.', fields: { slot_start: 'Choose another time.' } }, { status: 409 });
    }
    slot = want;
  }

  try {
    const pb = await adminPb();
    await pb.collection('demo_requests').create({
      email: d.email,
      name: d.name,
      organization: d.organization,
      role: d.role,
      practice: d.practice,
      team_size: d.team_size || '',
      region: d.region,
      message: d.message || '',
      source: d.source || 'landing',
      status: slot ? 'booked' : 'new',
      slot_start: slot ? slot.replace('T', ' ') : '',
      slot_tz: slot ? d.slot_tz || '' : '',
      user_agent: (req.headers.get('user-agent') || '').slice(0, 300),
    });
  } catch (err: any) {
    // The unique slot index turns a race for the same time into a clean refusal.
    if (slot && err?.status === 400 && JSON.stringify(err?.response || {}).includes('slot_start')) {
      return Response.json({ error: 'Someone just booked that time. Please choose another.', fields: { slot_start: 'Choose another time.' } }, { status: 409 });
    }
    console.error('[demo-request]', err?.status || err);
    return Response.json(
      { error: 'We could not record your request right now. Please try again shortly.' },
      { status: 503 },
    );
  }

  return Response.json({ ok: true, slot_start: slot || null }, { status: 201 });
}
