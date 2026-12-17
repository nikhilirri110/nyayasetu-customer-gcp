// (server-only) Nyaya Setu voice: session tickets and the voice data policy.
//
// The voice layer runs on Gemini Live in a US Google region. Anything a tool
// returns is spoken, so it reaches that model. Voice is therefore:
//   - off for a firm unless an admin turns it on (model_policy.voice_agent),
//   - refused on matters whose client does not permit AI,
//   - refused on matters that must stay in a region other than the US.
import { createHmac } from 'node:crypto';
import { adminPb, HttpError } from './server';
import type { FirmRecord, MatterRecord, UserRecord } from './types';
import { serverCountry, terms } from './country';

// A path is resolved by the browser against the page (wss on https), and next.config
// proxies it to the gateway. An absolute ws:// or wss:// URL is used as given.
export const VOICE_WS_URL = process.env.VOICE_WS_URL || '/voice/ws';
const VOICE_SECRET = process.env.VOICE_SECRET || 'local-dev-voice-secret';
const TICKET_TTL_MS = 60_000;
// Where the live voice model runs (VOICE_GCP_LOCATION on the gateway). US unless
// the gateway is moved to an Indian region and this is set to IN.
export const VOICE_PROCESSING_REGION = process.env.VOICE_PROCESSING_REGION === 'IN' ? 'IN' : 'US';

export function voiceEnabled(firm: Pick<FirmRecord, 'settings'> | null | undefined): boolean {
  return firm?.settings?.model_policy?.voice_agent === true;
}

export function assertVoiceFirm(firm: Pick<FirmRecord, 'settings'> | null | undefined) {
  if (!voiceEnabled(firm)) throw new HttpError(403, 'Nyaya Setu voice is turned off for this firm. An admin can turn it on in Admin, Model governance.');
}

type PolicyMatter = Pick<MatterRecord, 'region'> & { client_ai_policy?: { ai_permitted?: string; residency?: string } | null };

/**
 * Why matter content may not go to a model outside the app (voice, phone, an
 * MCP client) processed in `region`, or null when it may. Same rules as the
 * engine's policy: the client's AI permission, then single-region residency.
 */
export function aiMatterBlock(m: PolicyMatter, firm: Pick<FirmRecord, 'settings'> | null | undefined, region: 'US' | 'IN', surface: string): string | null {
  if (m.client_ai_policy?.ai_permitted === 'no') return `The client does not permit AI on this ${terms().matter}, so ${surface} cannot discuss it. Use the ${terms().matter} page instead.`;
  const single = firm?.settings?.residency?.single_region || /single[- ]region/i.test(m.client_ai_policy?.residency || '');
  if (single && m.region && m.region !== region) {
    return `This ${terms().matter} must stay in ${m.region}, and ${surface} is processed in ${region === 'IN' ? 'India' : 'the US'}, so it cannot discuss it. Use the ${terms().matter} page instead.`;
  }
  return null;
}

/** Why voice may not touch this matter, or null when it may. */
export function voiceMatterBlock(m: PolicyMatter, firm?: Pick<FirmRecord, 'settings'> | null): string | null {
  return aiMatterBlock(m, firm, VOICE_PROCESSING_REGION, 'Nyaya Setu voice');
}

/** The lawyer's matters voice and phone may not discuss (cross-matter answers leave them out). */
export async function voiceBlockedMatters(user: Pick<UserRecord, 'id' | 'firm'>, firm: Pick<FirmRecord, 'settings'> | null | undefined): Promise<Set<string>> {
  const pb = await adminPb();
  const rows = await pb.collection('matters').getFullList<MatterRecord>({ filter: pb.filter('firm = {:f} && team.id ?= {:u}', { f: user.firm, u: user.id }), fields: 'id,region,client_ai_policy', batch: 500 });
  return new Set(rows.filter((m) => voiceMatterBlock(m, firm)).map((m) => m.id));
}

export function signVoiceTicket(user: UserRecord, firmName: string, lang: string, page: string): string {
  const payload = { u: user.id, n: user.name, r: user.role, f: user.firm, fn: firmName, lang, page: page.slice(0, 60), c: serverCountry().code, exp: Date.now() + TICKET_TTL_MS };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', VOICE_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
