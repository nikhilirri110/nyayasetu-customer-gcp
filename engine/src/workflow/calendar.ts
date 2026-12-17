// The lawyer's own Google or Outlook calendar (LAWYER-WORKFLOW-PLAN.md section 11).
// Read only by default: a window of 30 days back to 120 days ahead, fetched
// whole and reconciled (events gone from the window are removed), so moved
// and deleted events never linger. Minimal fields: no description and no
// attendee addresses unless the event is linked to a matter.
// Matter links are suggestions (rules only, no model): a likely match becomes
// a proposal the lawyer approves.
import { db } from '../pb.js';
import { terms } from '../country.js';
import { vendorJson, type Connector } from './connector.js';
import { caseRefs, normRef, numberPattern, partyNames } from './triage-rules.js';

export interface CalEvent {
  id: string; etag: string; title: string; start: string; end: string; allDay: boolean; location: string;
  meetingUrl: string; webLink: string; attendees: number; attendeeEmails: string[]; status: 'confirmed' | 'tentative' | 'cancelled';
  busy: boolean; private: boolean; description: string;
}

export const WINDOW_BACK_DAYS = 30;
export const WINDOW_AHEAD_DAYS = 120;

/**
 * All-day dates are stored at 12:00 UTC of that date, like deadlines and tasks, so
 * the instant falls inside that local day from UTC-11 to UTC+11 (US and India alike).
 * Timed events in UTC. scripts/allday-noon-backfill.mjs moves rows stored at midnight.
 */
export function toUtc(dt: { dateTime?: string; date?: string; timeZone?: string } | undefined): { iso: string; allDay: boolean } {
  if (!dt) return { iso: '', allDay: false };
  if (dt.date && !dt.dateTime) return { iso: `${dt.date}T12:00:00.000Z`, allDay: true };
  const s = String(dt.dateTime || '');
  // Graph returns "2026-10-14T09:30:00.0000000" in the zone asked for (UTC); Google returns an offset.
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? new Date(s).toISOString() : new Date(`${s.replace(/\.\d+$/, '')}Z`).toISOString();
  return { iso, allDay: false };
}

const MEET_URL = /https:\/\/(?:meet\.google\.com|[\w.-]*zoom\.us|teams\.microsoft\.com|teams\.live\.com|[\w.-]*webex\.com)\/[^\s"<>)]+/i;

export function normalizeGoogleEvent(e: any): CalEvent {
  const s = toUtc(e.start), en = toUtc(e.end);
  const entry = (e.conferenceData?.entryPoints || []).find((p: any) => p.entryPointType === 'video');
  return {
    id: e.id, etag: e.etag || '', title: e.summary || '(no title)', start: s.iso, end: en.iso, allDay: s.allDay,
    location: e.location || '', meetingUrl: e.hangoutLink || entry?.uri || String(e.location || '').match(MEET_URL)?.[0] || String(e.description || '').match(MEET_URL)?.[0] || '',
    webLink: e.htmlLink || '', attendees: (e.attendees || []).length, attendeeEmails: (e.attendees || []).map((a: any) => String(a.email || '').toLowerCase()).filter(Boolean),
    status: e.status === 'cancelled' ? 'cancelled' : e.status === 'tentative' ? 'tentative' : 'confirmed',
    busy: e.transparency !== 'transparent', private: e.visibility === 'private' || e.visibility === 'confidential', description: String(e.description || '').slice(0, 4000),
  };
}

export function normalizeGraphEvent(e: any): CalEvent {
  const s = toUtc(e.isAllDay ? { date: String(e.start?.dateTime || '').slice(0, 10) } : e.start);
  const en = toUtc(e.isAllDay ? { date: String(e.end?.dateTime || '').slice(0, 10) } : e.end);
  return {
    id: e.id, etag: e.changeKey || '', title: e.subject || '(no title)', start: s.iso, end: en.iso, allDay: !!e.isAllDay,
    location: e.location?.displayName || '', meetingUrl: e.onlineMeeting?.joinUrl || e.onlineMeetingUrl || String(e.bodyPreview || '').match(MEET_URL)?.[0] || '',
    webLink: e.webLink || '', attendees: (e.attendees || []).length, attendeeEmails: (e.attendees || []).map((a: any) => String(a.emailAddress?.address || '').toLowerCase()).filter(Boolean),
    status: e.isCancelled ? 'cancelled' : e.showAs === 'tentative' ? 'tentative' : 'confirmed',
    busy: e.showAs !== 'free', private: e.sensitivity === 'private' || e.sensitivity === 'confidential', description: String(e.bodyPreview || '').slice(0, 4000),
  };
}

export async function fetchEvents(c: Connector, from: Date, to: Date): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  if (c.vendor === 'google') {
    let pageToken = '';
    for (let i = 0; i < 20; i++) {
      const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin: from.toISOString(), timeMax: to.toISOString(), maxResults: '250', showDeleted: 'false' });
      if (pageToken) q.set('pageToken', pageToken);
      const j = await vendorJson<any>(c, `https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`);
      for (const e of j.items || []) if (e.status !== 'cancelled') out.push(normalizeGoogleEvent(e));
      pageToken = j.nextPageToken || '';
      if (!pageToken) break;
    }
    return out;
  }
  let url = `https://graph.microsoft.com/v1.0/me/calendarView?${new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $top: '200', $select: 'id,subject,start,end,isAllDay,location,onlineMeeting,onlineMeetingUrl,webLink,attendees,showAs,sensitivity,isCancelled,changeKey,bodyPreview', $orderby: 'start/dateTime' })}`;
  for (let i = 0; i < 20 && url; i++) {
    const j = await vendorJson<any>(c, url, { headers: { Prefer: 'outlook.timezone="UTC"' } });
    for (const e of j.value || []) if (!e.isCancelled) out.push(normalizeGraphEvent(e));
    url = j['@odata.nextLink'] || '';
  }
  return out;
}

/** "Add to my calendar": one event in the lawyer's primary calendar (needs the write permission). */
export async function insertEvent(c: Connector, ev: { title: string; start: string; end?: string; allDay?: boolean; location?: string; description?: string; tz?: string }): Promise<{ id: string; url: string }> {
  const end = ev.end || new Date(Date.parse(ev.start) + 3600_000).toISOString();
  if (c.vendor === 'google') {
    const body = ev.allDay
      ? { summary: ev.title, location: ev.location, description: ev.description, start: { date: ev.start.slice(0, 10) }, end: { date: new Date(Date.parse(ev.start.slice(0, 10)) + 86400_000).toISOString().slice(0, 10) } }
      : { summary: ev.title, location: ev.location, description: ev.description, start: { dateTime: ev.start }, end: { dateTime: end } };
    const j = await vendorJson<any>(c, 'https://www.googleapis.com/calendar/v3/calendars/primary/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { id: j.id, url: j.htmlLink || '' };
  }
  const body = ev.allDay
    ? { subject: ev.title, isAllDay: true, location: { displayName: ev.location || '' }, body: { contentType: 'text', content: ev.description || '' }, start: { dateTime: `${ev.start.slice(0, 10)}T00:00:00`, timeZone: 'UTC' }, end: { dateTime: `${new Date(Date.parse(ev.start.slice(0, 10)) + 86400_000).toISOString().slice(0, 10)}T00:00:00`, timeZone: 'UTC' } }
    : { subject: ev.title, location: { displayName: ev.location || '' }, body: { contentType: 'text', content: ev.description || '' }, start: { dateTime: ev.start.replace(/Z$/, ''), timeZone: 'UTC' }, end: { dateTime: end.replace(/Z$/, ''), timeZone: 'UTC' } };
  const j = await vendorJson<any>(c, 'https://graph.microsoft.com/v1.0/me/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { id: j.id, url: j.webLink || '' };
}

export interface MatchMatter { id: string; name: string; number: string; cnr?: string; client?: string }

/** Rules only: which of the lawyer's matters an event is about, with reasons. */
export function matchEvent(ev: Pick<CalEvent, 'title' | 'location' | 'description' | 'attendeeEmails'>, matters: MatchMatter[], contacts: Map<string, { matters: string[] }>): { matter: string; score: number; reasons: string[] } | null {
  const hay = `${ev.title}\n${ev.location}\n${ev.description.slice(0, 2000)}`;
  const refs = new Set(caseRefs(hay).map(normRef));
  let best: { matter: string; score: number; reasons: string[] } | null = null;
  for (const m of matters) {
    let score = 0;
    const reasons: string[] = [];
    const bump = (s: number, r: string) => { score = Math.min(1, score + s * (1 - score)); reasons.push(r); };
    if (m.cnr && refs.has(normRef(m.cnr))) bump(0.97, `CNR ${m.cnr}`);
    if (normRef(m.number || '').length >= 4 && (refs.has(normRef(m.number)) || numberPattern(m.number).test(hay))) bump(0.9, `${terms().MatterNumber} ${m.number}`);
    for (const p of partyNames(m.name)) if (new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(hay)) bump(0.4, `Mentions ${p}`);
    if (m.client && m.client.length >= 4 && new RegExp(`\\b${m.client.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(hay)) bump(0.45, `Mentions the client, ${m.client}`);
    const shared = ev.attendeeEmails.filter((e) => contacts.get(e)?.matters.includes(m.id));
    if (shared.length) bump(0.5, `${shared.length === 1 ? 'An attendee is' : `${shared.length} attendees are`} on this ${terms().matter}`);
    if (score > (best?.score || 0)) best = { matter: m.id, score: Math.round(score * 100) / 100, reasons };
  }
  return best && best.score >= 0.4 ? best : null;
}

export interface SyncResult { upserted: number; removed: number; proposals: number }

/** Fetch the window, upsert what changed, remove what is gone, propose matter links. */
export async function syncCalendar(c: Connector, scope: { matters: MatchMatter[]; contacts: Map<string, { matters: string[] }> }, now = new Date()): Promise<SyncResult> {
  const pb = await db();
  const from = new Date(now.getTime() - WINDOW_BACK_DAYS * 86400_000), to = new Date(now.getTime() + WINDOW_AHEAD_DAYS * 86400_000);
  const events = await fetchEvents(c, from, to);
  const existing = await pb.collection('calendar_events').getFullList<any>({ filter: pb.filter('connector = {:c}', { c: c.id }), fields: 'id,provider_id,etag,matter,suggested_matter', batch: 1000 });
  const byPid = new Map(existing.map((e) => [e.provider_id, e]));
  const seen = new Set<string>();
  let upserted = 0, proposals = 0;
  for (const ev of events) {
    seen.add(ev.id);
    const prev = byPid.get(ev.id);
    if (prev && prev.etag === ev.etag && ev.etag) continue;
    const match = prev?.matter ? null : matchEvent(ev, scope.matters, scope.contacts);
    const fields: Record<string, unknown> = {
      firm: c.firm, user: c.user, connector: c.id, provider_id: ev.id, etag: ev.etag, title: ev.title.slice(0, 990), start: ev.start, end: ev.end, all_day: ev.allDay,
      location: ev.location.slice(0, 990), meeting_url: ev.meetingUrl.slice(0, 1990), web_link: ev.webLink.slice(0, 1990), attendees: ev.attendees, status: ev.status,
      busy: ev.busy, private: ev.private, ...(match ? { suggested_matter: match.matter, match: { score: match.score, reasons: match.reasons } } : {}),
      // Details are kept only for events linked to a matter.
      detail: prev?.matter ? ev.description.slice(0, 7900) : '',
    };
    let id = prev?.id;
    if (prev) await pb.collection('calendar_events').update(prev.id, fields);
    else id = (await pb.collection('calendar_events').create<any>(fields)).id;
    upserted++;
    if (match && match.score >= 0.5 && id && (!prev || prev.suggested_matter !== match.matter)) {
      const dup = await pb.collection('proposals').getList(1, 1, { filter: pb.filter('source_kind = "calendar" && source_id = {:s} && change = "link_event"', { s: id }), fields: 'id' });
      if (!dup.items.length) {
        const name = scope.matters.find((m) => m.id === match.matter)?.name || `a ${terms().matter}`;
        await pb.collection('proposals').create({
          firm: c.firm, matter: match.matter, user: c.user, source_kind: 'calendar', source_id: id, change: 'link_event',
          title: `Link "${ev.title.slice(0, 120)}" to ${name}`, payload: { event: id, matter: match.matter }, rationale: match.reasons.join('; '),
          confidence: match.score, required_role: 'any', status: 'pending',
        });
        proposals++;
      }
    }
  }
  const gone = existing.filter((e) => !seen.has(e.provider_id));
  for (const e of gone) await pb.collection('calendar_events').delete(e.id).catch(() => {});
  return { upserted, removed: gone.length, proposals };
}
