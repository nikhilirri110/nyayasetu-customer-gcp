// (server-only) Nyaya Setu: the console's API on a firm's private instance.
// The console reaches it over a Docker network with this instance's key
// (NS_CONSOLE_KEY). Traefik adds X-Real-Ip and X-Forwarded-Server to everything
// it passes on (Next.js adds the other X-Forwarded-* headers itself, to every
// request), so a request carrying them came from the internet and is refused
// like any unknown path (404).
import { timingSafeEqual } from 'node:crypto';
import { HttpError } from '@/lib/os/server';
import { nsRole } from '@/lib/os/ns-role';
import type { License } from '@/lib/os/license';

const PROXIED = ['x-real-ip', 'x-forwarded-server'];

export function requireConsoleKey(req: Request): void {
  const key = process.env.NS_CONSOLE_KEY || '';
  const notFound = () => new HttpError(404, 'Not found');
  if (nsRole() !== 'instance' || key.length < 32) throw notFound();
  if (PROXIED.some((h) => req.headers.has(h))) throw notFound();
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(got);
  const b = Buffer.from(key);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw notFound();
}

/** Seats still free once active people and open invitations are counted. */
export function seatsLeft(l: License, active: number, invited: number): number {
  return Math.max(0, l.seats - active - invited);
}

/**
 * A new Nyaya Setu firm's settings: an Indian firm with the lawyer's day on
 * (morning brief, hearing follow-up, calendar, closing), no mailbox triage or
 * browser (their connections are not registered for firm subdomains), and
 * voice as the license says.
 */
export function firmSettingsFor(l: License, proc: { label: string; region: string }) {
  return {
    residency: { region: 'IN', single_region: false },
    model_policy: {
      provider: proc.label, processing_region: proc.region,
      voice_agent: l.features.voice, independent_council: true, decision_checks: true, knowledge_graph: true, web_browser: false,
      email_triage: false, calendar: true, daily_brief: true, hearing_capture: true, closure_workflow: true, knowledge_cards: false,
      zero_data_retention: false, fail_closed: true, training_on_customer_data: false,
    },
    license: l,
    profile: {},
  };
}

/** The instance's console-facing actor for the audit trail. */
export const CONSOLE_ACTOR = { actorType: 'system' as const, actorLabel: 'Nyaya Setu console' };
/** Invitations need someone who sent them; the console is not a user here. */
export const CONSOLE_USER = { id: '', name: 'Nyaya Setu', email: '' } as any;
