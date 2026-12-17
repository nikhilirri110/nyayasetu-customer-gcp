// (server-only) The matter boundary for MCP tools (and voice and phone, which
// run them): the rules of requireMatter() (same firm, on the matter team, not
// behind an ethical wall) plus the client AI policy and residency.
import { adminPb, audit, HttpError } from '@/lib/os/server';
import { visibleForLisa } from '@/lib/os/matter-archive';
import { aiMatterBlock, VOICE_PROCESSING_REGION } from '@/lib/os/voice-server';
import type { FirmRecord, MatterRecord, UserRecord } from '@/lib/os/types';

export interface Caller {
  user: UserRecord;
  scopes: string[];
  client: string;      // e.g. "Claude Code", "ChatGPT"
  tokenId: string;
  /** Loaded once per caller for the AI policy check. */
  firm?: FirmRecord;
}

/** Where the model reading this caller's answers runs: Nyaya Setu voice and the phone line, or an outside MCP client (assumed US). */
export function processingRegion(c: Caller): 'US' | 'IN' {
  return c.tokenId === 'voice' || c.tokenId === 'phone' ? VOICE_PROCESSING_REGION : 'US';
}

async function callerFirm(c: Caller): Promise<FirmRecord | null> {
  if (!c.firm) c.firm = await (await adminPb()).collection('firms').getOne<FirmRecord>(c.user.firm).catch(() => undefined);
  return c.firm || null;
}

/** Why this matter's content may not go to the caller's model (client AI policy, residency), or null. */
export async function policyBlock(c: Caller, m: MatterRecord): Promise<string | null> {
  return aiMatterBlock(m, await callerFirm(c), processingRegion(c), c.client);
}

export function via(c: Caller) {
  return `${c.user.name} via ${c.client}`;
}

/**
 * Matters the caller may see (team member, not walled). Archived matters only
 * when asked for; matters the AI policy keeps from this caller only with includeBlocked
 * (to name them, never to read them). Active first, then onboarding, on hold, closed; newest activity within each.
 */
export async function callerMatters(c: Caller, opts: { includeArchived?: boolean; includeBlocked?: boolean } = {}): Promise<MatterRecord[]> {
  const pb = await adminPb();
  const list = await pb.collection('matters').getFullList<MatterRecord>({
    filter: pb.filter('firm = {:f} && team.id ?= {:u}', { f: c.user.firm, u: c.user.id }),
    sort: '-last_activity,-updated',
    expand: 'client',
  });
  const seen = visibleForLisa(list.filter((m) => !(m.walled_users || []).includes(c.user.id)), opts);
  if (opts.includeBlocked) return seen;
  // Matters whose client said no to AI, or that must stay in another region, never reach the caller's model.
  const firm = await callerFirm(c);
  return seen.filter((m) => !aiMatterBlock(m, firm, processingRegion(c), c.client));
}

/** Resolve a matter by id or matter number and enforce the boundary. Archived matters resolve: naming one is asking for it. */
export async function matterFor(c: Caller, ref: string, opts: { roles?: UserRecord['role'][] } = {}): Promise<MatterRecord> {
  const pb = await adminPb();
  const key = String(ref || '').trim();
  if (!key) throw new HttpError(400, 'matter is required');
  let matter: MatterRecord | null = null;
  if (/^[a-z0-9]{15}$/.test(key)) {
    matter = await pb.collection('matters').getOne<MatterRecord>(key, { expand: 'client' }).catch(() => null);
  }
  if (!matter) {
    // A reused number: the live matter before an archived one.
    const hits = await pb.collection('matters').getList<MatterRecord>(1, 5, { filter: pb.filter('firm = {:f} && number = {:n}', { f: c.user.firm, n: key }), expand: 'client' }).catch(() => null);
    matter = hits?.items.find((m) => m.status !== 'archived' && m.status !== 'deleted') || hits?.items.find((m) => m.status !== 'deleted') || null;
  }
  if (!matter || matter.firm !== c.user.firm || matter.status === 'deleted') throw new HttpError(404, 'Matter not found');
  if ((matter.walled_users || []).includes(c.user.id)) {
    await audit({ firm: c.user.firm, matter: matter.id, actor: c.user, actorType: 'integration', actorLabel: via(c), type: 'access.denied', summary: `${c.user.name} blocked by ethical wall (${c.client})` });
    throw new HttpError(403, 'You are screened from this matter by an ethical wall');
  }
  if (!(matter.team || []).includes(c.user.id)) throw new HttpError(403, 'You are not on this matter team');
  if (opts.roles && !opts.roles.includes(c.user.role)) throw new HttpError(403, `This action requires: ${opts.roles.join(' or ')}`);
  const block = await policyBlock(c, matter);
  if (block) {
    await audit({ firm: c.user.firm, matter: matter.id, actor: c.user, actorType: 'integration', actorLabel: via(c), type: 'access.denied', summary: `${c.client} blocked by the matter's AI policy` });
    throw new HttpError(403, block);
  }
  return matter;
}
