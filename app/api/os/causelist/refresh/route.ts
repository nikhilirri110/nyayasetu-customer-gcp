// POST /api/os/causelist/refresh { date? } -> { runs }
//   Reads the Telangana and Andhra Pradesh High Court lists now (the engine,
//   engine/src/workflow/causelist.ts): for `date`, or with none the next list
//   in the evening and today's list otherwise. About a minute for both courts.
//   One read per firm every ten minutes (the courts' sites are slow and
//   shared): asking again sooner returns the firm's last result, with
//   `repeated` and `next_at`. Any read in the last two minutes (another firm's)
//   is not repeated either: its result comes back.
// GET /api/os/causelist/refresh -> { runs, recent, courts }
//   The latest read of each court, so the web can say when a site asked for a
//   captcha and offer "Refresh cause list" (which opens the court's page), and
//   the dates read in the last few days (`recent`), so Today can say a list is
//   not out yet instead of "none of your matters is listed".
// India site (COUNTRY_CODE=IN), or a firm that turned cause lists on.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { serverCountry } from '@/lib/os/country';
import { COURT_CODES, COURTS, type CauselistRun, type CauselistRunRecord } from '@/lib/os/causelist';
import type { UserRecord } from '@/lib/os/types';

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict();
const AGAIN_MS = 2 * 60_000;
export const FIRM_AGAIN_MS = 10 * 60_000;
let last: { at: number; date: string; runs: CauselistRun[] } | null = null;
const lastByFirm = new Map<string, { at: number; runs: CauselistRun[] }>();

async function causelistsOn(user: UserRecord): Promise<void> {
  if (serverCountry().code === 'IN') return;
  const firm = await (await adminPb()).collection('firms').getOne<any>(user.firm, { fields: 'settings' }).catch(() => null);
  if (firm?.settings?.causelist !== true) throw new HttpError(404, 'Cause lists are on the India site only');
}

async function latestRuns(): Promise<CauselistRunRecord[]> {
  const pb = await adminPb();
  const out: CauselistRunRecord[] = [];
  for (const c of COURT_CODES) {
    const r = await pb.collection('causelist_runs').getList<CauselistRunRecord>(1, 1, { filter: pb.filter('court_code = {:c}', { c }), sort: '-fetched_at' }).catch(() => ({ items: [] as CauselistRunRecord[] }));
    if (r.items[0]) out.push({ court_code: c, date: String(r.items[0].date).slice(0, 10), status: r.items[0].status, items: r.items[0].items, error: r.items[0].error, fetched_at: r.items[0].fetched_at });
  }
  return out;
}

const courts = () => COURT_CODES.map((c) => ({ code: c, name: COURTS[c].name, site: COURTS[c].site }));

/** Dates read in full or in part over the last three days, per court. */
async function recentReads(): Promise<{ court_code: string; date: string; halls_failed: number }[]> {
  const pb = await adminPb();
  const since = new Date(Date.now() - 3 * 86400_000).toISOString().slice(0, 10);
  const r = await pb.collection('causelist_runs').getList<any>(1, 30, { filter: pb.filter('status = "ok" && date >= {:d}', { d: `${since} 00:00:00.000Z` }), sort: '-fetched_at' }).catch(() => ({ items: [] as any[] }));
  const seen = new Set<string>();
  return r.items.flatMap((x: any) => {
    const k = `${x.court_code}|${String(x.date).slice(0, 10)}`;
    if (seen.has(k)) return [];
    seen.add(k);
    return [{ court_code: x.court_code, date: String(x.date).slice(0, 10), halls_failed: Number(x.halls_failed || 0) }];
  });
}

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  await causelistsOn(user);
  const [runs, recent] = await Promise.all([latestRuns(), recentReads()]);
  return Response.json({ runs, recent, courts: courts() });
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  await causelistsOn(user);
  const b = Body.parse(await req.json().catch(() => ({})));
  if (b.date) {
    const d = Date.parse(`${b.date}T00:00:00Z`);
    if (!Number.isFinite(d) || Math.abs(d - Date.now()) > 10 * 86400_000) throw new HttpError(400, 'Choose a date within ten days of today');
  }
  const date = b.date || '';
  const mine = lastByFirm.get(user.firm);
  if (mine && Date.now() - mine.at < FIRM_AGAIN_MS) return Response.json({ runs: mine.runs, repeated: true, next_at: new Date(mine.at + FIRM_AGAIN_MS).toISOString() });
  if (last && last.date === date && Date.now() - last.at < AGAIN_MS) {
    lastByFirm.set(user.firm, { at: Date.now(), runs: last.runs });
    return Response.json({ runs: last.runs, repeated: true });
  }
  const r = await quick<{ runs: CauselistRun[] }>('causelist_refresh', user, { date: b.date });
  last = { at: Date.now(), date, runs: r.runs };
  lastByFirm.set(user.firm, { at: Date.now(), runs: r.runs });
  await audit({ firm: user.firm, actor: user, type: 'causelist.refresh', summary: `${user.name} refreshed the cause lists${b.date ? ` for ${b.date}` : ''}`, detail: { runs: r.runs.map((x) => ({ court: x.court_code, date: x.date, status: x.status, items: x.items })) } });
  return Response.json({ runs: r.runs });
});
