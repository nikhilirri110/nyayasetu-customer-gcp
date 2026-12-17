// (server-only) Nyaya Setu's browser: whether this site has one and the firm has it
// on, who may use which browser, and live-view tickets. A browser belongs to a
// matter (its team shares it, with its own saved session) or to one lawyer for
// work outside a matter. The app never talks to the browser service itself (it
// is on its own network with the engine and Traefik); the engine drives it.
// The browser service and the app share BROWSER_KEY for the tickets.
import { createHmac } from 'node:crypto';
import { adminPb, HttpError } from '@/lib/os/server';
import type { FirmRecord, MatterRecord, UserRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const BROWSER_KEY = process.env.BROWSER_KEY || '';
const TICKET_TTL_MS = 60_000;
/** A path is resolved by the page (wss on https); Traefik or next.config routes it to the service. */
export const BROWSER_WS_URL = process.env.BROWSER_WS_URL || '/browser/ws';

/** This site runs Nyaya Setu's browser (US only for now). */
export const browserEnabled = () => process.env.BROWSER_ENABLED === '1' && BROWSER_KEY.length >= 24;

/** The firm switch (Admin, Model governance): off unless turned on. */
export const browserOnForFirm = (firm: Pick<FirmRecord, 'settings'> | null | undefined) => (firm?.settings as any)?.model_policy?.web_browser === true;

/** The site has it and the lawyer's firm turned it on. */
export async function assertBrowser(user: Pick<UserRecord, 'firm'>) {
  if (!browserEnabled()) throw new HttpError(404, "Nyaya Setu's browser is not available on this site.");
  const firm = await (await adminPb()).collection('firms').getOne<FirmRecord>(user.firm).catch(() => null);
  if (!browserOnForFirm(firm)) throw new HttpError(403, "Nyaya Setu's browser is turned off for this firm. An admin can turn it on in Admin, Model governance.");
}

/** A matter whose browser this lawyer may use: same firm, on the team, not walled off. */
export async function browserMatter(user: Pick<UserRecord, 'id' | 'firm'>, matterId: string): Promise<MatterRecord> {
  const m = await (await adminPb()).collection('matters').getOne<MatterRecord>(matterId).catch(() => null);
  if (!m || m.firm !== user.firm || !(m.team || []).includes(user.id) || (m.walled_users || []).includes(user.id)) throw new HttpError(404, `${terms().Matter} not found`);
  return m;
}

/** May this lawyer see and answer this task? Their own, or one on a matter whose team they are on. */
export async function canUseTask(user: Pick<UserRecord, 'id' | 'firm'>, task: { user: string; firm: string; matter?: string }) {
  if (task.firm !== user.firm) return false;
  if (task.user === user.id) return true;
  if (!task.matter) return false;
  return browserMatter(user, task.matter).then(() => true, () => false);
}

/** s: the browser (matter id, or the lawyer's id for their own); f: the firm, which sets the profile directory. */
export function signBrowserTicket(user: Pick<UserRecord, 'id' | 'name' | 'firm'>, browser: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: user.id, s: browser, n: user.name, ...(user.firm ? { f: user.firm } : {}), exp: now + TICKET_TTL_MS })).toString('base64url');
  return `${body}.${createHmac('sha256', BROWSER_KEY).update(body).digest('base64url')}`;
}
