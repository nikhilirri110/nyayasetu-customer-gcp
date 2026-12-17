// Closing nudges (spec section 8, push kind closing_followup): after the
// advocate records a result, one push asks what the client said (a day
// later); after a loss with no instruction from the client, a reminder every 3
// days for two weeks (research 5.2: "chase written instructions"); after a win
// with no follow-up set up, one push on the second day. Content-free like
// every push: the kind and a link to the matter's closing tab. push_log makes
// each one go out once. One pass an hour is plenty.
import { db } from '../pb.js';
import { firmLive, firmRecord } from './flags.js';
import { buildPayload, sendPush } from './push.js';
import { matterRef, showMatter } from './push-dispatch.js';

const DAY = 86_400_000;
const EVERY_MS = 3600_000;
let last = 0;

export interface ClosingMatterLite {
  id: string; status?: string; team?: string[]; walled_users?: string[];
  outcome?: { result?: string; recorded_by?: string; recorded_at?: string } | null;
  client_instruction?: { decision?: string } | null;
  followups?: { status?: string }[] | null;
}

/** The nudges due for one matter now: [{ref, to}] (ref is unique per nudge, so push_log sends it once). */
export function closingNudges(m: ClosingMatterLite, now: Date): { ref: string; to: string }[] {
  const o = m.outcome;
  if (!o?.result || !o.recorded_by || !o.recorded_at || m.status === 'deleted' || m.status === 'archived') return [];
  if (!(m.team || []).includes(o.recorded_by) || (m.walled_users || []).includes(o.recorded_by)) return [];
  const at = Date.parse(String(o.recorded_at).replace(' ', 'T'));
  if (!Number.isFinite(at)) return [];
  const days = (now.getTime() - at) / DAY;
  const out: { ref: string; to: string }[] = [];
  const to = o.recorded_by;
  if (days >= 1 && days < 3) out.push({ ref: `${m.id}:feedback`, to });
  const lost = o.result === 'lost' || o.result === 'partly_won';
  const decided = m.client_instruction?.decision === 'appeal' || m.client_instruction?.decision === 'no_appeal';
  if (lost && !decided && days >= 3 && days < 15) out.push({ ref: `${m.id}:instruction:${Math.floor(days / 3)}`, to });
  const won = o.result === 'won' || o.result === 'partly_won';
  const anyFollowup = (m.followups || []).some((f) => f.status === 'open' || f.status === 'done');
  if (won && !anyFollowup && days >= 2 && days < 8) out.push({ ref: `${m.id}:followups`, to });
  return out;
}

/** One pass (at most hourly): matters with a result recorded in the last 15 days. Returns people reached. */
export async function closingFollowupPush(now = new Date()): Promise<number> {
  if (now.getTime() - last < EVERY_MS) return 0;
  last = now.getTime();
  const pb = await db();
  const since = new Date(now.getTime() - 16 * DAY).toISOString().replace('T', ' ');
  // Matters touched since then; the result's own date is checked in code (JSON fields are not filtered on).
  const rows = await pb.collection('matters').getFullList<any>({
    filter: pb.filter('updated >= {:s} && status != "deleted" && status != "archived"', { s: since }),
    fields: 'id,name,number,firm,team,walled_users,status,outcome,client_instruction,followups', batch: 500,
  });
  let n = 0;
  for (const m of rows) {
    const due = closingNudges(m, now);
    if (!due.length) continue;
    const firm = await firmRecord(m.firm);
    if (!firmLive(firm)) continue;
    for (const d of due) n += await sendPush([d.to], 'closing_followup', d.ref, buildPayload('closing_followup', { matter: m.id, record: m.id }, { matterRef: matterRef(m), showMatter: showMatter(firm) }));
  }
  return n;
}

/** For tests. */
export function resetClosingNudges() { last = 0; }
