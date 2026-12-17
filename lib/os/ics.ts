// iCalendar (RFC 5545) for the private calendar feed. Pure.
import type { CalItem } from '@/lib/os/calendar';

const esc = (s: string) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const day = (iso: string) => new Date(iso).toISOString().slice(0, 10).replace(/-/g, '');

/** Lines longer than 75 octets are folded (continuation lines start with a space). */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch, 'utf8') > 75) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function toIcs(items: CalItem[], opts: { name: string; redact?: boolean; host: string; now?: Date }): string {
  const now = stamp((opts.now || new Date()).toISOString());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nyaya Setu//Nyaya Setu calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(opts.name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const i of items) {
    if (i.kind === 'event' || i.kind === 'busy') continue; // their own calendar already has these
    const label = i.kind === 'hearing' ? 'Hearing' : i.kind === 'filing' ? 'Filing' : i.kind === 'task' ? 'Task' : 'Deadline';
    const title = opts.redact ? `${label} (Nyaya Setu)` : `${label}: ${i.title}${i.matterName ? ` (${i.matterName})` : ''}`;
    lines.push('BEGIN:VEVENT', `UID:${i.id.replace(/[^a-z0-9:]/gi, '')}@${opts.host}`, `DTSTAMP:${now}`);
    if (i.allDay) {
      const next = new Date(Date.parse(i.start) + 86400_000).toISOString();
      lines.push(`DTSTART;VALUE=DATE:${day(i.start)}`, `DTEND;VALUE=DATE:${day(next)}`);
    } else {
      lines.push(`DTSTART:${stamp(i.start)}`, `DTEND:${stamp(i.end || new Date(Date.parse(i.start) + (i.kind === 'hearing' ? 2 : 1) * 3600_000).toISOString())}`);
    }
    lines.push(`SUMMARY:${esc(title)}${i.unconfirmed ? ' [unconfirmed]' : ''}`);
    if (!opts.redact && i.court) lines.push(`LOCATION:${esc(i.court)}`);
    if (i.href) lines.push(`URL:https://${opts.host}${i.href}`);
    lines.push('TRANSP:OPAQUE', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
