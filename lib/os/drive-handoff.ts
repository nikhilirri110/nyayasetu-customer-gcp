// The hosted Drive picker page (app/m/drive-picker) is opened by the phone app
// with `#t=<token>&matter=<id>` and hands control back with a councilgptos:// URL.
const DONE = 'councilgptos://drive-done';
const MATTER = /^[a-z0-9]{1,30}$/;

/** `#t=...&matter=...` -> the token and matter id, or null when the link is incomplete. */
export function parseDriveFragment(hash: string): { token: string; matter: string } | null {
  const f = new URLSearchParams(hash.replace(/^#/, ''));
  const token = f.get('t') || '';
  const matter = f.get('matter') || '';
  return token && MATTER.test(matter) ? { token, matter } : null;
}

export const doneUrl = (r: { count: number } | { error: string }): string =>
  'count' in r ? `${DONE}?count=${r.count}` : `${DONE}?error=${encodeURIComponent(r.error)}`;

/** Leaves the page for the app. A seam so tests can see where it went. */
export const handoff = { to(url: string) { window.location.href = url; } };
