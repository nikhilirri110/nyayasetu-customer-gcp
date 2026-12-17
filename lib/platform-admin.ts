/**
 * Platform-admin gate for org-wide settings writes (Settings > Skills and
 * Settings > Capabilities write a single `global` record through the
 * PocketBase superuser client).
 *
 * There is no admin role on `users` today, so the gate is an allowlist of
 * emails in PLATFORM_ADMIN_EMAILS (comma-separated, case-insensitive). When
 * the variable is UNSET the gate is open — the pre-v3 behavior — so existing
 * deployments keep working; set it in production before handing the product
 * to a firm, otherwise any signed-in user can flip skills/capabilities for
 * everyone.
 */

let warnedOpen = false;

export function platformAdminEmails(): string[] {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** True when `email` may change org-wide settings. Open when no allowlist is configured. */
export function isPlatformAdmin(email: string | null | undefined): boolean {
  const list = platformAdminEmails();
  if (list.length === 0) {
    if (!warnedOpen && process.env.NODE_ENV === 'production') {
      warnedOpen = true;
      console.warn('[platform-admin] PLATFORM_ADMIN_EMAILS is not set — any signed-in user can change org-wide settings');
    }
    return true;
  }
  return Boolean(email) && list.includes(String(email).trim().toLowerCase());
}

/** Body for a 403 when the caller is not a platform admin. */
export function platformAdminErrorBody() {
  return { error: 'Only a platform administrator can change this setting.', code: 'platform_admin_required' };
}
