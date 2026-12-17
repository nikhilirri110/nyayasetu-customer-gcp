// (server-only) Usage and analytics for the platform owner, read from the audit
// trail (`events`) and record counts. Only numbers, types and dates are read:
// never an event's summary text, which can carry matter or client names.
import { adminPb } from './server';
import { seatsInUse } from './platform';

const DAY = 86_400_000;
const pbDate = (d: Date) => d.toISOString().replace('T', ' ');
export const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

// Transcription (Gemini 3.5 Transcribe, recorded audio): about 0.005 USD a minute.
const TRANSCRIBE_USD_PER_MIN = Number(process.env.TRANSCRIBE_USD_PER_MIN || 0.005);

interface Ev { firm: string; type: string; actor: string; actor_type: string; cost_usd: number; created: string; detail: any }

async function eventsSince(since: Date, firm?: string): Promise<Ev[]> {
  const pb = await adminPb();
  const f = firm ? pb.filter('created >= {:s} && firm = {:f}', { s: pbDate(since), f: firm }) : pb.filter('created >= {:s}', { s: pbDate(since) });
  return pb.collection('events').getFullList<any>({ filter: f, fields: 'firm,type,actor,actor_type,cost_usd,created,detail', sort: 'created', batch: 1000 });
}

export interface Usage {
  aiUsd: number; modelCalls: number; transcribeMin: number; transcribeUsd: number; voiceSessions: number;
  voiceMin: number; lisaSteps: number; mattersOpened: number; documents: number; activeUsers: number;
}

const empty = (): Usage => ({ aiUsd: 0, modelCalls: 0, transcribeMin: 0, transcribeUsd: 0, voiceSessions: 0, voiceMin: 0, lisaSteps: 0, mattersOpened: 0, documents: 0, activeUsers: 0 });

interface Metered { firm: string; day: string; kind: string; quantity: number; calls: number; cost_usd: number }

function tally(events: Ev[], metered: Metered[] = []): Usage {
  const u = empty();
  for (const m of metered) {
    if (m.kind === 'transcribe_seconds') u.transcribeMin += Number(m.quantity || 0) / 60;
    if (m.kind === 'voice_seconds') u.voiceMin += Number(m.quantity || 0) / 60;
  }
  const people = new Set<string>();
  for (const e of events) {
    if (e.actor_type === 'user' && e.actor) people.add(e.actor);
    if (e.type === 'model.call') { u.aiUsd += Number(e.cost_usd || 0); u.modelCalls += 1; }
    else if (e.type === 'step.completed') u.lisaSteps += 1;
    else if (e.type === 'matter.opened') u.mattersOpened += 1;
    else if (e.type === 'source.added') u.documents += 1;
    else if (e.type === 'voice.session') u.voiceSessions += 1;
  }
  u.transcribeUsd = u.transcribeMin * TRANSCRIBE_USD_PER_MIN;
  u.activeUsers = people.size;
  return u;
}

/** Daily series (UTC) for the last `days` days. */
function daily(events: Ev[], days: number, now = Date.now()) {
  const start = Math.floor(now / DAY) * DAY - (days - 1) * DAY;
  const rows = Array.from({ length: days }, (_, i) => ({ day: new Date(start + i * DAY).toISOString().slice(0, 10), aiUsd: 0, calls: 0, active: new Set<string>() }));
  for (const e of events) {
    const i = Math.floor((Date.parse(e.created.replace(' ', 'T')) - start) / DAY);
    if (i < 0 || i >= days) continue;
    if (e.type === 'model.call') { rows[i].aiUsd += Number(e.cost_usd || 0); rows[i].calls += 1; }
    if (e.actor_type === 'user' && e.actor) rows[i].active.add(e.actor);
  }
  return rows.map((r) => ({ day: r.day, aiUsd: Math.round(r.aiUsd * 100) / 100, calls: r.calls, active: r.active.size }));
}

async function count(collection: string, filter: string, params: Record<string, unknown>) {
  const pb = await adminPb();
  return (await pb.collection(collection).getList(1, 1, { filter: pb.filter(filter, params), fields: 'id' })).totalItems;
}

export async function firmCounts(firm: string) {
  const [matters, sources, library, playbooks, clauses, people] = await Promise.all([
    count('matters', 'firm = {:f}', { f: firm }),
    count('sources', 'matter.firm = {:f}', { f: firm }),
    count('library_documents', 'firm = {:f}', { f: firm }),
    count('playbooks', 'firm = {:f}', { f: firm }),
    count('clauses', 'firm = {:f}', { f: firm }),
    seatsInUse(firm),
  ]);
  return { matters, sources, library, playbooks, clauses, people: people.active, invited: people.invited };
}

const round = (u: Usage): Usage => ({ ...u, aiUsd: Math.round(u.aiUsd * 100) / 100, transcribeMin: Math.round(u.transcribeMin * 10) / 10, transcribeUsd: Math.round(u.transcribeUsd * 100) / 100, voiceMin: Math.round(u.voiceMin * 10) / 10 });
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export async function platformOverview() {
  const pb = await adminPb();
  const now = new Date();
  const since30 = new Date(now.getTime() - 29 * DAY);
  since30.setUTCHours(0, 0, 0, 0);
  const since = new Date(Math.min(since30.getTime(), monthStart(now).getTime()));
  const [firms, events, lastSeen, metered] = await Promise.all([
    pb.collection('firms').getFullList<any>({ sort: 'name', fields: 'id,name,slug,region,status,plan,seats,trial_ends,renews_on,price_monthly,currency,ai_budget_usd,onboarded_at,created,billing_status' }),
    eventsSince(since),
    pb.collection('users').getFullList<any>({ filter: 'firm != ""', fields: 'firm,last_seen' }),
    meteredSince(monthStart(now)),
  ]);
  const month = monthStart(now).getTime();
  const rows = await Promise.all(firms.map(async (f) => {
    const mine = events.filter((e) => e.firm === f.id);
    const mtd = tally(mine.filter((e) => Date.parse(e.created.replace(' ', 'T')) >= month), metered.filter((m) => m.firm === f.id));
    const seen = lastSeen.filter((u) => u.firm === f.id && u.last_seen).map((u) => u.last_seen).sort().at(-1) || '';
    return { ...f, counts: await firmCounts(f.id), mtd: round(mtd), lastSeen: seen };
  }));
  const mtdAll = round(tally(events.filter((e) => Date.parse(e.created.replace(' ', 'T')) >= month), metered));
  const seatsTotal = firms.filter((f) => f.status !== 'cancelled').reduce((n, f) => n + Number(f.seats || 0), 0);
  const people = rows.reduce((n, r) => n + r.counts.people, 0);
  const invited = rows.reduce((n, r) => n + r.counts.invited, 0);
  const mrr = firms.filter((f) => f.status === 'active').reduce((m: Record<string, number>, f) => { m[f.currency || 'INR'] = (m[f.currency || 'INR'] || 0) + Number(f.price_monthly || 0); return m; }, {});
  return {
    totals: { firms: firms.length, activeFirms: firms.filter((f) => f.status === 'active' || f.status === 'trial').length, seatsTotal, people, invited, mrr, mtd: mtdAll },
    firms: rows,
    series: daily(events.filter((e) => Date.parse(e.created.replace(' ', 'T')) >= since30.getTime()), 30),
  };
}

export async function firmUsage(firm: string) {
  const now = new Date();
  const since = new Date(now.getTime() - 89 * DAY);
  since.setUTCHours(0, 0, 0, 0);
  const month = monthStart(now).getTime();
  const prevMonth = monthStart(new Date(month - DAY)).getTime();
  const [events, metered] = await Promise.all([eventsSince(since, firm), meteredSince(new Date(prevMonth), firm)]);
  const at = (e: Ev) => Date.parse(e.created.replace(' ', 'T'));
  // Per person (month to date): model calls they caused are attributed through
  // detail.user (quick actions) or the acting user of the same request.
  const byUser = new Map<string, { events: number; lastAt: string }>();
  for (const e of events) {
    if (at(e) < month || e.actor_type !== 'user' || !e.actor) continue;
    const r = byUser.get(e.actor) || { events: 0, lastAt: '' };
    r.events += 1; r.lastAt = e.created;
    byUser.set(e.actor, r);
  }
  return {
    mtd: round(tally(events.filter((e) => at(e) >= month), metered.filter((m) => m.day >= dayOf(month)))),
    lastMonth: round(tally(events.filter((e) => at(e) >= prevMonth && at(e) < month), metered.filter((m) => m.day >= dayOf(prevMonth) && m.day < dayOf(month)))),
    series: daily(events.filter((e) => at(e) >= now.getTime() - 30 * DAY), 30),
    byUser: Object.fromEntries(byUser),
  };
}

/** Add to today's metered usage for a firm (e.g. kind 'transcribe_seconds'). Never throws. */
export async function meterUsage(firm: string, kind: string, quantity: number, costUsd = 0) {
  if (!firm || !(quantity > 0)) return;
  try {
    const pb = await adminPb();
    const day = new Date().toISOString().slice(0, 10);
    const f = pb.filter('firm = {:f} && day = {:d} && kind = {:k}', { f: firm, d: day, k: kind });
    const hit = await pb.collection('usage_daily').getList<any>(1, 1, { filter: f });
    if (hit.items[0]) {
      const r = hit.items[0];
      await pb.collection('usage_daily').update(r.id, { 'quantity+': quantity, 'calls+': 1, 'cost_usd+': costUsd });
    } else {
      await pb.collection('usage_daily').create({ firm, day, kind, quantity, calls: 1, cost_usd: costUsd }).catch(async () => {
        // Lost a race with another request for the same row: add to it instead.
        const again = await pb.collection('usage_daily').getList<any>(1, 1, { filter: f });
        if (again.items[0]) await pb.collection('usage_daily').update(again.items[0].id, { 'quantity+': quantity, 'calls+': 1, 'cost_usd+': costUsd });
      });
    }
  } catch { /* metering never breaks the request */ }
}

async function meteredSince(since: Date, firm?: string) {
  const pb = await adminPb();
  const day = since.toISOString().slice(0, 10);
  const f = firm ? pb.filter('day >= {:d} && firm = {:f}', { d: day, f: firm }) : pb.filter('day >= {:d}', { d: day });
  return pb.collection('usage_daily').getFullList<any>({ filter: f, fields: 'firm,day,kind,quantity,calls,cost_usd' });
}
