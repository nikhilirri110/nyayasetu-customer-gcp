// (server-only) Create or confirm the platform owner's account. Called from
// instrumentation.ts at server start; never reachable from a request.
import { adminPb } from './server';

export async function ensurePlatformAdmin(email: string, password: string, resetPassword = false): Promise<string> {
  const pb = await adminPb();
  const found = await pb.collection('users').getList<any>(1, 1, { filter: pb.filter('email = {:e}', { e: email }) });
  const existing = found.items[0];
  if (!existing) {
    if (password.length < 10) throw new Error('PLATFORM_ADMIN_PASSWORD must be at least 10 characters');
    await pb.collection('users').create({
      email, emailVisibility: true, verified: true, password, passwordConfirm: password,
      name: 'CouncilGPT', initials: 'CG', role: 'admin', title: 'Super admin', office: '', disabled: false, platform_admin: true,
    });
    return `created (${email}); two-step verification is set up at the first sign-in`;
  }
  // An account already in a firm is never promoted: the platform owner stays outside every firm.
  if (existing.firm) throw new Error(`${email} already belongs to a firm; use a separate address for the super admin`);
  const patch: Record<string, unknown> = {};
  if (!existing.platform_admin) patch.platform_admin = true;
  if (existing.disabled) patch.disabled = false;
  if (resetPassword && password.length >= 10) Object.assign(patch, { password, passwordConfirm: password });
  if (Object.keys(patch).length) await pb.collection('users').update(existing.id, patch);
  return resetPassword ? 'ready (password reset from the environment)' : 'ready';
}
