// (server-only) The platform layer: the CouncilGPT owner who onboards law firms
// and people, manages subscriptions and watches usage. Only a platform admin
// can create a firm or add anyone to one.
//
// A platform admin is a `users` record with platform_admin = true and no firm,
// created at server start from PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD
// (see instrumentation.ts). Every platform request needs BOTH the account's
// PocketBase session and a platform session issued after an authenticator-app
// code (lib/os/totp.ts). The platform owner sees firm settings, people, counts
// and usage, never matter content: no route here reads sources, issues,
// messages or work product.
import { adminPb, HttpError, requireUser } from './server';
import { verifyPlatformSession } from './totp';
import { nsRole } from './ns-role';
import type { UserRecord } from './types';

export const PLATFORM_HEADER = 'x-platform-session';

export async function platformUser(id: string): Promise<any> {
  const pb = await adminPb();
  return pb.collection('users').getOne(id, { fields: 'id,email,name,platform_admin,firm,disabled,totp_enabled,totp_secret,totp_pending,totp_last_step,recovery_hashes' });
}

/** Signed in as a platform admin, before the second factor. */
export async function requirePlatformAccount(req: Request): Promise<{ user: UserRecord; full: any }> {
  // A firm's private instance has no super admin of its own: the console is it.
  if (nsRole() === 'instance') throw new HttpError(404, 'Not found');
  const { user } = await requireUser(req);
  if (req.headers.get('authorization')?.includes('cgpt_')) throw new HttpError(403, 'Integration tokens cannot use the super admin area');
  const full = await platformUser(user.id);
  if (!full.platform_admin || full.disabled) throw new HttpError(404, 'Not found');
  return { user, full };
}

/** Signed in as a platform admin AND past the second factor. */
export async function requirePlatform(req: Request): Promise<{ user: UserRecord; full: any }> {
  const r = await requirePlatformAccount(req);
  if (!r.full.totp_enabled || !r.full.totp_secret) throw new HttpError(428, 'Set up two-step verification first');
  if (!verifyPlatformSession(req.headers.get(PLATFORM_HEADER) || '', r.user.id, r.full.totp_secret)) {
    throw new HttpError(428, 'Enter the code from your authenticator app');
  }
  return r;
}

/** Where models run for this deployment, as shown to firms and the platform owner. */
/** Keep in step with engine/src/deployment.ts (the engine's view drives the admin page and the policy). */
export function modelProcessing(): { provider: string; region: 'US' | 'IN' | 'GLOBAL'; label: string } {
  const p = (process.env.LLM_PROVIDER || 'subscription').toLowerCase();
  if (p === 'bedrock') {
    const region = /^ap-south-/.test(process.env.AWS_REGION || '') ? 'IN' : 'US';
    return { provider: 'bedrock', region, label: `Claude on AWS Bedrock (${process.env.AWS_REGION || 'us-east-1'})` };
  }
  if (p === 'anthropic') {
    // Global routing unless the Anthropic workspace defaults to US-only inference (ANTHROPIC_INFERENCE_GEO=us).
    return (process.env.ANTHROPIC_INFERENCE_GEO || '').toLowerCase() === 'us'
      ? { provider: 'anthropic', region: 'US', label: 'Claude on the Anthropic API, US-only inference' }
      : { provider: 'anthropic', region: 'GLOBAL', label: 'Claude on the Anthropic API, global routing' };
  }
  if (p === 'openrouter') return { provider: 'openrouter', region: 'US', label: 'Claude on OpenRouter, US zero-data-retention endpoints only' };
  return { provider: 'subscription', region: 'US', label: 'Claude Code subscription (local development)' };
}


/** People on the firm (not disabled) plus open invitations: what counts against seats. */
export async function seatsInUse(firm: string): Promise<{ active: number; invited: number }> {
  const pb = await adminPb();
  const [active, invited] = await Promise.all([
    pb.collection('users').getList(1, 1, { filter: pb.filter('firm = {:f} && disabled = false', { f: firm }), fields: 'id' }),
    pb.collection('invites').getList(1, 1, { filter: pb.filter('firm = {:f} && kind = "invite" && used = false && revoked = false && expires > @now', { f: firm }), fields: 'id' }),
  ]);
  return { active: active.totalItems, invited: invited.totalItems };
}

export async function assertSeat(firm: any) {
  const seats = Number(firm.seats || 0);
  if (!seats) return;
  const { active, invited } = await seatsInUse(firm.id);
  if (active + invited >= seats) throw new HttpError(409, `${firm.name} has used all ${seats} seats (${active} people, ${invited} open invitations). Raise the seats on the subscription first.`);
}

export function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'firm';
}

/**
 * An email can belong to one firm only: refuse one that already has an account,
 * or an open invitation to a different firm (an open invitation to the same
 * firm is replaced by the new one).
 */
export async function assertEmailFree(email: string, firm?: string) {
  const pb = await adminPb();
  const taken = await pb.collection('users').getList(1, 1, { filter: pb.filter('email = {:e}', { e: email }), fields: 'id' });
  if (taken.totalItems) throw new HttpError(409, `${email} already has an account`);
  const open = await pb.collection('invites').getFullList<any>({ filter: pb.filter('email = {:e} && kind = "invite" && used = false && revoked = false && expires > @now', { e: email }), fields: 'firm' });
  if (open.some((i) => i.firm !== firm)) throw new HttpError(409, `${email} already has an open invitation to another firm. Revoke it there first.`);
}

const locked = (s?: string) => s === 'suspended' || s === 'cancelled';

/**
 * Lock or unlock a firm's people when its status crosses into or out of
 * suspended/cancelled. Suspending disables everyone at once (their open
 * sessions stop working, see migration 1790001000); reactivating re-enables
 * only the people the suspension disabled. Returns a note for the audit trail,
 * or '' when nothing changed. The caller saves the status itself.
 */
export async function lockPeopleForStatus(firm: string, prev: string | undefined, next: string): Promise<string> {
  if (locked(next) === locked(prev)) return '';
  const pb = await adminPb();
  const people = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm }), fields: 'id,disabled,suspended_with_firm' });
  if (locked(next)) {
    const on = people.filter((p) => !p.disabled);
    for (const p of on) await pb.collection('users').update(p.id, { disabled: true, suspended_with_firm: true });
    return `${next}: ${on.length} people signed out`;
  }
  for (const p of people) if (p.suspended_with_firm) await pb.collection('users').update(p.id, { disabled: false, suspended_with_firm: false });
  return `reactivated (${next})`;
}
