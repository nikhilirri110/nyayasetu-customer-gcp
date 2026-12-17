// Deep links for the phone app. Push notices and universal links open
// `https://<site>/m/<app route>`; the app handles them itself, and anywhere
// else (a desktop, a phone without the app) the web serves the same path by
// redirecting to the real page. This is the one table that maps one to the other.
import { TABS, TAB_ALIASES } from './matter-tabs';

export type MobileTarget =
  | { kind: 'url'; url: string }
  /** A browser task: the web page lives under its matter, which only the signed-in browser can look up. */
  | { kind: 'browser-task'; id: string };

const FALLBACK: MobileTarget = { kind: 'url', url: '/today' };
const ID = /^[A-Za-z0-9_-]{1,128}$/;

function clean(seg: string | undefined): string | null {
  if (!seg) return null;
  let s = seg;
  try { s = decodeURIComponent(seg); } catch { return null; }
  return ID.test(s) ? s : null;
}

/** Query values a deep link may carry beyond `tab`: the hearing (`h`) and Today's hearings card (`hearings`). */
export interface MobileQuery { h?: string | null; hearings?: string | null }

/**
 * `segments` are the path parts after `/m`; `tab` is the `?tab=` value, if any.
 * Anything unknown or malformed lands on Today rather than a 404.
 */
export function mobileTarget(segments: string[], tab?: string | null, query: MobileQuery = {}): MobileTarget {
  const [head, a, b] = segments;
  const url = (u: string): MobileTarget => ({ kind: 'url', url: u });
  switch (head) {
    case 'today': return url(query.hearings === '1' ? '/today?hearings=1' : '/today');
    case 'calendar': return url('/calendar');
    case 'inbox': {
      if (!a) return url('/inbox');
      const id = clean(a);
      return id ? url(`/inbox?id=${encodeURIComponent(id)}`) : FALLBACK;
    }
    case 'approvals': {
      if (!a) return url('/approvals');
      const id = clean(a);
      return id ? url(`/approvals?id=${encodeURIComponent(id)}`) : FALLBACK;
    }
    case 'work': {
      if (!a) return url('/work');
      const id = clean(a);
      return id ? url(`/work/${encodeURIComponent(id)}`) : FALLBACK;
    }
    case 'matters': {
      if (!a) return url('/matters');
      const id = clean(a);
      if (!id) return FALLBACK;
      if (b === 'hearing-update') {
        // The evening push: that matter's hearing update, on the hearing it named.
        const h = clean(query.h || undefined);
        return url(`/matters/${encodeURIComponent(id)}/hearing-update${h ? `?h=${encodeURIComponent(h)}` : ''}`);
      }
      const t = clean(b) || clean(tab || undefined);
      const known = t && t !== 'overview' && ((TABS as readonly string[]).includes(t) || t in TAB_ALIASES) ? t : null;
      return url(`/matters/${encodeURIComponent(id)}${known ? `?tab=${known}` : ''}`);
    }
    case 'conversations': {
      // A listening conversation Nyaya Setu has finished (push conversation_ready). No list page: Today has them.
      const id = clean(a);
      return id ? url(`/conversations/${encodeURIComponent(id)}`) : FALLBACK;
    }
    case 'settings':
      // The identity section ("Identity and courts"); the retired "Name on cause lists" address lands there too.
      if (!a) return url('/settings');
      return (a === 'identity' || a === 'causelist') && b === undefined ? url('/settings#causelist') : url('/settings');
    case 'hearings':
      // The phone's list of hearings waiting for an update (Today's card on the web).
      return url('/today?hearings=1');
    case 'causelist':
      // "Is this you?" for cause-list entries matched by a near name.
      return a === 'confirm' && b === undefined ? url('/causelist/confirm') : FALLBACK;
    case 'acks': {
      // An acknowledgement Nyaya Setu is waiting for.
      const id = clean(a);
      return id ? url(`/acks/${encodeURIComponent(id)}`) : FALLBACK;
    }
    case 'browser': {
      if (!a) return url('/browser');
      const id = clean(a);
      return id ? { kind: 'browser-task', id } : url('/browser');
    }
    case 'invite': {
      const code = clean(a);
      return code ? url(`/invite/${encodeURIComponent(code)}`) : FALLBACK;
    }
    default: return FALLBACK;
  }
}
